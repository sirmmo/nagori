// OpenIzakaya: the story layer, for a room that another engine runs.
//
// A management game (OpenInn's Nagori), a virtual tabletop (a Foundry scene with tokens at
// tables) or anything else that seats people already decides who comes in, where they sit, what
// they are served and when they leave. This layer adds the stories on top: the regulars and their
// arcs, the talk overheard between neighbours, the listener's attention and notebook, the joins
// that become questions and gestures, the scenes of a regular's visit, stages and keepsakes. It
// reads the same module files as the engine's own night (engine/rules.js) and keeps the same
// game state (game.notes, game.beats, game.regulars…), but it runs no kitchen, no bill and no
// clock of its own: the room's engine tells it what happens, as commands.
//
//   const L = createStoryLayer(content, { seed: 12345 });
//   const plan = L.dispatch({ c: 'night', n: 1, week: 1, day: 'wed', season: 'autumn' }); // plan.expect: who the room should bring
//   L.dispatch({ c: 'step', t: 12, arrive: [{ guest: 7, kind: 'ottavio' }] });
//   L.dispatch({ c: 'step', t: 13, seat: [{ guest: 7, unit: 'stool', x: 3, y: 1, z: 0, slot: 0 }], beside: [[7, 9]] });
//   L.dispatch({ c: 'act', a: { type: 'listen', conv: 'conv-x' } });   // → { ok, scene }: the host plays it…
//   L.dispatch({ c: 'act', a: { type: 'sceneDone', scene: 'conv-x', notes: ['o_gino'], effects: [] } });
//   L.dispatch({ c: 'close', t: 210, shelf: true });                       // → the night's story ledger
//   const again = replayStory(content, L.log);                            // again.game deep-equals L.game
//
// Commands (plain JSON, all in L.log, so the layer's state is rebuilt from its log alone):
//   { c: 'night', n, week, day, season, cold?, event?, rules? }  a night opens; returns { expect: [{ who, at, with? }] }
//   { c: 'step', t, arrive?, seat?, served?, leave?, beside? }  what the room did up to minute t
//       arrive [{ guest, kind, expected? }]   someone came in (kind: the room's word for them, mapped by the module; expected: brought because the layer asked)
//       seat   [{ guest, unit, x, y, z, slot }]   they hold a seat
//       served [{ guest, item, free? }]           they were given something (free: on the house)
//       leave  [guest]                            they left
//       beside [[guest, guest], …]               who sits beside whom now (the whole list)
//   { c: 'act', a }   the player: listen {conv} · open {story} · skip {story} · ask {join} · join {join}
//                     · gesture {join} (→ { treat: { guest, item } }: the room serves it on the house)
//                     · sceneDone {scene, notes, effects, guest?}
//   { c: 'close', t, shelf? }  the night ends (shelf: a keepsake can go on the shelf); returns the ledger
//
// Everything random is seeded by the seed and the night (engine/season.js rng), so the same log
// gives the same layer. The host keeps the log beside its own save.

import { newGame, checkSave, stageOf, joinable as joinableOf, arcOwner, shelfSize, book } from '../engine/rules.js';
import { nextBeat, computeOutcome, envOf, rng, drifted, beatsDone } from '../engine/season.js';
import { cond } from '../engine/story.js';

/** The layer's switches (a host's settings turn them off; every one can be). */
export const STORY_RULES = {
  overheard: true, // talk between neighbours can be overheard
  attentionLimit: true, // the listener can follow only so many conversations a night
  visits: true, // a regular with a story tonight brings it (their visit's scenes)
  questions: true, // joined questions can be asked
  gestures: true, // joined gestures can be made (the room serves the dish on the house)
  expect: true, // the layer asks the room to bring the regulars whose story is ready
  keepsakes: true, // after their third story, a regular leaves something on the shelf
  returning: true, // the first nights' conversations come back if missed
};

/** What a module says about a room run by another engine (module.json `room`): which of the room's
 *  guests are which people, the calendar's week, the seasons' names, when it is cold. */
export const ROOM_DEFAULTS = {
  people: {}, // the room's kind → a regular's id ("ottavio": "ottavio")
  walkins: {}, // the room's kind → walk-ins (people of kind "walkin") one of them may be ("nightshift": ["nurse", "rider"])
  items: {}, // a module item → the room's word for it (what to serve for a gesture); others are the same
  seasons: {}, // the room's season → the module's
  cold: [], // the module's seasons that are cold (the `cold` condition, `when: "cold"` gestures)
  events: {}, // an event → [week, night of the week]: the nights it happens
  arrive: [5, 150], // minutes: nobody is expected before or after these
  meet: 3, // minutes between two people expected to meet (the first keeps a seat for the second)
};

const clone = (o) => JSON.parse(JSON.stringify(o));
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
/** A number seed from any seed (the room's are often words: "pratello-4242"). */
export function seedNumber(seed) { return typeof seed === 'number' ? seed : (hash(String(seed)) % 1000003) || 7; }

export function roomOf(content) { return { ...ROOM_DEFAULTS, ...(content.M.room || {}) }; }

export function createStoryLayer(content, opts = {}) {
  const seed = seedNumber(opts.seed ?? 7);
  const log = { module: content.M.id, version: content.M.version, layer: 1, seed: opts.seed ?? 7, commands: [] };
  const L = {
    content, log, seed, N: null, feed: [], last: null,
    game: opts.game ? clone(opts.game) : newGame(content, seed),
    dispatch(cmd) { const r = apply(L, cmd); log.commands.push(clone(cmd)); return r; },
    // ---- what the host shows
    overheard: () => (L.N ? L.N.overheard.filter((o) => o.state === 'open') : []),
    attention: () => (L.N ? L.N.attention : content.M.attention),
    stories: () => storiesWaiting(L),
    questions: () => questionsNow(L),
    gestures: () => gesturesNow(L),
    joinable: () => joinableOf(L.game, content),
    hint: () => hintOf(L),
    notebook: () => notebookOf(L),
    whoIs: (guest) => L.N?.guests[guest]?.who || null,
    /** The guest who is this person tonight (seated or not), or null. */
    guestOf: (who) => { const e = L.N && Object.entries(L.N.guests).find(([, x]) => x.who === who && here(x)); return e ? Number(e[0]) : null; },
    /** What a scene's conditions read now (engine/story.js cond): play a scene with a Runner on a copy of it. */
    env: () => envNow(L),
    /** The earliest minute something is due without the room doing anything (a conversation starting
     *  between neighbours, one ending): the host sends a step by then. */
    wake: () => wakeOf(L),
  };
  return L;
}

/** Rebuilds a layer from its log. */
export function replayStory(content, log) {
  const L = createStoryLayer(content, { seed: log.seed });
  for (const cmd of log.commands) L.dispatch(cmd);
  return L;
}

/** Checks a layer's log from a save: { ok, log } or { ok: false, why }. */
export function checkStoryLog(content, log) {
  if (!log || typeof log !== 'object' || !Array.isArray(log.commands)) return { ok: false, why: 'notASave' };
  if (log.module !== content.M.id) return { ok: false, why: 'otherModule' };
  try { replayStory(content, log); } catch (e) { return { ok: false, why: 'damaged', error: e.message }; }
  return { ok: true, log };
}

function apply(L, cmd) {
  switch (cmd.c) {
    case 'night': return startNight(L, cmd);
    case 'step': need(L); return step(L, cmd);
    case 'act': return act(L, cmd.a || {});
    case 'close': need(L); return closeNight(L, cmd);
    default: throw new Error(`unknown story command ${cmd.c}`);
  }
}
function need(L) { if (!L.N) throw new Error('no night is open'); }
const emit = (L, e) => { L.feed.push(e); return e; };
const person = (L, who) => L.content.people[who];

// ---------------------------------------------------------------- the night opens

function envNow(L, extra = {}) {
  const N = L.N;
  return envOf(L.content, L.game, N ? { week: N.w, season: N.season, cold: N.cold, event: N.event, present: (who) => presentWho(L, who), ...extra } : extra);
}

function startNight(L, cmd) {
  const C = L.content, M = C.M, R0 = roomOf(C);
  if (L.N) closeNight(L, { t: L.N.t });
  const n = cmd.n, w = cmd.week || 1;
  const g = L.game;
  for (const [id, p] of Object.entries(C.people)) if (p.kind === 'regular' && !g.regulars[id]) g.regulars[id] = { visits: 0, stage: C.stages[0], served: [], mood: 0 };
  // stories not read since the last night are gone (the beat may come again, if its window is open)
  g.after = [];
  g.night = n;
  settle(L, w);
  const N = L.N = {
    n, w, day: cmd.day || null, season: cmd.season || null, cold: cmd.cold ?? (R0.cold || []).includes(cmd.season), event: cmd.event || null,
    rules: { ...STORY_RULES, ...(cmd.rules || {}) }, t: 0,
    guests: {}, pairs: {}, overheard: [], attention: M.attention, stories: [], treats: [],
    notesTonight: [], joinsTonight: [], heardTonight: [], missed: [], beatsTonight: [], present: [], expect: [], convs: [],
  };
  const plan = planNight(L);
  N.plan = plan;
  N.convs = plan.conversations;
  N.expect = N.rules.expect ? plan.expect : [];
  emit(L, { type: 'night', n });
  // the night's opening scene: an event's intro, or a hand-written night's (read at a quiet moment)
  const authored = (C.nights || []).find((x) => x.n === n) || null;
  N.extra = N.rules.visits ? authored?.stories || [] : [];
  const intro = (N.event && C.events?.events?.[N.event]?.intro) || authored?.intro;
  if (intro && C.scenes.has(intro) && N.rules.visits) N.stories.push({ id: `${n}:intro`, who: null, guest: null, beat: null, scenes: [intro], state: 'waiting', done: [] });
  return { expect: N.expect.map((x) => ({ ...x })), beats: [...plan.beats], conversations: [...plan.conversations] };
}

/** Outcomes fixed once an arc's last beat comes due (module outcomes.settle). */
function settle(L, w) {
  const C = L.content, g = L.game;
  g.outcomes = g.outcomes || {};
  if (C.M.outcomes.settle === 'end') return;
  for (const [who, a] of Object.entries(C.arcs)) {
    if (g.outcomes[who]) continue;
    const last = a.beats[a.beats.length - 1];
    const nb = nextBeat(C, g, who, w);
    if ((nb && nb.id === last.id && w >= last.weeks[0]) || (!nb && w >= last.weeks[0])) g.outcomes[who] = computeOutcome(C, g, who);
  }
}

/** Whose story is ready tonight, and so whom to expect; which conversations can be overheard. */
export function planNight(L) {
  const C = L.content, M = C.M, N = L.N, g = L.game, R0 = roomOf(C);
  const R = rng(L.seed, `story-plan:${N.n}`);
  const env = envNow(L, { present: () => false });
  const authored = (C.nights || []).find((x) => x.n === N.n) || null;
  const visitors = new Map(); // who → { beat?, with? }
  const beats = [];
  // the beats whose window closes soonest first (they have the fewest nights left), then by the hour
  const due = (a) => { const b = nextBeat(C, g, a.who, N.w); return b ? b.weeks[1] : Infinity; };
  const arcs = Object.values(C.arcs).sort((a, b) => due(a) - due(b) || a.at[0] - b.at[0]);
  for (const a of arcs) {
    if (N.w < (a.from || 1) || drifted(g, a.who)) continue;
    const b = nextBeat(C, g, a.who, N.w);
    if (!b || N.w < b.weeks[0] || !(b.needs || []).every((c) => cond(c, env))) continue;
    const eventCall = (b.events || []).includes(N.event);
    if ((b.events || []).length && !eventCall) continue;
    const usual = !N.day || (a.days || []).includes(N.day);
    if ((!usual && !eventCall) || beats.length >= M.scheduler.maxBeats) continue;
    if (b.with && drifted(g, b.with)) continue;
    visitors.set(a.who, { beat: b });
    beats.push(b.id);
    if (b.with && !visitors.has(b.with)) visitors.set(b.with, { with: a.who });
  }
  // the hand-written first nights may ask for people too (night.expect)
  for (const x of authored?.expect || []) {
    const v = visitors.get(x.who);
    if (v) { if (x.at !== undefined) v.at = x.at; if (x.with) v.with = x.with; } else visitors.set(x.who, { with: x.with || null, at: x.at });
  }
  // the first nights' talk between two regulars that was missed: whoever of them comes, the other
  // is asked along (it is how they meet)
  if (N.rules.returning) {
    for (const id of M.tutorial.returning) {
      // only once the night it was written for has gone by
      const own = (C.nights || []).find((x) => (x.conversations || []).includes(id));
      if (own && N.n <= own.n) continue;
      const s = C.scenes.get(id);
      if (!s?.pair || g.heard.includes(id) || !s.pair.every((w) => C.arcs[w] && !drifted(g, w))) continue;
      const [x, y] = s.pair;
      if (visitors.has(x) && !visitors.has(y)) visitors.set(y, { with: x });
      else if (visitors.has(y) && !visitors.has(x)) visitors.set(x, { with: y });
    }
  }
  // when they come: a regular's arc says (arc.at); people who must meet come close together
  const [lo, hi] = R0.arrive;
  const expect = [];
  const atOf = new Map();
  const when = (who, v) => {
    if (v.at !== undefined) return v.at;
    const a = C.arcs[who];
    const at = a ? Math.round(a.at[0] + R() * (a.at[1] - a.at[0])) : Math.round(lo + R() * (hi - lo));
    return Math.max(lo, Math.min(hi, at));
  };
  for (const [who, v] of visitors) if (!v.with) atOf.set(who, when(who, v));
  for (const [who, v] of visitors) if (v.with) atOf.set(who, v.at ?? (atOf.has(v.with) ? atOf.get(v.with) + R0.meet : when(who, v)));
  // two who must meet tonight (one comes with the other, or a beat names the other): whoever comes
  // later comes for the one already there, a few minutes after (unless the night says when)
  const meets = new Map();
  for (const [who, v] of visitors) {
    const other = v.with || v.beat?.with || null;
    if (!other || !visitors.has(other) || meets.has(other)) continue;
    const [first, second] = atOf.get(other) <= atOf.get(who) ? [other, who] : [who, other];
    meets.set(second, first);
    const fixed = visitors.get(second).at !== undefined;
    if (!fixed || atOf.get(second) <= atOf.get(first)) atOf.set(second, Math.max(atOf.get(first) + 1, fixed ? atOf.get(second) : atOf.get(first) + R0.meet));
  }
  const order = [...visitors.keys()].sort((x, y) => atOf.get(x) - atOf.get(y) || (x < y ? -1 : 1));
  for (const who of order) {
    const other = meets.get(who);
    const i = other ? expect.findIndex((x) => x.who === other) : -1;
    expect.push({ who, at: atOf.get(who), ...(i >= 0 ? { with: i } : {}) });
  }
  // conversations: the beats', then the regulars' and the events' ambient ones, then the first nights' that were missed
  const conversations = [];
  for (const id of beats) { const b = C.beats.get(id); if (b.visit?.conversation) conversations.push(b.visit.conversation); }
  for (const id of authored?.conversations || []) if (!conversations.includes(id) && !g.heard.includes(id)) conversations.push(id);
  const amb = [...C.ambient, ...((C.events && C.events.conversations) || [])];
  for (const cv of amb) {
    if (conversations.includes(cv.id) || g.heard.includes(cv.id)) continue;
    if (cv.weeks && (N.w < cv.weeks[0] || N.w > cv.weeks[1])) continue;
    if (!(cv.needs || []).every((c) => cond(c, env))) continue;
    if (C.scenes.has(cv.id)) conversations.push(cv.id);
  }
  if (N.rules.returning) for (const id of M.tutorial.returning) if (!g.heard.includes(id) && !conversations.includes(id) && C.scenes.has(id)) conversations.push(id);
  return { visitors: [...visitors.keys()], beats, expect, conversations };
}

// ---------------------------------------------------------------- the room tells us what happened

const presentWho = (L, who) => !!L.N && Object.values(L.N.guests).some((x) => x.who === who && x.left === null);
const here = (x) => x && x.left === null;

/** Who a newcomer is: a regular (the room's kind names them) or, for a kind of walk-in, one of the
 *  walk-ins it may be — preferably one tonight's talk wants beside someone who is here or expected. */
function whoFor(L, guest, kind, expected) {
  const C = L.content, R0 = roomOf(C), N = L.N;
  // someone the layer asked the room to bring: the first expected of their kind not come yet
  if (expected) {
    const x = N.expect.find((e) => !e.came && kindOf(C, e.who) === kind);
    if (x) { x.came = guest; if (!presentWho(L, x.who)) return x.who; }
  }
  const reg = R0.people[kind];
  if (reg) return presentWho(L, reg) ? null : reg;
  const list = (R0.walkins[kind] || []).filter((p) => C.people[p] && !presentWho(L, p));
  if (!list.length) return null;
  const others = new Set([...Object.values(N.guests).filter(here).map((x) => x.who).filter(Boolean), ...N.expect.map((x) => x.who)]);
  const wanted = list.filter((p) => N.convs.some((id) => {
    const s = C.scenes.get(id);
    return s?.pair && !L.game.heard.includes(id) && s.pair.includes(p) && others.has(s.pair[0] === p ? s.pair[1] : s.pair[0]);
  }));
  const R = rng(L.seed, `who:${N.n}:${guest}`);
  const pool = wanted.length ? wanted : list;
  return pool[Math.floor(R() * pool.length) % pool.length];
}

function step(L, cmd) {
  const N = L.N, C = L.content;
  const t = cmd.t ?? N.t;
  N.t = Math.max(N.t, t);
  for (const { guest, kind, expected } of cmd.arrive || []) {
    if (N.guests[guest]) continue;
    const who = whoFor(L, guest, kind, expected);
    N.guests[guest] = { who, kind, since: N.t, left: null, seat: null, served: [] };
    if (!who) continue;
    if (!N.present.includes(who)) N.present.push(who);
    emit(L, { type: 'arrive', guest, who });
    // a regular whose story is ready tonight brings it: the scenes of their visit
    const p = person(L, who);
    if (p?.kind !== 'regular' || !N.rules.visits) continue;
    const b = tonightsBeat(L, who);
    // a hand-written night may add scenes of its own to a visit (night.stories: [{ who, scenes }])
    const more = (N.extra || []).filter((x) => x.who === who).flatMap((x) => x.scenes).filter((id) => C.scenes.has(id));
    const scenes = [...new Set([...(b ? visitScenes(C, b) : []), ...more])];
    if (scenes.length && !N.stories.some((s) => s.who === who)) {
      N.stories.push({ id: `${N.n}:${who}`, who, guest, beat: b ? b.id : null, scenes, state: 'waiting', done: [] });
      emit(L, { type: 'story', story: `${N.n}:${who}`, who, guest });
    }
  }
  for (const s of cmd.seat || []) { const x = N.guests[s.guest]; if (x) x.seat = { unit: s.unit, x: s.x, y: s.y, z: s.z ?? 0, slot: s.slot ?? 0 }; }
  for (const s of cmd.served || []) served(L, s);
  for (const guest of cmd.leave || []) {
    const x = N.guests[guest];
    if (!x || x.left !== null) continue;
    x.left = N.t;
    if (x.who) emit(L, { type: 'leave', guest, who: x.who });
    N.treats = N.treats.filter((k) => k.guest !== guest);
  }
  if (cmd.beside) {
    const now = {};
    for (const [a, b] of cmd.beside) { const k = pairKey(a, b); now[k] = N.pairs[k] ?? N.t; }
    N.pairs = now;
  }
  talk(L);
  return { ok: true };
}

/** The beat a regular brings tonight, if the plan gave them one. */
function tonightsBeat(L, who) {
  const C = L.content, N = L.N;
  for (const id of N.plan.beats) { const b = C.beats.get(id); if (b.who === who && L.game.beats[b.id] === undefined) return b; }
  return null;
}
/** The scenes of a beat's visit, in the order a visit goes (a conversation, a question and a gesture
 *  happen otherwise: overheard, asked, made). */
export function visitScenes(C, b) {
  const v = b.visit || {};
  const list = ['greet', 'order', 'served', 'served2', 'shime', 'bill'].map((k) => v[k]).filter((id) => id && C.scenes.has(id));
  if (!list.length && b.main && C.scenes.has(b.main) && !v.conversation && !v.question && !v.gesture) list.push(b.main);
  return list;
}

function served(L, s) {
  const N = L.N, C = L.content, x = N.guests[s.guest];
  if (!x) return;
  const item = itemOf(C, s.item);
  x.served.push(item);
  if (!x.who) return;
  const r = L.game.regulars[x.who];
  if (r) r.served.push({ item, night: N.n, ...(s.free ? { free: true } : {}) });
  // a gesture: the dish asked for, to the right person, on the house
  const k = N.treats.find((q) => q.guest === s.guest && q.item === item);
  if (!k) return;
  N.treats = N.treats.filter((q) => q !== k);
  const j = C.joins.find((q) => q.id === k.join);
  const B = book(L.game, null);
  if (!B.used.includes(j.id)) B.used.push(j.id);
  if (r) r.mood = round2((r.mood || 0) + 2);
  emit(L, { type: 'scene', scene: j.scene, guest: s.guest, who: x.who, gesture: j.id });
}

/** The room's word for an item back into the module's (room.items maps the module's to the room's). */
function itemOf(C, roomItem) {
  const R0 = roomOf(C);
  for (const [mine, theirs] of Object.entries(R0.items)) if (theirs === roomItem) return mine;
  return roomItem;
}
export function roomItem(C, item) { return roomOf(C).items[item] || item; }
/** The room's kind of guest a person comes as: a regular's own, or the kind whose walk-ins they are. */
export function kindOf(C, who) {
  const R0 = roomOf(C);
  for (const [kind, w] of Object.entries(R0.people)) if (w === who) return kind;
  for (const [kind, list] of Object.entries(R0.walkins)) if (list.includes(who)) return kind;
  return null;
}

function conversationFor(L, a, b) {
  const C = L.content, N = L.N;
  for (const id of N.convs) {
    const s = C.scenes.get(id);
    if (!s || !s.pair) continue;
    const [x, y] = s.pair;
    if (!((x === a && y === b) || (x === b && y === a))) continue;
    if (L.game.heard.includes(id) || N.overheard.some((o) => o.conv === id)) continue;
    return s;
  }
  return null;
}

/** Neighbours who have sat together a while start a conversation the night has for them; one not
 *  listened to ends when its time is up or one of them leaves. */
function talk(L) {
  const N = L.N, C = L.content, T = C.M.timing;
  for (const o of N.overheard) {
    if (o.state !== 'open') continue;
    if (N.t > o.until || !here(N.guests[o.a]) || !here(N.guests[o.b]) || N.pairs[pairKey(o.a, o.b)] === undefined) {
      o.state = 'missed'; N.missed.push(o.conv);
      emit(L, { type: 'missed', conv: o.conv });
    }
  }
  if (!N.rules.overheard) return;
  const busy = (g) => N.overheard.some((o) => o.state === 'open' && (o.a === g || o.b === g));
  for (const [k, since] of Object.entries(N.pairs).sort((p, q) => p[1] - q[1] || (p[0] < q[0] ? -1 : 1))) {
    const [a, b] = k.split('|').map(Number);
    const ga = N.guests[a], gb = N.guests[b];
    if (!here(ga) || !here(gb) || !ga.who || !gb.who || !ga.seat || !gb.seat) continue;
    if (N.t - since < T.overheardAfter || busy(a) || busy(b)) continue;
    const conv = conversationFor(L, ga.who, gb.who);
    if (!conv) continue;
    // the guests in the order the scene names them
    const [first, second] = conv.pair[0] === ga.who ? [a, b] : [b, a];
    N.overheard.push({ conv: conv.id, a: first, b: second, since: N.t, until: N.t + T.overheardFor, state: 'open' });
    emit(L, { type: 'overheard', conv: conv.id, a: first, b: second });
  }
}

function wakeOf(L) {
  const N = L.N, C = L.content, T = C.M.timing;
  if (!N) return Infinity;
  let at = Infinity;
  for (const o of N.overheard) if (o.state === 'open') at = Math.min(at, o.until + 1);
  if (N.rules.overheard) {
    for (const [k, since] of Object.entries(N.pairs)) {
      const [a, b] = k.split('|').map(Number);
      const ga = N.guests[a], gb = N.guests[b];
      if (!here(ga) || !here(gb) || !ga.who || !gb.who) continue;
      if (conversationFor(L, ga.who, gb.who)) at = Math.min(at, Math.max(N.t, since + T.overheardAfter));
    }
  }
  return at;
}

// ---------------------------------------------------------------- the player

/** Stories waiting to be read: tonight's (a regular's visit) and, after closing, those left unread. */
function storiesWaiting(L) {
  const out = [];
  for (const s of L.N ? L.N.stories : L.game.after || []) if (s.state === 'waiting' || s.state === 'open') out.push(s);
  return out;
}

const seatedHere = (x) => here(x) && !!x.seat;
const guestOf = (L, who) => {
  if (!L.N) return null;
  const e = Object.entries(L.N.guests).find(([, x]) => x.who === who && seatedHere(x));
  return e ? Number(e[0]) : null;
};

function beatTurn(L, j) {
  const C = L.content, b = C.joinBeat?.get(j.id);
  if (!b) return true;
  const w = L.N?.w || 1;
  if (w < b.weeks[0]) return false;
  const a = C.arcs[b.who];
  return a.beats.filter((x) => x.n < b.n).every((x) => L.game.beats[x.id] !== undefined || w > x.weeks[1]);
}

function questionsNow(L) {
  const C = L.content, B = book(L.game, null), out = [];
  if (!L.N || !L.N.rules.questions) return out;
  for (const j of C.joins) {
    if (j.kind !== 'question' || !B.joins.includes(j.id) || B.used.includes(j.id) || !beatTurn(L, j)) continue;
    const guest = guestOf(L, j.who);
    if (guest === null) continue;
    if (j.stage && C.stages.indexOf(stageOf(C, L.game, j.who)) < C.stages.indexOf(j.stage)) continue;
    out.push({ join: j.id, guest, who: j.who });
  }
  return out;
}

function gestureReady(L, j) {
  const B = book(L.game, null);
  return j.kind === 'gesture' && B.joins.includes(j.id) && !B.used.includes(j.id) && (!j.when || (j.when === 'cold' && L.N?.cold)) && beatTurn(L, j);
}
function gesturesNow(L) {
  const C = L.content, out = [];
  if (!L.N || !L.N.rules.gestures) return out;
  for (const j of C.joins) {
    if (!gestureReady(L, j)) continue;
    const guest = guestOf(L, j.who);
    if (guest === null || L.N.treats.some((k) => k.join === j.id)) continue;
    out.push({ join: j.id, guest, who: j.who, item: j.item, roomItem: roomItem(C, j.item) });
  }
  return out;
}

function act(L, a) {
  const C = L.content, N = L.N;
  const fail = (why) => ({ ok: false, why });
  switch (a.type) {
    case 'listen': {
      if (!N) return fail('noNight');
      const o = N.overheard.find((x) => x.conv === a.conv && x.state === 'open');
      if (!o) return fail('nothingToHear');
      if (N.rules.attentionLimit && N.attention <= 0) return fail('noAttention');
      if (N.rules.attentionLimit) N.attention -= 1;
      o.state = 'heard';
      N.heardTonight.push(o.conv); L.game.heard.push(o.conv);
      return { ok: true, scene: o.conv };
    }
    case 'open': {
      const s = storiesWaiting(L).find((x) => x.id === a.story);
      if (!s) return fail('noStory');
      s.state = 'open';
      return { ok: true, scenes: s.scenes.filter((id) => !s.done.includes(id)), who: s.who };
    }
    case 'skip': {
      const s = storiesWaiting(L).find((x) => x.id === a.story);
      if (!s) return fail('noStory');
      s.state = 'skipped';
      return { ok: true };
    }
    case 'ask': {
      const q = questionsNow(L).find((x) => x.join === a.join);
      if (!q) return fail('cannotAsk');
      const j = C.joins.find((x) => x.id === a.join);
      book(L.game, null).used.push(j.id);
      const r = L.game.regulars[j.who];
      if (r) r.mood = round2((r.mood || 0) + 1);
      return { ok: true, scene: j.scene, guest: q.guest };
    }
    case 'join': {
      const B = book(L.game, null);
      const j = C.joins.find((x) => x.id === a.join);
      if (!j || B.joins.includes(j.id)) return fail('cannotJoin');
      if (!j.notes.every((id) => B.notes.includes(id))) return fail('missingNotes');
      B.joins.push(j.id);
      if (N) N.joinsTonight.push(j.id);
      emit(L, { type: 'joined', join: j.id });
      return { ok: true, kind: j.kind };
    }
    case 'gesture': {
      const gs = gesturesNow(L).find((x) => x.join === a.join);
      if (!gs) return fail('noGesture');
      N.treats.push({ join: gs.join, guest: gs.guest, item: gs.item });
      return { ok: true, treat: { guest: gs.guest, item: gs.item, roomItem: gs.roomItem } };
    }
    case 'sceneDone': return sceneDone(L, a);
    default: return fail('unknown');
  }
}

function sceneDone(L, a) {
  const C = L.content, N = L.N, g = L.game;
  const story = storiesWaiting(L).find((s) => s.scenes.includes(a.scene));
  const who = (a.guest !== undefined && N ? N.guests[a.guest]?.who : null) || a.who || story?.who || null;
  for (const e of a.effects || []) {
    if (e.flag) Object.assign(g.flags, e.flag);
    if (who && typeof e.mood === 'number' && g.regulars[who]) g.regulars[who].mood = round2((g.regulars[who].mood || 0) + e.mood);
    if (e.free && N && a.guest !== undefined) for (const it of [].concat(e.free)) N.treats.push({ join: null, guest: a.guest, item: it });
  }
  for (const id of a.notes || []) addNote(L, id);
  // a story beat counts as played once its main scene has been
  const n = N ? N.n : g.night;
  for (const b of C.beats.values()) {
    if (b.main !== a.scene || g.beats[b.id] !== undefined) continue;
    g.beats[b.id] = n;
    if (N) N.beatsTonight.push(b.id);
    emit(L, { type: 'beat', beat: b.id, who: b.who });
  }
  // a visit's story is read when all its scenes are
  for (const s of storiesWaiting(L)) {
    if (!s.scenes.includes(a.scene)) continue;
    if (!s.done.includes(a.scene)) s.done.push(a.scene);
    if (s.scenes.every((id) => s.done.includes(id))) s.state = 'read';
  }
  return { ok: true, treats: N ? N.treats.filter((k) => k.join === null && k.guest === a.guest).map((k) => ({ guest: k.guest, item: k.item, roomItem: roomItem(C, k.item) })) : [] };
}

function addNote(L, id) {
  const C = L.content, B = book(L.game, null);
  if (!C.notes.has(id) || B.notes.includes(id)) return false;
  B.notes.push(id);
  if (L.N) L.N.notesTonight.push(id);
  emit(L, { type: 'note', note: id });
  if (joinableOf(L.game, C).length) emit(L, { type: 'joinable' });
  return true;
}

// ---------------------------------------------------------------- the night ends

function closeNight(L, cmd) {
  const C = L.content, N = L.N, g = L.game;
  N.t = Math.max(N.t, cmd.t ?? N.t);
  for (const o of N.overheard) if (o.state === 'open') { o.state = 'missed'; N.missed.push(o.conv); }
  const seen = [...N.present].filter((who) => person(L, who)?.kind === 'regular' && g.regulars[who]);
  const stagesBefore = Object.fromEntries(seen.map((who) => [who, stageOf(C, g, who)]));
  for (const who of seen) g.regulars[who].visits += 1;
  // keepsakes: after a regular's keepsake.afterBeat beat, if the room has a shelf with room on it
  const bottles = [], shelfFull = [], noShelf = [];
  const after = C.M.keepsake.afterBeat;
  for (const who of seen) {
    const owner = arcOwner(C, who);
    if (!owner || owner !== who || !N.rules.keepsakes) continue;
    const b3 = C.arcs[owner].beats.find((b) => b.n === after);
    if (!b3 || g.beats[b3.id] === undefined || (g.shelf || []).some((b) => b.who === owner)) continue;
    if (cmd.shelf === false) { noShelf.push(owner); continue; }
    if ((g.shelf || []).length < shelfSize(g, C)) { g.shelf = [...(g.shelf || []), { who: owner, n: N.n }]; bottles.push(owner); } else shelfFull.push(owner);
  }
  for (const [id] of Object.entries(g.regulars)) g.regulars[id].stage = stageOf(C, g, id);
  const stages = Object.fromEntries(seen.map((who) => [who, { from: stagesBefore[who], to: stageOf(C, g, who) }]));
  // stories not read tonight can still be read in the morning
  g.after = N.stories.filter((s) => s.state === 'waiting' || s.state === 'open').map((s) => ({ ...s, state: 'waiting' }));
  const ledger = {
    n: N.n, w: N.w, present: seen, heard: [...N.heardTonight], missed: [...N.missed], notes: [...N.notesTonight], joins: [...N.joinsTonight],
    beats: [...N.beatsTonight], bottles, shelfFull, noShelf, stages, after: g.after.map((s) => s.id), attention: N.attention,
  };
  g.history.push({ n: N.n, heard: ledger.heard.length, notes: ledger.notes.length, beats: ledger.beats.length });
  g.night = N.n + 1;
  L.N = null;
  L.last = ledger;
  emit(L, { type: 'closed', n: ledger.n });
  return ledger;
}

// ---------------------------------------------------------------- what to suggest, the notebook

/** The one story thing worth the player's attention now: { key, … } or null. */
function hintOf(L) {
  const N = L.N;
  if (N) {
    const o = N.overheard.find((x) => x.state === 'open');
    if (o && (!N.rules.attentionLimit || N.attention > 0)) return { key: 'listen', conv: o.conv, a: o.a, b: o.b, whoA: N.guests[o.a]?.who, whoB: N.guests[o.b]?.who, left: N.attention };
    const q = questionsNow(L)[0];
    if (q) return { key: 'ask', ...q };
    const gs = gesturesNow(L)[0];
    if (gs) return { key: 'gesture', ...gs };
    const s = storiesWaiting(L).find((x) => x.who && guestOf(L, x.who) !== null);
    if (s) return { key: 'story', story: s.id, who: s.who, guest: guestOf(L, s.who) };
  } else {
    const s = storiesWaiting(L)[0];
    if (s) return { key: 'after', story: s.id, who: s.who };
  }
  const j = joinableOf(L.game, L.content)[0];
  if (j) return { key: 'join', join: j.id, subject: L.content.notes.get(j.notes[0])?.subject || null };
  return null;
}

function notebookOf(L) {
  const C = L.content, g = L.game, B = book(g, null);
  const regulars = Object.keys(C.arcs).map((who) => ({
    who, stage: stageOf(C, g, who), visits: g.regulars[who]?.visits || 0, outcome: g.outcomes?.[who] || null,
    beats: beatsDone(C, g, who).map((b) => b.id), kept: (g.shelf || []).some((b) => b.who === who),
  }));
  return { notes: [...B.notes], joins: [...B.joins], used: [...B.used], joinable: joinableOf(g, C).map((j) => j.id), regulars, heard: [...g.heard] };
}

const round2 = (x) => Math.round(x * 100) / 100;

/** A layer's game from a save, checked as the engine checks its own (missing fields filled). */
export function checkStoryGame(game, content) { return checkSave(game, content); }
