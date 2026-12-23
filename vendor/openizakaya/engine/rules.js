// OpenIzakaya: the rules of a night at the counter, with no DOM. A host (the web page in web/, a
// Foundry VTT module, the tests) drives it: newGame → startNight → tick / act … → closeNight.
//
// Time is in minutes from the opening (0) to closing (content.clock.close). A night state (N) holds
// the customers, the seats, the kitchen tickets, what can be overheard, and a copy of the game
// (N.game) that closeNight hands back as the new save. Things the host must show (a scene to play,
// a tip, a line said over the counter) go into N.feed as keyed events; the host drains it.
//
// Everything about the venue comes from the module (content.M, see docs/FORMAT.md): the seats and
// who sits beside whom, the stations, the service options, the cover dish, the closing dish, the
// stages, the keepsakes, the respect rules. The names of state fields (temp, otoshi, shelf…) are
// those of the first module's saves, kept so its saves load: docs/ENGINE.md says what each means.
//
// Rule switches (settings → rules): patience, dishesCool, listeningTime, attentionLimit, clashes,
// draught, careNudge, autoNotes. Every one can be off; the "Relaxed" preset turns the pressure off.

export { makeContent } from './content.js';
export const SAVE_VERSION = 2;
export const DEFAULT_RULES = {
  patience: true, dishesCool: true, listeningTime: true, attentionLimit: true,
  clashes: true, draught: true, careNudge: true, autoNotes: true,
};
const SEATED = new Set(['settling', 'order', 'waiting', 'eating', 'done', 'bill']);
const WAITING = new Set(['door', 'seating', 'order', 'waiting', 'bill']);
const TABLE = ['order', 'waiting', 'eating', 'done'];

// ---------------------------------------------------------------- the clock and stages

/** "23:30" + minutes, from the module's time.from (default 18:00). */
export function clockLabel(min, content) {
  const from = content?.M?.time?.from || '18:00';
  const [h, m] = from.split(':').map(Number);
  const t = (h * 60 + m + Math.floor(min)) % (24 * 60);
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** The stage visits alone give (the stages with a "visits" threshold). */
export function stageFor(visits, content) {
  let id = content.M.stages[0].id;
  for (const s of content.M.stages) if (!s.keepsake && visits >= (s.visits || 0)) id = s.id;
  return id;
}

/** Every effect of the upgrades bought, by key: a list of values in the order they were bought. */
export function effects(game, content, key) {
  const out = [];
  for (const id of game.upgrades || []) {
    const u = (content.upgrades?.upgrades || []).find((x) => x.id === id);
    if (u && u.effects && u.effects[key] !== undefined) out.push(u.effects[key]);
  }
  return out;
}
export const hasUpgrade = (game, id) => (game.upgrades || []).includes(id);
let SHELF_CONTENT = null; // the content shelfSize(game) reads when called without it (older call sites)
export const shelfSize = (game, content = SHELF_CONTENT) => Math.max(content.M.keepsake.shelf, ...effects(game, content, 'shelf'));
/** The arc a person belongs to (a partner belongs to the owner's arc). */
export function arcOwner(content, who) {
  if (content.arcs?.[who]) return who;
  for (const a of Object.values(content.arcs || {})) if (a.partnerId === who) return a.who;
  return null;
}
/** Stages are named and shown, never a number: the visit stages, then the keepsake (their name on
 *  the shelf, after the beat keepsake.afterBeat), then the stages after a later beat with one. */
export function stageOf(content, game, who) {
  const r = game.regulars?.[who];
  if (!r) return content.M.stages[0].id;
  const owner = arcOwner(content, who) || who;
  const kept = (game.shelf || []).some((b) => b.who === owner);
  if (kept) {
    const a = content.arcs?.[owner];
    const ks = content.M.stages.filter((s) => s.keepsake);
    for (let i = ks.length - 1; i >= 0; i--) {
      const s = ks[i];
      if (!s.afterBeat) return s.id;
      const b = a && a.beats.find((x) => x.n === s.afterBeat);
      if (b && game.beats?.[b.id] !== undefined) return s.id;
    }
  }
  return stageFor(r.visits, content);
}

// ---------------------------------------------------------------- the game between nights

function blankRegular(content) { return { visits: 0, stage: content.M.stages[0].id, served: [], mood: 0 }; }

/** A new game. opts.listeners: the ids of the people who listen (one per player character; the
 *  first one's notebook is the game's own, the others' are in game.notebooks). */
export function newGame(content, now = 0, opts = {}) {
  SHELF_CONTENT = content;
  const regulars = {};
  for (const [id, p] of Object.entries(content.people)) if (p.kind === 'regular') regulars[id] = blankRegular(content);
  const g = { v: SAVE_VERSION, content: content.M.version, night: 1, money: content.M.money.start, flags: {}, notes: [], joins: [], used: [],
    heard: [], tipsSeen: [], regulars, history: [], done: false, created: now, updated: now,
    seed: (Math.floor(now) % 1000003) || 7, phase: 'night', board: null, otoshi: null, stock: null, upgrades: [], beats: {}, outcomes: {},
    shelf: [], letters: [], sundays: [], lease: null, settings: {} };
  const party = opts.listeners || (content.M.listeners > 1 ? Array.from({ length: content.M.listeners }, (_, i) => `listener${i + 1}`) : null);
  if (party && party.length > 1) { g.party = [...party]; g.notebooks = Object.fromEntries(party.slice(1).map((id) => [id, { notes: [], joins: [], used: [] }])); }
  return g;
}

/** Checks a save read from storage or a file; returns { ok, game } or { ok: false, why }. */
export function checkSave(game, content) {
  SHELF_CONTENT = content;
  if (!game || typeof game !== 'object') return { ok: false, why: 'notASave' };
  if (game.v > SAVE_VERSION) return { ok: false, why: 'newer' };
  if (game.v !== SAVE_VERSION && game.v !== 1) return { ok: false, why: 'older' };
  const g = structuredCloneSafe(game);
  const base = newGame(content);
  for (const k of Object.keys(base)) if (g[k] === undefined) g[k] = base[k];
  // A save from another content version keeps what still exists.
  const clean = (b) => {
    b.notes = b.notes.filter((id) => content.notes.has(id));
    b.joins = b.joins.filter((id) => content.joins.some((j) => j.id === id));
    b.used = b.used.filter((id) => b.joins.includes(id));
  };
  clean(g);
  for (const b of Object.values(g.notebooks || {})) clean(b);
  if (g.v === 1) {
    // A format-1 save (a module's prototype): the module's hook says what it means now.
    g.v = SAVE_VERSION;
    if (content.hooks?.migrateSave) content.hooks.migrateSave(g, 1, content);
  }
  if (!Number.isInteger(g.night) || g.night < 1 || g.night > content.calendar.nights + 1) return { ok: false, why: 'damaged' };
  if (!['night', 'sunday', 'ending', 'done'].includes(g.phase)) g.phase = 'night';
  if (typeof g.money !== 'number' || !Number.isFinite(g.money)) return { ok: false, why: 'damaged' };
  for (const id of Object.keys(base.regulars)) g.regulars[id] = { ...base.regulars[id], ...(g.regulars[id] || {}) };
  g.content = content.M.version;
  return { ok: true, game: g };
}

function structuredCloneSafe(o) { return JSON.parse(JSON.stringify(o)); }

// ---------------------------------------------------------------- listeners and notebooks

/** The listeners tonight: their ids (the first is the game's own notebook). One listener: [null]. */
export const listenersOf = (N) => (N.game.party && N.game.party.length > 1 ? N.game.party : [null]);
const isFirst = (game, by) => !by || !game.party || game.party[0] === by;
/** A listener's notebook: { notes, joins, used } (the first listener's is the game itself). */
export function book(game, by = null) {
  if (isFirst(game, by)) return game;
  game.notebooks = game.notebooks || {};
  return (game.notebooks[by] = game.notebooks[by] || { notes: [], joins: [], used: [] });
}
export function attentionOf(N, by = null) { return isFirst(N.game, by) ? N.attention : (N.attn[by] ?? N.M.attention); }
function spendAttention(N, by) { if (isFirst(N.game, by)) N.attention -= 1; else N.attn[by] = attentionOf(N, by) - 1; }
const anyAttention = (N) => listenersOf(N).some((by) => attentionOf(N, by) > 0);

// ---------------------------------------------------------------- a night

export function startNight(content, game, rules = DEFAULT_RULES, nightDef = null) {
  SHELF_CONTENT = content;
  const M = content.M;
  const night = nightDef || content.nights.find((x) => x.n === game.night);
  if (!night) throw new Error(`no night ${game.night}`);
  const g = structuredCloneSafe(game);
  for (const p of Object.keys(content.people)) if (content.people[p].kind === 'regular' && !g.regulars[p]) g.regulars[p] = blankRegular(content);
  for (const [id, r] of Object.entries(g.regulars)) r.stage = stageOf(content, g, id);
  const N = {
    n: night.n, night, clock: night.start, phase: 'open', game: g, M,
    rules: { ...DEFAULT_RULES, ...rules, ...(night.rules || {}) },
    seats: Array(content.venue.seats + 1).fill(null), custs: {}, order: [], tickets: [], nextTicket: 1,
    attention: M.attention, attn: {}, overheard: [], adjSince: {}, clashSeen: {},
    events: [], fired: [], marks: {}, takings: [], log: [], notesTonight: [], joinsTonight: [],
    heardTonight: [], missed: [], portions: {}, feed: [], arrivals: night.arrivals.map((a, i) => ({ ...a, idx: i, done: false })),
    shimes: 0, sceneOpen: false, rng: (night.n * 7919 + (g.seed || 1)) % 2147483647, beatsTonight: [], gifts: 0,
    board: night.board || null, off: new Set(), bottles: [],
  };
  if (night.stocked && g.stock) { for (const id of night.board || []) N.portions[id] = g.stock[id] || 0; }
  else for (const it of content.menu.items) if (it.portions) N.portions[it.id] = it.portions;
  const evr = night.eventRule || {};
  const kept = new Set(effects(g, content, 'keeps').flat());
  for (const st of evr.stationsOff || []) if (!kept.has(st)) N.off.add(st);
  if (night.intro) N.feed.push({ type: 'scene', scene: night.intro });
  return N;
}

const emit = (N, e) => { N.feed.push(e); return e; };
/** The night's own dice (seeded, saved with nothing: a replayed night rolls the same). */
function roll(N) { N.rng = (N.rng * 48271) % 2147483647; return N.rng / 2147483647; }
const seatsFree = (N) => N.seats.slice(1).some((x) => !x);
/** Can this dish be cooked tonight: on the board (if there is one), in stock, its station working. */
export function dishOk(N, content, id) {
  const it = content.items.get(id);
  if (!it) return false;
  if (N.off.has(it.station)) return false;
  if (it.pantry) return true; // always in the house
  if (it.portions !== undefined || N.portions[id] !== undefined) { if ((N.portions[id] ?? 1) <= 0) return false; }
  if (N.board && it.kind === 'dish' && !it.special && !N.board.includes(id)) return false;
  return true;
}
export function drinkOk(N, content, id) {
  const it = content.items.get(id);
  return !!it && it.kind === 'drink' && !it.offmenu && (!it.needs || hasUpgrade(N.game, it.needs));
}
/** The dishes on offer tonight (the board, or the module's first-week menu before there is one). */
export function tonightsDishes(N, content) {
  const P = content.M.pantry;
  if (N.board) {
    const list = N.board.map((id) => content.items.get(id)).filter(Boolean);
    // when the board runs dry, the pantry's fallback dish
    if (!list.some((it) => dishOk(N, content, it.id)) && P.fallback) list.push(content.items.get(P.fallback));
    return list;
  }
  return content.menu.items.filter((it) => it.kind === 'dish' && !it.offmenu && !it.special && it.board !== false && it.seasons && P.firstWeek.includes(it.id));
}
/** A walk-in's order from their tastes and what is on tonight. */
function pickOrder(N, content, c, which) {
  const p = person(content, c.who);
  const pref = p.prefers || {};
  const wants = [];
  if (which !== 'dish') {
    const drinks = (pref.drinks || content.M.service.walkinDrinks).filter((d) => drinkOk(N, content, d));
    if (drinks.length) wants.push(drinks[Math.floor(roll(N) * drinks.length)]);
  }
  const dishes = tonightsDishes(N, content).filter((it) => dishOk(N, content, it.id));
  if (dishes.length) {
    const tags = pref.tags || [];
    const score = (it) => (it.tags || []).filter((x) => tags.includes(x)).length + roll(N) * 1.2 + (N.night.season && (it.shun || []).includes(N.night.season) ? 0.4 : 0);
    const best = dishes.map((it) => [score(it), it]).sort((a, b) => b[0] - a[0])[0][1];
    wants.push(best.id);
  } else if (which === 'dish' && content.M.pantry.fallback) wants.push(content.M.pantry.fallback);
  return wants;
}
const mark = (N, key) => { if (N.marks[key] === undefined) N.marks[key] = N.clock; };
const person = (content, who) => content.people[who];
const live = (N) => N.order.map((id) => N.custs[id]).filter((c) => c.state !== 'gone');

export function tip(N, key) {
  if (N.game.tipsSeen.includes(key)) return;
  N.game.tipsSeen.push(key);
  emit(N, { type: 'tip', key });
}

function arrive(N, content, a) {
  const p = person(content, a.who);
  const id = `${a.who}#${a.idx}`;
  const rounds = a.rounds || [].concat(a.order ?? 0).map((o) => ({ wants: (p.orders || [[]])[o] || [], eat: a.eat || 8 }));
  const c = {
    id, who: a.who, kind: p.kind, arrival: a, state: 'door', since: N.clock, seat: 0,
    patience: p.patience || 3, maxPatience: p.patience || 3, mood: 0,
    round: 0, rounds, pending: null, served: [], alcohol: 0, eatUntil: 0, billAt: a.billAt ?? 0,
    shimeDone: false, cared: false, out: 0, smoked: false,
  };
  N.custs[id] = c; N.order.push(id);
  a.done = true;
  emit(N, { type: 'arrive', id });
  if (p.kind === 'walkin') emit(N, { type: 'bark', id, line: bark(p, 'arrive', N.clock) });
  tip(N, 'door');
  return c;
}

export function bark(p, kind, salt = 0) {
  const list = p.barks && p.barks[kind];
  if (!list || !list.length) return null;
  return list[Math.abs(Math.floor(salt)) % list.length];
}

// ---------------------------------------------------------------- time

/** Advances the night by dt minutes. */
export function tick(N, content, dt) {
  if (N.phase === 'closed') return;
  let left = dt;
  while (left > 1e-9) {
    const step = Math.min(0.5, left);
    left -= step;
    stepOnce(N, content, step);
  }
}

function stepOnce(N, content, dt) {
  const C = content.clock;
  const before = N.clock;
  N.clock = Math.min(C.close, N.clock + dt);
  const t = N.clock;
  // arrivals
  for (const a of N.arrivals) {
    if (a.done || t >= C.lastOrders) continue;
    let at = a.at ?? 0;
    if (a.after) { const m = N.marks[a.after]; if (m === undefined) continue; at = Math.max(at, m + (a.delay || 0)); }
    if (t >= at) arrive(N, content, a);
  }
  // scripted events
  for (const ev of N.night.events || []) {
    if (N.fired.includes(ev) || t < ev.at) continue;
    N.fired.push(ev);
    runEvent(N, content, ev);
  }
  // kitchen
  kitchen(N, content);
  // customers
  for (const c of live(N)) customerStep(N, content, c, dt, before);
  // neighbours
  neighbours(N, content, dt);
  // overheard bubbles that passed
  for (const o of N.overheard) {
    if (o.state !== 'open') continue;
    const a = N.custs[o.a], b = N.custs[o.b];
    if (t > o.until || !SEATED.has(a.state) || !SEATED.has(b.state) || a.state === 'bill' || b.state === 'bill') {
      o.state = 'missed'; N.missed.push(o.conv);
      emit(N, { type: 'missed', conv: o.conv });
    }
  }
  // phases
  if (before < C.lastOrders && t >= C.lastOrders) {
    N.phase = 'last'; emit(N, { type: 'lastOrders' }); tip(N, 'lastOrders');
    for (const a of N.arrivals) a.done = true;
    for (const c of live(N)) if (c.state === 'order' && c.round > 0) { c.state = 'done'; c.since = t; }
  }
  if (t >= C.close) {
    // Closing time: whatever is on the fire is done now.
    for (const k of N.tickets) if (k.state === 'queued' || k.state === 'cooking') { k.state = 'ready'; k.readySince = t; emit(N, { type: 'ready', ticket: k.id, id: k.cust }); }
    for (const c of live(N)) {
      if (c.state === 'leaving' && N.clock - c.since >= 0) { c.state = 'gone'; if (N.seats[c.seat] === c.id) N.seats[c.seat] = null; emit(N, { type: 'gone', id: c.id }); continue; }
      if (c.state === 'door' || c.state === 'seating') leave(N, content, c, 'closed');
      else if (c.state === 'out') { c.state = 'done'; c.since = N.clock; emit(N, { type: 'back', id: c.id }); askBill(N, c); }
      else if (SEATED.has(c.state) && c.state !== 'bill' && !hasOpenTickets(N, c)) askBill(N, c);
    }
  }
}

function runEvent(N, content, ev) {
  if (ev.do === 'moveNext') {
    if (ev.unlessHeard && (N.heardTonight.includes(ev.unlessHeard) || N.overheard.some((o) => o.conv === ev.unlessHeard))) return;
    const c = live(N).find((x) => x.who === ev.who && SEATED.has(x.state) && x.state !== 'bill');
    const d = live(N).find((x) => x.who === ev.to && SEATED.has(x.state) && x.state !== 'bill');
    if (!c || !d || content.venue.beside(c.seat, d.seat)) return;
    const free = content.venue.near[d.seat].find((s) => !N.seats[s]);
    if (!free) return;
    N.seats[c.seat] = null; c.seat = free; N.seats[free] = c.id;
    emit(N, { type: 'moved', id: c.id });
  }
  if (ev.do === 'gift') {
    // a night's custom: on the house for everyone seated
    const it = content.items.get(ev.item);
    for (const c of live(N)) {
      if (!TABLE.includes(c.state)) continue;
      N.tickets.push({ id: N.nextTicket++, cust: c.id, item: it.id, temp: null, station: it.station, minutes: it.minutes, hot: !!it.hot, state: 'queued', free: true, extra: true, gift: true, round: c.round });
      if (c.state !== 'order') { c.state = 'waiting'; c.since = N.clock; }
      N.gifts += 1;
    }
    emit(N, { type: 'gift', item: it.id }); tip(N, 'gift');
    kitchen(N, content);
  }
  if (ev.scene) emit(N, { type: 'scene', scene: ev.scene, cust: null });
}

function hasOpenTickets(N, c) { return N.tickets.some((k) => k.cust === c.id && k.state !== 'served'); }

/** How many things a station works on at once (the counter: timing.counterSlots), with upgrades. */
export function stationSlots(N, content, st, game = N?.game) {
  let n = st === 'counter' ? content.M.timing.counterSlots : (content.stations.find((s) => s.id === st) || { slots: 1 }).slots;
  for (const add of effects(game, content, 'slots')) n += add[st] || 0;
  return n;
}

function kitchen(N, content) {
  const t = N.clock;
  const busy = {};
  for (const k of N.tickets) if (k.state === 'cooking') busy[k.station] = (busy[k.station] || 0) + 1;
  for (const k of N.tickets) {
    if (k.state !== 'queued') continue;
    const slots = stationSlots(N, content, k.station);
    if ((busy[k.station] || 0) >= slots) continue;
    busy[k.station] = (busy[k.station] || 0) + 1;
    k.state = 'cooking'; k.start = t; k.readyAt = t + k.minutes;
  }
  for (const k of N.tickets) {
    if (k.state === 'cooking' && t >= k.readyAt) {
      k.state = 'ready'; k.readySince = t;
      emit(N, { type: 'ready', ticket: k.id, id: k.cust });
      tip(N, 'ready');
    }
    if (k.state === 'ready' && N.rules.dishesCool && k.hot && !k.cold && t - k.readySince > content.M.timing.coolAfter) {
      k.cold = true; emit(N, { type: 'cold', ticket: k.id, id: k.cust });
    }
  }
}

function customerStep(N, content, c, dt, before) {
  const T = content.M.timing;
  const t = N.clock;
  const p = person(content, c.who);
  if (c.state === 'settling' && t - c.since >= T.settle) {
    c.state = c.round < c.rounds.length ? 'order' : 'done'; c.since = t;
    if (c.state === 'order') tip(N, 'order');
  }
  if (c.state === 'seating' && !seatsFree(N) && t - c.since > T.fullLeaveAfter) {
    // the counter is full: a walk-in goes elsewhere, a regular comes back another night
    c.mood -= 0.5; leave(N, content, c, 'full');
  }
  if (c.state === 'out' && t >= c.out) { c.state = c.resume || 'order'; c.since = t; emit(N, { type: 'back', id: c.id }); }
  if (c.state === 'eating' && t >= c.eatUntil) {
    // smokers step outside (respect.smokingOutside: nobody smokes indoors)
    if (p.smokes && content.M.respect.smokingOutside && !c.smoked && c.round < c.rounds.length) {
      c.smoked = true; c.state = 'out'; c.out = t + T.smokeMinutes; c.resume = 'order';
      emit(N, { type: 'bark', id: c.id, line: bark(p, 'smoke') }); tip(N, 'smoke');
    } else if (c.round < c.rounds.length && N.phase === 'open') { c.state = 'order'; c.since = t; }
    else { c.state = 'done'; c.since = t; }
  }
  if (c.state === 'done') {
    const talking = N.overheard.some((o) => o.state === 'open' && (o.a === c.id || o.b === c.id));
    const shimePending = hasOpenTickets(N, c);
    const ready = c.billAt <= t || N.phase !== 'open';
    if (!talking && !shimePending && ready && !questionWaiting(N, content, c)) askBill(N, c);
  }
  // patience
  if (WAITING.has(c.state) && N.rules.patience) {
    const waitingOnFood = c.state === 'waiting';
    const rate = (p.traits || []).includes('hurry') ? 1.5 : 1;
    const before = c.patience;
    c.patience = Math.max(0, c.patience - (dt / T.patienceMinutes) * rate * (waitingOnFood ? 0.8 : 1));
    if (Math.ceil(before) !== Math.ceil(c.patience) && c.patience <= 1 && c.patience > 0) emit(N, { type: 'bark', id: c.id, line: bark(p, 'wait', t) });
    if (c.patience <= 0) {
      if (c.kind === 'walkin') { c.mood -= 3; leave(N, content, c, 'impatient'); }
      else { c.mood -= 2; c.patience = 1; emit(N, { type: 'bark', id: c.id, line: bark(p, 'wait', t + 1) }); }
    }
  }
  if (c.state === 'leaving' && t - c.since >= T.leaving) {
    c.state = 'gone';
    if (N.seats[c.seat] === c.id) N.seats[c.seat] = null;
    emit(N, { type: 'gone', id: c.id });
  }
}

/** A regular stays while a joined question for them is waiting to be asked (until last orders). */
function questionWaiting(N, content, c) {
  if (N.phase !== 'open' || c.kind !== 'regular') return false;
  return listenersOf(N).some((by) => availableQuestions(N, content, by).some((q) => q.cust === c.id));
}

function askBill(N, c) {
  if (c.state === 'bill' || c.state === 'leaving' || c.state === 'gone') return;
  c.state = 'bill'; c.since = N.clock; c.patience = Math.max(c.patience, 1.5);
  emit(N, { type: 'bill', id: c.id }); tip(N, 'bill');
}

function leave(N, content, c, why) {
  const owed = why === 'impatient' ? billTotal(N, content, c) : 0;
  if (owed) N.takings.push({ cust: c.id, label: 'leftEarly', price: owed });
  c.state = 'leaving'; c.since = N.clock; c.why = why;
  for (const k of N.tickets) if (k.cust === c.id && k.state !== 'served') k.state = 'served', k.wasted = true;
  N.log.push({ kind: why === 'impatient' ? 'leftImpatient' : why === 'full' ? 'full' : 'turnedAway', who: c.who });
  const p = person(content, c.who);
  if (why === 'impatient') emit(N, { type: 'bark', id: c.id, line: bark(p, 'left') || bark(p, 'wait') });
  emit(N, { type: 'leave', id: c.id, why });
}

// ---------------------------------------------------------------- neighbours, talk and clashes

export function sharedTopics(content, a, b) {
  const ta = person(content, a).topics || [], tb = person(content, b).topics || [];
  return ta.filter((x) => tb.includes(x));
}

export function clashOf(content, a, b) {
  const ta = person(content, a).traits || [], tb = person(content, b).traits || [];
  return content.clashes.find((k) => (ta.includes(k.a) && tb.includes(k.b)) || (ta.includes(k.b) && tb.includes(k.a))) || null;
}

function conversationFor(N, content, a, b) {
  for (const id of N.night.conversations || []) {
    const s = content.scenes.get(id);
    if (!s || !s.pair) continue;
    const [x, y] = s.pair;
    if (!((x === a.who && y === b.who) || (x === b.who && y === a.who))) continue;
    if (N.game.heard.includes(id) || N.overheard.some((o) => o.conv === id)) continue;
    return s;
  }
  return null;
}

function neighbours(N, content, dt) {
  const t = N.clock;
  const V = content.venue;
  for (const [sa, sb] of V.pairs) {
    const a = N.custs[N.seats[sa]], b = N.custs[N.seats[sb]];
    const key = `${sa}-${sb}`;
    const ok = a && b && SEATED.has(a.state) && SEATED.has(b.state) && a.state !== 'settling' && b.state !== 'settling';
    if (!ok) { delete N.adjSince[key]; continue; }
    const pairKey = `${a.id}|${b.id}`;
    if (N.adjSince[key]?.pair !== pairKey) N.adjSince[key] = { pair: pairKey, t };
    // a conversation the night has written for this pair wins over a clash: they end up leaning in
    const clash = conversationFor(N, content, a, b) ? null : clashOf(content, a.who, b.who);
    if (clash && N.rules.clashes) {
      if (!N.clashSeen[pairKey]) {
        N.clashSeen[pairKey] = true;
        const loud = (person(content, a.who).traits || []).includes('loud') ? a : b;
        const quiet = loud === a ? b : a;
        emit(N, { type: 'bark', id: loud.id, line: bark(person(content, loud.who), 'clash') });
        emit(N, { type: 'bark', id: quiet.id, line: bark(person(content, quiet.who), 'clash') });
        emit(N, { type: 'clash', a: a.id, b: b.id });
        N.log.push({ kind: 'clash', a: a.who, b: b.who });
        tip(N, 'clash');
      }
      a.mood -= dt / 10; b.mood -= dt / 10;
      continue;
    }
    if (!sharedTopics(content, a.who, b.who).length) continue;
    if (t - N.adjSince[key].t < content.M.timing.overheardAfter) continue;
    if (N.overheard.some((o) => o.state === 'open' && (o.a === a.id || o.b === a.id || o.a === b.id || o.b === b.id))) continue;
    const conv = conversationFor(N, content, a, b);
    if (!conv) continue;
    N.overheard.push({ conv: conv.id, a: a.id, b: b.id, since: t, until: t + content.M.timing.overheardFor, state: 'open' });
    emit(N, { type: 'overheard', conv: conv.id });
    tip(N, 'overheard');
  }
}

const draughty = (N, content, s) => content.venue.draughty.includes(s) && N.night.cold && N.rules.draught && !effects(N.game, content, 'noDraught').length;

/** For the seat picker: what sitting this customer in each free seat would mean. */
export function seatHints(N, content, custId) {
  const c = N.custs[custId];
  const p = person(content, c.who);
  const V = content.venue;
  const out = [];
  for (let s = 1; s <= V.seats; s++) {
    if (N.seats[s]) continue;
    const h = { seat: s, notes: [], score: 0 };
    for (const ns of V.near[s]) {
      const o = N.custs[N.seats[ns]];
      if (!o || !SEATED.has(o.state)) continue;
      const clash = conversationFor(N, content, c, o) ? null : clashOf(content, c.who, o.who);
      if (clash) { h.notes.push({ kind: 'clash', with: o.id, why: clash.why }); h.score -= 3; continue; }
      const sh = sharedTopics(content, c.who, o.who);
      if (sh.length) { h.notes.push({ kind: 'share', with: o.id, topics: sh }); h.score += 2; }
      else h.score += 0.2;
    }
    // A conversation the night has written for this pair is worth the most.
    for (const ns of V.near[s]) {
      const o = N.custs[N.seats[ns]];
      if (o && SEATED.has(o.state) && conversationFor(N, content, c, o)) { h.notes.push({ kind: 'talk', with: o.id }); h.score += 3; }
    }
    if (p.seat === s) { h.notes.push({ kind: 'fav' }); h.score += 1; }
    if (draughty(N, content, s)) { h.notes.push({ kind: 'draught' }); h.score -= 1; }
    // couples sit together
    for (const ns of V.near[s]) { const o = N.custs[N.seats[ns]]; if (o && SEATED.has(o.state) && (c.arrival.partnerOf === o.who || o.arrival.partnerOf === c.who)) { h.notes.push({ kind: 'partner', with: o.id }); h.score += 4; } }
    if ((p.traits || []).includes('quiet')) h.score += V.quiet.includes(s) ? 0.5 : 0;
    out.push(h);
  }
  return out;
}

export function bestSeat(N, content, custId) {
  const h = seatHints(N, content, custId);
  if (!h.length) return 0;
  const mid = content.venue.center;
  // A conversation the night wants (a regular's beat) wins; then the favourite seat; then the score.
  return h.slice().sort((x, y) => y.score - x.score || Math.abs(x.seat - mid) - Math.abs(y.seat - mid))[0].seat;
}

// ---------------------------------------------------------------- actions

/** The service option a drink is poured with when none was chosen. */
const defaultOption = (content) => content.M.service.default || content.options[content.options.length - 1]?.id || null;
/** Is a service option served hot (so it can go cold on the pass)? */
export function optionHot(content, id) {
  const T = content.options.find((x) => x.id === id);
  if (!T) return false;
  if (T.hot !== undefined) return !!T.hot;
  const from = content.M.service.hotFrom;
  return from !== null && from !== undefined && content.optIndex[id] >= from;
}

/** The player does something. Returns { ok, scene?, why? }. a.by: which listener (several players). */
export function act(N, content, a) {
  const c = a.id ? N.custs[a.id] : null;
  const fail = (why) => ({ ok: false, why });
  const by = a.by || null;
  switch (a.type) {
    case 'greet': {
      if (!c || c.state !== 'door') return fail('notAtDoor');
      c.state = 'seating'; c.since = N.clock;
      mark(N, `greeted:${c.who}`);
      tip(N, 'seat');
      const scene = c.arrival.greet;
      if (scene) emit(N, { type: 'scene', scene, cust: c.id });
      else if (c.arrival.hello) { const p = person(content, c.who); const season = N.night.season; emit(N, { type: 'bark', id: c.id, line: bark({ barks: { hello: (p.barks?.['hello_' + season]) || p.barks?.hello } }, 'hello', N.n + c.seat) }); }
      return { ok: true, scene };
    }
    case 'seat': {
      if (!c || c.state !== 'seating') return fail('notSeating');
      const s = a.seat;
      if (!(s >= 1 && s <= content.venue.seats) || N.seats[s]) return fail('seatTaken');
      N.seats[s] = c.id; c.seat = s; c.state = 'settling'; c.since = N.clock;
      const p = person(content, c.who);
      if (p.seat === s) c.mood += 1;
      if (draughty(N, content, s)) { c.mood -= 1; N.log.push({ kind: 'draught', who: c.who }); }
      c.patience = Math.min(c.maxPatience, c.patience + 0.5);
      mark(N, `seated:${c.who}`);
      tip(N, 'otoshi');
      emit(N, { type: 'seated', id: c.id });
      return { ok: true };
    }
    case 'takeOrder': {
      if (!c || c.state !== 'order') return fail('notOrdering');
      const r = c.rounds[c.round] || { wants: [] };
      if (!c.pending) {
        let wants = r.pick ? pickOrder(N, content, c, r.pick) : [...(r.wants || [])];
        // what they wanted may be gone: the next thing on the board, and a word about it
        const gone = wants.filter((w) => content.items.get(w)?.kind === 'dish' && !dishOk(N, content, w));
        if (gone.length) {
          const alt = tonightsDishes(N, content).find((it) => dishOk(N, content, it.id) && !wants.includes(it.id));
          wants = wants.filter((w) => !gone.includes(w)).concat(alt ? [alt.id] : []);
          emit(N, { type: 'bark', id: c.id, line: bark(person(content, c.who), 'soldout', N.clock) });
        }
        c.pending = { wants, choose: r.choose || null, temp: null, free: [], scenePlayed: false };
      }
      if (r.scene && !c.pending.scenePlayed) {
        c.pending.scenePlayed = true;
        emit(N, { type: 'scene', scene: r.scene, cust: c.id });
        return { ok: true, scene: r.scene };
      }
      const care = careCheck(N, content, c);
      if (care && c.arrival.careScene && !c.cared) {
        c.cared = true;
        emit(N, { type: 'scene', scene: c.arrival.careScene, cust: c.id });
        return { ok: true, scene: c.arrival.careScene };
      }
      return { ok: true, sheet: true, care };
    }
    case 'placeOrder': {
      if (!c || c.state !== 'order' || !c.pending) return fail('notOrdering');
      const wants = [...c.pending.wants];
      if (c.pending.choose) {
        const it = content.items.get(a.dish);
        if (!it || it.kind !== 'dish' || it.offmenu) return fail('chooseDish');
        if (!dishOk(N, content, it.id)) return fail('soldOut');
        wants.push(it.id);
      }
      if (a.swapToTea) { const i = wants.findIndex((w) => content.items.get(w)?.alcohol); if (i >= 0) { wants[i] = a.swapToTea; c.mood += 1; N.log.push({ kind: 'care', who: c.who }); c.cared = true; } }
      for (const w of wants) {
        const it = content.items.get(w);
        if (!it) return fail('unknownItem');
        if (it.kind === 'dish' && !it.special && !it.pantry && N.portions[w] !== undefined && N.portions[w] <= 0) return fail('soldOut');
      }
      const faster = effects(N.game, content, 'faster');
      for (const w of wants) {
        const it = content.items.get(w);
        let station = it.station, minutes = it.minutes, temp = null;
        if (it.options) {
          // a service option: the temperature of a sake, a wine from the cask or the bottle, a short or long coffee
          temp = a.temp || c.pending.temp || defaultOption(content);
          if (Array.isArray(it.options) && !it.options.includes(temp)) temp = it.options[it.options.length - 1];
          const T = content.options.find((x) => x.id === temp);
          if (!T) return fail('badTemp');
          station = T.station; minutes = T.minutes;
        }
        if (N.portions[w] !== undefined && it.kind === 'dish' && N.portions[w] > 0) N.portions[w] -= 1;
        for (const f of faster) if (f[station]) minutes = Math.max(f.min ?? 1, Math.round(minutes * f[station]));
        if (it.alcohol) c.alcohol += 1;
        N.tickets.push({ id: N.nextTicket++, cust: c.id, item: w, temp, station, minutes, hot: !!it.hot || (temp && optionHot(content, temp)),
          state: 'queued', free: (c.pending.free || []).includes(w), gesture: a.gesture || null, round: c.round });
      }
      c.state = 'waiting'; c.since = N.clock; c.pending = null;
      tip(N, 'cooking');
      kitchen(N, content);
      return { ok: true };
    }
    case 'dropSoldOut': {
      // the order sheet drops what ran out while it was open
      if (!c || !c.pending) return fail('notOrdering');
      c.pending.wants = c.pending.wants.filter((w) => content.items.get(w)?.kind !== 'dish' || dishOk(N, content, w));
      return { ok: true };
    }
    case 'serve': {
      if (!c) return fail('noOne');
      const ready = N.tickets.filter((k) => k.cust === c.id && k.state === 'ready');
      if (!ready.length) return fail('nothingReady');
      for (const k of ready) serveTicket(N, content, c, k);
      if (!hasOpenTickets(N, c) && c.state === 'waiting') {
        const r = c.rounds[c.round];
        const extra = N.tickets.filter((k) => k.cust === c.id && k.round === c.round && !k.shime && !k.extra).length === 0;
        const wasShime = ready.some((k) => k.shime);
        c.patience = Math.min(c.maxPatience, c.patience + 1);
        if (wasShime) { c.state = 'eating'; c.eatUntil = N.clock + 6; c.billAt = Math.min(c.billAt || 0, N.clock + 6); }
        else if (extra) { c.state = 'eating'; c.eatUntil = N.clock + 8; }
        else {
          c.state = 'eating'; c.eatUntil = N.clock + ((r && r.eat) || 8);
          mark(N, `served:${c.who}:${c.round}`);
          if (r && r.served) emit(N, { type: 'scene', scene: r.served, cust: c.id });
          c.round += 1;
        }
        c.since = N.clock;
      }
      return { ok: true };
    }
    case 'settle': {
      if (!c || c.state !== 'bill') return fail('noBill');
      const total = billTotal(N, content, c);
      N.takings.push({ cust: c.id, label: 'bill', price: total });
      c.paid = total;
      c.state = 'leaving'; c.since = N.clock;
      const p = person(content, c.who);
      if (c.arrival.bill) emit(N, { type: 'scene', scene: c.arrival.bill, cust: c.id });
      else emit(N, { type: 'bark', id: c.id, line: bark(p, 'leave') });
      emit(N, { type: 'paid', id: c.id, total });
      return { ok: true, total };
    }
    case 'listen': {
      const o = N.overheard.find((x) => x.conv === a.conv && x.state === 'open');
      if (!o) return fail('nothingToHear');
      if (N.rules.attentionLimit && attentionOf(N, by) <= 0) return fail('noAttention');
      if (N.rules.attentionLimit) spendAttention(N, by);
      o.state = 'heard'; o.by = by;
      N.heardTonight.push(o.conv); N.game.heard.push(o.conv);
      emit(N, { type: 'scene', scene: o.conv, cust: null, listening: true, by });
      return { ok: true, scene: o.conv };
    }
    case 'ask': {
      const q = availableQuestions(N, content, by).find((x) => x.join === a.join);
      if (!q) return fail('cannotAsk');
      const j = content.joins.find((x) => x.id === a.join);
      book(N.game, by).used.push(j.id);
      N.custs[q.cust].mood += 1;
      emit(N, { type: 'scene', scene: j.scene, cust: q.cust, by });
      return { ok: true, scene: j.scene };
    }
    case 'join': {
      const B = book(N.game, by);
      const j = content.joins.find((x) => x.id === a.join);
      if (!j || B.joins.includes(j.id)) return fail('cannotJoin');
      if (!j.notes.every((id) => B.notes.includes(id))) return fail('missingNotes');
      B.joins.push(j.id); N.joinsTonight.push(j.id);
      emit(N, { type: 'joined', join: j.id, by });
      tip(N, j.kind === 'question' ? 'question' : 'gesture');
      return { ok: true };
    }
    case 'gesture': {
      const j = content.joins.find((x) => x.id === a.join);
      if (!j || !gestureReady(N, content, j, by) || !c || c.who !== j.who) return fail('noGesture');
      if (!TABLE.includes(c.state)) return fail('noGesture');
      const it = content.items.get(j.item);
      N.tickets.push({ id: N.nextTicket++, cust: c.id, item: it.id, temp: null, station: it.station, minutes: it.minutes, hot: !!it.hot, state: 'queued', free: true, extra: true, gesture: j.id, round: c.round, ...(by ? { by } : {}) });
      if (c.state !== 'order') { c.state = 'waiting'; c.since = N.clock; }
      kitchen(N, content);
      return { ok: true };
    }
    case 'offerClosing':
    case 'offerShime': {
      if (!canOfferShime(N, content, c)) return fail('noShime');
      const id = content.M.closing.item;
      const it = content.items.get(id);
      c.shimeDone = true;
      N.tickets.push({ id: N.nextTicket++, cust: c.id, item: id, temp: null, station: it.station, minutes: it.minutes, hot: !!it.hot, state: 'queued', shime: true, extra: true, round: c.round });
      c.state = 'waiting'; c.since = N.clock;
      kitchen(N, content);
      return { ok: true };
    }
    case 'sceneDone': return sceneDone(N, content, a);
    case 'close': {
      if (!canClose(N, content)) return fail('notYet');
      N.phase = 'closed';
      return { ok: true };
    }
    default: return fail('unknown');
  }
}

/** The care rule: past respect.careAfter alcoholic drinks the host thinks twice. Never a reward. */
export function careCheck(N, content, c) {
  if (!N.rules.careNudge || !c.pending || c.cared) return null;
  const more = c.pending.wants.filter((w) => content.items.get(w)?.alcohol).length;
  if (more && c.alcohol + more > content.M.respect.careAfter) return { had: c.alcohol };
  return null;
}

function serveTicket(N, content, c, k) {
  const p = person(content, c.who);
  const it = content.items.get(k.item);
  k.state = 'served'; k.servedAt = N.clock;
  if (k.shime && c.arrival.shime) emit(N, { type: 'scene', scene: c.arrival.shime, cust: c.id });
  if (k.shime) N.shimes += 1;
  c.served.push({ item: k.item, temp: k.temp, free: k.free, shime: !!k.shime });
  let score = 1, kind = null;
  const likes = p.likes || {}, dislikes = p.dislikes || {};
  if ((likes.items || []).includes(it.id)) score += 1;
  else if ((it.tags || []).some((x) => (likes.tags || []).includes(x))) score += 1;
  if ((it.tags || []).some((x) => (dislikes.tags || []).includes(x))) { score -= 2; kind = 'dislike'; }
  if (N.night.cold && (it.tags || []).includes('warming')) { const w = effects(N.game, content, 'coldWarming'); score += w.length ? Math.max(...w) : 0.5; }
  if (N.night.season && (it.shun || []).includes(N.night.season)) score += 0.5;
  if (N.night.eventRule?.heat) { if ((it.tags || []).includes('cooling')) score += 0.5; if ((it.tags || []).includes('warming') && it.kind === 'dish') score -= 0.5; }
  for (const tb of effects(N.game, content, 'tagBonus')) for (const [tag, v] of Object.entries(tb)) if ((it.tags || []).includes(tag)) score += v;
  if (k.temp && likes.option) {
    const d = Math.abs(content.optIndex[k.temp] - content.optIndex[likes.option]);
    // "Like the first time" only makes sense once there was a first time.
    const before = c.kind === 'regular' && N.game.regulars[c.who].served.some((x) => x.temp === k.temp && x.night < N.n);
    if (d === 0) { score += 1; if (!kind) kind = before ? 'temp' : 'good'; } else if (d >= 2) { score -= 1; if (!kind) kind = 'tempoff'; }
  }
  if (k.cold) { score -= 1.5; kind = 'cold'; }
  c.mood += score;
  if (!kind) kind = score >= 2 ? 'good' : score >= 1 ? 'ok' : 'bad';
  const line = bark(p, kind, N.clock + k.id) || bark(p, score >= 2 ? 'good' : score >= 1 ? 'ok' : 'bad', k.id);
  emit(N, { type: 'served', id: c.id, ticket: k.id, item: k.item, score, line });
  if (c.kind === 'regular') {
    const r = N.game.regulars[c.who];
    r.served.push({ item: k.item, temp: k.temp, night: N.n });
    // a regular who remembers how it was poured the first time (person.remember.firstOption: the flag)
    const flag = p.remember?.firstOption;
    if (k.temp && flag && N.game.flags[flag] === undefined) N.game.flags[flag] = k.temp;
  }
  // A joined gesture: the right dish, to the right person, at the right moment.
  for (const by of listenersOf(N)) {
    const B = book(N.game, by);
    for (const j of content.joins) {
      if (j.kind !== 'gesture' || j.who !== c.who || j.item !== k.item) continue;
      if (!B.joins.includes(j.id) || B.used.includes(j.id)) continue;
      if (j.when === 'cold' && !N.night.cold) continue;
      B.used.push(j.id); c.mood += 2;
      emit(N, { type: 'scene', scene: j.scene, cust: c.id, ...(by ? { by } : {}) });
    }
  }
}

export function billTotal(N, content, c) {
  let sum = content.menu.cover.price;
  for (const k of N.tickets) {
    if (k.cust !== c.id || k.state !== 'served' || k.wasted || k.free) continue;
    sum += content.items.get(k.item).price;
  }
  return sum;
}

/** The closing dish (module closing.item) can be offered late, after a first round. */
export function canOfferShime(N, content, c) {
  if (!c || c.shimeDone || N.phase === 'closed' || !content.M.closing.item) return false;
  if (N.clock < content.clock.closingFrom) return false;
  if (!['eating', 'done'].includes(c.state) || c.round < 1) return false;
  return true;
}
export const canOfferClosing = canOfferShime;

/** A join that is a story beat waits for its turn: its week has come and the arc's earlier beats are played or past. */
export function beatTurn(N, content, j) {
  const b = content.joinBeat && content.joinBeat.get(j.id);
  if (!b) return true;
  const w = N.night.w || 1;
  if (w < b.weeks[0]) return false;
  const a = content.arcs[b.who];
  return a.beats.filter((x) => x.n < b.n).every((x) => N.game.beats[x.id] !== undefined || w > x.weeks[1]);
}

/** A joined gesture that can be made tonight (the right night, not used yet). */
export function gestureReady(N, content, j, by = null) {
  const B = book(N.game, by);
  return j.kind === 'gesture' && B.joins.includes(j.id) && !B.used.includes(j.id) && (!j.when || (j.when === 'cold' && N.night.cold)) && beatTurn(N, content, j);
}

/** Gestures that can be made now: { join, cust }. */
export function availableGestures(N, content, by = null) {
  const out = [];
  for (const j of content.joins) {
    if (!gestureReady(N, content, j, by)) continue;
    const c = live(N).find((x) => x.who === j.who && TABLE.includes(x.state));
    if (!c) continue;
    if (N.tickets.some((k) => k.cust === c.id && k.item === j.item && k.state !== 'served')) continue;
    out.push({ join: j.id, cust: c.id });
  }
  return out;
}

export function availableQuestions(N, content, by = null) {
  const B = book(N.game, by);
  const out = [];
  for (const j of content.joins) {
    if (j.kind !== 'question' || !B.joins.includes(j.id) || B.used.includes(j.id) || !beatTurn(N, content, j)) continue;
    const c = live(N).find((x) => x.who === j.who && TABLE.includes(x.state));
    if (!c) continue;
    if (j.stage && content.stages.indexOf(N.game.regulars[j.who]?.stage) < content.stages.indexOf(j.stage)) continue;
    out.push({ join: j.id, cust: c.id });
  }
  return out;
}

/** Joins whose notes are all in the notebook and which are not made yet. */
export function joinable(game, content, by = null) {
  const B = book(game, by);
  return content.joins.filter((j) => !B.joins.includes(j.id) && j.notes.every((id) => B.notes.includes(id)));
}

/** The host reports a finished scene: its effects (choices' "set"), the notes it showed, the customer. */
function sceneDone(N, content, a) {
  const c = a.cust ? N.custs[a.cust] : null;
  for (const e of a.effects || []) {
    if (e.flag) Object.assign(N.game.flags, e.flag);
    if (c && c.pending) {
      if (e.wants) c.pending.wants = [...e.wants];
      if (e.temp) c.pending.temp = e.temp;
      if (e.option) c.pending.temp = e.option;
      if (e.free) c.pending.free = [].concat(e.free);
    }
    if (c && typeof e.mood === 'number') c.mood += e.mood;
    if (e.log) N.log.push({ kind: e.log, who: c ? c.who : null });
    // the first module's care scene logs its choice through a flag
    if (e.flag && e.flag.care_student) N.log.push({ kind: e.flag.care_student === 'pour' ? 'poured' : 'care', who: c ? c.who : 'student' });
  }
  for (const id of a.notes || []) addNote(N, content, id, a.by || null);
  const s = content.scenes.get(a.scene);
  // a regular's story beat counts as played when its main scene has been played
  for (const b of content.beats ? content.beats.values() : []) {
    if (b.main !== a.scene || N.game.beats[b.id] !== undefined) continue;
    N.game.beats[b.id] = N.n; N.beatsTonight.push(b.id);
    emit(N, { type: 'beat', beat: b.id });
  }
  if (s && s.overheard && N.rules.listeningTime) tick(N, content, content.M.timing.listenCost);
  if (s && s.id === N.night.intro) mark(N, 'intro');
  if (c && c.pending && c.pending.wants.some((w) => content.items.get(w)?.options)) tip(N, 'temperature');
  return { ok: true };
}

export function addNote(N, content, id, by = null) {
  const B = book(N.game, by);
  if (!content.notes.has(id) || B.notes.includes(id)) return false;
  B.notes.push(id); N.notesTonight.push(id);
  emit(N, { type: 'note', note: id, ...(by ? { by } : {}) });
  tip(N, 'notebook');
  if (joinable(N.game, content, by).length) tip(N, 'join');
  return true;
}

export function canClose(N, content) {
  if (N.phase === 'closed') return false;
  const anyone = live(N).length > 0;
  if (anyone) return false;
  return N.clock >= content.clock.lastOrders || N.arrivals.every((a) => a.done);
}

/** Nothing needs the host right now: the Wait button can skip ahead. */
export function quiet(N, content) {
  if (N.phase === 'closed' || canClose(N, content)) return false;
  const from = content.M.tutorial.joinsFrom;
  const freeSeat = seatsFree(N);
  for (const c of live(N)) if (['door', 'order', 'bill'].includes(c.state) || (c.state === 'seating' && freeSeat)) return false;
  if (N.tickets.some((k) => k.state === 'ready')) return false;
  if (N.overheard.some((o) => o.state === 'open') && (anyAttention(N) || !N.rules.attentionLimit)) return false;
  for (const by of listenersOf(N)) if (availableQuestions(N, content, by).length || availableGestures(N, content, by).length) return false;
  if (N.n >= from && live(N).some((c) => canOfferShime(N, content, c) && c.arrival.shime)) return false;
  if (N.n >= from && listenersOf(N).some((by) => joinable(N.game, content, by).length)) return false;
  return true;
}

/** Skips quiet time, a minute at a time, until something needs the host. */
export function waitAhead(N, content, max = 240) {
  let n = 0;
  // stops at a new scene or tip (what the host had not drained yet does not count: replays agree)
  const from = N.feed.length;
  while (n < max && quiet(N, content) && N.clock < content.clock.close) {
    tick(N, content, 1); n++;
    if (N.feed.slice(from).some((e) => e.type === 'scene' || e.type === 'tip')) break;
  }
  if (N.clock >= content.clock.close) tick(N, content, 0.5);
  return n;
}

// ---------------------------------------------------------------- the "Now:" line

/** What to do next: { key, p, target } — target says what to highlight. by: whose notebook and attention. */
export function guide(N, content, by = null) {
  const cs = live(N);
  const name = (c) => c.who;
  const from = content.M.tutorial.joinsFrom;
  const door = cs.find((c) => c.state === 'door');
  if (door) return { key: 'guide.greet', p: { who: name(door) }, target: { kind: 'door', id: door.id } };
  const seating = cs.find((c) => c.state === 'seating');
  if (seating && !seatsFree(N)) {
    const ready0 = N.tickets.find((k) => k.state === 'ready');
    if (!ready0) return { key: 'guide.full', p: { who: seating.who }, target: { kind: 'wait' } };
  }
  if (seating && seatsFree(N)) {
    const s = bestSeat(N, content, seating.id);
    const h = seatHints(N, content, seating.id).find((x) => x.seat === s);
    const share = h && h.notes.find((x) => x.kind === 'share');
    const clash = cs.find((o) => o !== seating && SEATED.has(o.state) && clashOf(content, seating.who, o.who));
    let key = 'guide.seat';
    const p = { who: name(seating), seat: s };
    const talk = h && h.notes.find((x) => x.kind === 'talk');
    const partner = h && h.notes.find((x) => x.kind === 'partner');
    if (partner) { key = 'guide.seatPartner'; p.other = N.custs[partner.with].who; }
    else if (talk) { key = 'guide.seatTalk'; p.other = N.custs[talk.with].who; }
    else if (share) { key = 'guide.seatShare'; p.other = N.custs[share.with].who; p.topic = share.topics[0]; }
    else if (clash) { key = 'guide.seatClash'; p.other = clash.who; }
    else if (h && h.notes.some((x) => x.kind === 'fav')) key = 'guide.seatFav';
    return { key, p, target: { kind: 'seat', seat: s, id: seating.id } };
  }
  const ready = N.tickets.find((k) => k.state === 'ready');
  if (ready) { const c = N.custs[ready.cust]; return { key: 'guide.serve', p: { who: name(c), seat: c.seat, item: ready.item, temp: ready.temp }, target: { kind: 'seat', seat: c.seat, id: c.id } }; }
  const open = N.overheard.find((o) => o.state === 'open');
  if (open && (attentionOf(N, by) > 0 || !N.rules.attentionLimit)) {
    const a = N.custs[open.a], b = N.custs[open.b];
    return { key: 'guide.listen', p: { a: a.seat, b: b.seat, left: attentionOf(N, by) }, target: { kind: 'overheard', conv: open.conv } };
  }
  const bill = cs.find((c) => c.state === 'bill');
  if (bill) return { key: 'guide.bill', p: { who: name(bill), seat: bill.seat }, target: { kind: 'seat', seat: bill.seat, id: bill.id } };
  const order = cs.find((c) => c.state === 'order');
  if (order) return { key: 'guide.order', p: { who: name(order), seat: order.seat }, target: { kind: 'seat', seat: order.seat, id: order.id } };
  if (canClose(N, content)) return { key: 'guide.close', p: {}, target: { kind: 'noren' } };
  if (N.n >= from) {
    const j = joinable(N.game, content, by)[0];
    if (j) return { key: 'guide.join', p: { subject: content.notes.get(j.notes[0]).subject }, target: { kind: 'notebook' } };
  }
  const q = availableQuestions(N, content, by)[0];
  if (q) { const c = N.custs[q.cust]; return { key: 'guide.ask', p: { who: name(c), seat: c.seat, join: q.join }, target: { kind: 'seat', seat: c.seat, id: c.id } }; }
  const gs = availableGestures(N, content, by)[0];
  if (gs) { const c = N.custs[gs.cust]; return { key: 'guide.gesture', p: { who: name(c), seat: c.seat, join: gs.join }, target: { kind: 'seat', seat: c.seat, id: c.id } }; }
  if (N.n >= from) {
    const sh = cs.find((c) => canOfferShime(N, content, c) && c.arrival.shime);
    if (sh) return { key: 'guide.shime', p: { who: name(sh), seat: sh.seat }, target: { kind: 'seat', seat: sh.seat, id: sh.id } };
  }
  if (canClose(N, content)) return { key: 'guide.close', p: {}, target: { kind: 'noren' } };
  const cooking = N.tickets.filter((k) => k.state === 'cooking' || k.state === 'queued');
  if (cooking.length) {
    const k = cooking.slice().sort((x, y) => (x.readyAt ?? 1e9) - (y.readyAt ?? 1e9))[0];
    return { key: 'guide.cooking', p: { n: cooking.length, item: k.item, who: N.custs[k.cust].who, mins: k.readyAt ? Math.max(1, Math.ceil(k.readyAt - N.clock)) : null }, target: { kind: 'wait' } };
  }
  if (cs.some((c) => c.state === 'out')) return { key: 'guide.smoke', p: {}, target: { kind: 'wait' } };
  if (cs.length) return { key: 'guide.eating', p: {}, target: { kind: 'wait' } };
  if (N.phase === 'last' || N.clock >= content.clock.lastOrders) return { key: 'guide.close', p: {}, target: { kind: 'noren' } };
  return { key: 'guide.quiet', p: {}, target: { kind: 'wait' } };
}

// ---------------------------------------------------------------- the end of the night

export function ledger(N, content) {
  const counts = {};
  let food = 0;
  for (const k of N.tickets) {
    if (k.state !== 'served' || k.wasted) continue;
    const it = content.items.get(k.item);
    const key = k.temp ? `${k.item}:${k.temp}` : k.item;
    counts[key] = counts[key] || { item: k.item, temp: k.temp, n: 0, total: 0, free: 0, cost: 0 };
    counts[key].n += 1;
    // dishes from the week's stock were paid for on market day; drinks and the first week's dishes are paid as they go
    if (!(N.night.stocked && it.kind === 'dish' && !it.special && N.board && N.board.includes(it.id))) counts[key].cost += it.cost;
    if (k.free) counts[key].free += 1; else { counts[key].total += it.price; food += it.price; }
  }
  const guests = N.order.map((id) => N.custs[id]);
  const paid = guests.filter((c) => c.paid !== undefined).length;
  const cover = (N.game.otoshi && content.menu.covers?.find((o) => o.id === N.game.otoshi)) || content.menu.cover;
  const otoshi = { n: paid, total: paid * content.menu.cover.price, cost: paid * cover.cost, id: N.game.otoshi || null };
  const early = N.takings.filter((t) => t.label === 'leftEarly').reduce((s, t) => s + t.price, 0);
  const takings = N.takings.reduce((s, t) => s + t.price, 0);
  const costs = Object.values(counts).reduce((s, x) => s + x.cost, 0) + otoshi.cost;
  const people = guests.map((c) => ({
    who: c.who, kind: c.kind, mood: c.mood, feel: c.mood >= 2 ? 'happy' : c.mood >= 0 ? 'content' : 'letDown',
    left: c.why || null, stageFrom: c.kind === 'regular' ? stageOf(content, N.game, c.who) : null,
    stageTo: c.kind === 'regular' ? stageFor(N.game.regulars[c.who].visits + 1, content) : null,
  }));
  const feelN = people.filter((p) => !p.left || p.left === 'impatient');
  const feel = feelN.length ? feelN.reduce((s, p) => s + (p.feel === 'happy' ? 1 : p.feel === 'letDown' ? -1 : 0), 0) / feelN.length : 0;
  return {
    n: N.n, lines: Object.values(counts), otoshi, takings: round2(takings), early, costs: round2(costs), net: round2(takings - costs),
    moneyBefore: N.game.money, moneyAfter: round2(N.game.money + takings - costs),
    people, notes: [...N.notesTonight], joins: [...N.joinsTonight], missed: [...N.missed], heard: [...N.heardTonight],
    log: [...N.log], shimes: N.tickets.filter((k) => k.shime && k.state === 'served').length, next: N.night.next, last: !!N.night.last,
    feel: Math.round(feel * 100) / 100, beats: [...N.beatsTonight], saturday: !!N.night.saturday, w: N.night.w || 1, stock: { ...N.portions },
    quietRun: !!N.quietRun,
  };
}

const round2 = (x) => Math.round(x * 100) / 100;

/** Ends the night: the ledger, and the game to save. */
export function closeNight(N, content, now = 0) {
  const L = ledger(N, content);
  const g = structuredCloneSafe(N.game);
  const seen = new Set();
  for (const c of N.order.map((id) => N.custs[id])) {
    if (c.kind !== 'regular' || seen.has(c.who)) continue;
    seen.add(c.who);
    const r = g.regulars[c.who];
    r.visits += 1; r.mood = round2((r.mood || 0) + c.mood);
  }
  // keepsakes: after a regular's keepsake.afterBeat beat, if the shelf has room, their name goes on a tag
  L.bottles = []; L.shelfFull = [];
  const after = content.M.keepsake.afterBeat;
  for (const who of seen) {
    const owner = arcOwner(content, who);
    if (!owner || owner !== who) continue;
    const a = content.arcs[owner];
    const b3 = a.beats.find((b) => b.n === after);
    if (!b3 || g.beats[b3.id] === undefined || (g.shelf || []).some((b) => b.who === owner)) continue;
    if ((g.shelf || []).length < shelfSize(g, content)) { g.shelf = [...(g.shelf || []), { who: owner, n: N.n }]; L.bottles.push(owner); }
    else L.shelfFull.push(owner);
  }
  for (const [id, r] of Object.entries(g.regulars)) r.stage = stageOf(content, g, id);
  L.stages = Object.fromEntries([...seen].map((who) => [who, stageOf(content, g, who)]));
  g.money = L.moneyAfter;
  g.history.push({ n: N.n, takings: L.takings, costs: L.costs, net: L.net, guests: L.people.length, notes: L.notes.length, feel: L.feel });
  if (N.night.stocked && g.stock) for (const id of Object.keys(g.stock)) g.stock[id] = Math.max(0, N.portions[id] ?? g.stock[id]);
  if (N.night.saturday && g.stock) g.lastLeft = { ...g.stock };
  L.fromPantry = N.night.stocked && N.board ? N.tickets.filter((k) => k.state === 'served' && !k.wasted && N.board.includes(k.item)).length : 0;
  g.night = N.n + 1;
  g.done = false;
  g.phase = N.night.last ? 'ending' : N.night.saturday ? 'sunday' : 'night';
  g.updated = now;
  N.phase = 'closed';
  return { ledger: L, game: g };
}
