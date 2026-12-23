// OpenIzakaya: the year, with no DOM. Turns the calendar (season.json), the regulars' arcs
// (people/*.json) and the walk-ins (cast.json) into the night that rules.js plays, and runs the
// market day: the week's sums, the board, the market, upgrades, rent, the nights you didn't see.
//
// A module's year is a list of played weeks, each of a few nights (season.json weeks[].nights); the
// first nights may be written by hand (nights.json: a tutorial), every other night is built here
// from the game so far:
//  - which regulars come, and whose story beat is ready (window open, needs met; a few at most);
//  - who walks in (by day, weather, season, events and upgrades);
//  - which conversations can be overheard (the beats' and the ambient ones).
// Everything random is seeded by the game's seed and the night, so a night is the same if replayed.
// The state keeps the first module's names: phase "sunday" is the market day, game.otoshi the
// week's cover dish, game.lease the year's verdict.

import { cond } from './story.js';
import { stageOf, shelfSize, hasUpgrade, effects } from './rules.js';

// ---------------------------------------------------------------- randomness

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function rng(seed, key) {
  let a = hash(`${seed}:${key}`);
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickOf = (r, list) => list[Math.floor(r() * list.length) % list.length];

// ---------------------------------------------------------------- the calendar

export const nightsIn = (content) => content.calendar.nights;
export const weekOfNight = (content, n) => content.calendar.week(n);
export const dayOfNight = (content, n) => content.calendar.day(n);

/** What the calendar says about night n. */
export function nightInfo(content, n) {
  const S = content.season, K = content.calendar;
  const w = K.week(n), d = K.dayIndex(n);
  const wk = S.weeks[w - 1];
  const nt = wk.nights[d];
  return { n, w, d, day: nt.day, season: wk.season, weather: nt.weather, deg: nt.deg, cold: nt.deg <= S.coldBelow,
    event: nt.event || null, label: wk.label, last: n === K.nights, saturday: d === K.perWeek - 1 };
}

export const seasonOfWeek = (content, w) => content.season.weeks[Math.min(content.calendar.weeks, Math.max(1, w)) - 1].season;

// ---------------------------------------------------------------- the condition environment

/** The env that story conditions read (story.js cond), from the game between or during nights. */
export function envOf(content, game, extra = {}) {
  const w = weekOfNight(content, Math.min(nightsIn(content), game.night));
  return {
    flags: game.flags, notes: game.notes, joins: game.joins, used: game.used, heard: game.heard, beats: game.beats || {},
    night: game.night, week: w, season: seasonOfWeek(content, w), upgrades: game.upgrades || [],
    stage: (who) => stageOf(content, game, who), outcome: (who) => outcomeOf(content, game, who),
    lease: game.lease || null, choice: (content.M.ending.choiceFlag && game.flags?.[content.M.ending.choiceFlag]) || null,
    stageOrder: content.stages, ...extra,
  };
}

// ---------------------------------------------------------------- arcs, beats and outcomes

export function beatsDone(content, game, who) {
  const a = content.arcs[who];
  return a ? a.beats.filter((b) => game.beats?.[b.id] !== undefined) : [];
}

/** The next beat of an arc: the first one neither played nor missed (its window closed before week w). */
export function nextBeat(content, game, who, w) {
  const a = content.arcs[who];
  if (!a) return null;
  for (const b of a.beats) {
    if (game.beats?.[b.id] !== undefined) continue;
    if (w > b.weeks[1]) continue; // missed
    return b;
  }
  return null;
}

/** resolved / open / drifted: fixed once decided (when the last beat comes due); before that, the
 *  outcome the arc is heading for. */
export function outcomeOf(content, game, who) {
  if (game.outcomes?.[who]) return game.outcomes[who];
  return computeOutcome(content, game, who);
}

export function computeOutcome(content, game, who) {
  const a = content.arcs[who];
  if (!a) return null;
  const O = content.M.outcomes;
  const played = a.beats.filter((b) => b.n >= O.drift.from && b.n <= O.drift.to && game.beats?.[b.id] !== undefined).length;
  if (played < O.drift.min) return 'drifted';
  const env = envOf(content, game, { outcome: () => 'open' });
  const ok = (a.resolved || []).every((c) => cond(c, env));
  const st = stageOf(content, game, who);
  return ok && O.resolvedStages.includes(st) ? 'resolved' : 'open';
}

/** Arcs whose last beat is due by week w get their outcome fixed now. */
function settleOutcomes(content, game, w) {
  game.outcomes = game.outcomes || {};
  // outcomes.settle "end": nothing is fixed before the year's end (for arcs whose last beat decides them)
  if (content.M.outcomes.settle === 'end') return;
  for (const [who, a] of Object.entries(content.arcs)) {
    if (game.outcomes[who]) continue;
    const last = a.beats[a.beats.length - 1];
    const nb = nextBeat(content, game, who, w);
    if ((nb && nb.id === last.id && w >= last.weeks[0]) || (!nb && w >= last.weeks[0])) game.outcomes[who] = computeOutcome(content, game, who);
  }
}

export const drifted = (game, who) => game.outcomes?.[who] === 'drifted';

// ---------------------------------------------------------------- the board

/** Dishes that can go on the board in a season. */
export function boardPool(content, game, season) {
  return content.menu.items.filter((it) => it.kind === 'dish' && it.board && (it.seasons || []).includes(season));
}
export const boardSize = (game, content) => Math.max(content.M.market.board, ...effects(game, content, 'board'));
export const inShun = (it, season) => (it.shun || []).includes(season);
/** What a portion costs at the market this season (cheaper at its peak). */
export function marketCost(it, season, content) { return Math.round(it.cost * (inShun(it, season) ? content.M.market.peak : 1) * 100) / 100; }
export const portionSteps = (content) => content.M.market.steps;

/** A sensible board for a season: dishes at their peak first, then the cheapest, keeping stations mixed. */
export function defaultBoard(content, game, season, keep = []) {
  const pool = boardPool(content, game, season);
  const size = boardSize(game, content);
  const per0 = content.M.market.perStation;
  const chosen = keep.filter((id) => pool.some((it) => it.id === id)).slice(0, size);
  const rank = pool.filter((it) => !chosen.includes(it.id)).sort((a, b) => (inShun(b, season) - inShun(a, season)) || (a.cost - b.cost));
  const per = {};
  for (const id of chosen) { const st = content.items.get(id).station; per[st] = (per[st] || 0) + 1; }
  for (const it of rank) { if (chosen.length >= size) break; if ((per[it.station] || 0) >= per0) continue; chosen.push(it.id); per[it.station] = (per[it.station] || 0) + 1; }
  for (const it of rank) { if (chosen.length >= size) break; if (!chosen.includes(it.id)) chosen.push(it.id); }
  return chosen;
}
/** The week's cover dish: one of the season's own (not an all-year one), else the first. */
export function defaultCover(content, season) {
  const all = Object.keys(content.season.seasons || {}).length || 4;
  const list = content.menu.covers;
  if (!list.length) return null;
  return (list.find((o) => o.seasons.includes(season) && o.seasons.length < all) || list[0]).id;
}
export const defaultOtoshi = defaultCover;

// ---------------------------------------------------------------- building a night

/** The scheduler's times, from the module or from the clock. */
export function schedOf(content) {
  const S = content.M.scheduler, C = content.clock;
  return {
    start: S.start, maxBeats: S.maxBeats, regularChance: S.regularChance, walkins: S.walkins,
    billBy: S.billBy ?? C.close - 15, partnerBillBy: S.partnerBillBy ?? C.close - 12, partnerLateBy: S.partnerLateBy ?? C.close - 35,
    lateArrival: S.lateArrival ?? C.lastOrders - 10, walkinsUntil: S.walkinsUntil ?? C.lastOrders - 12, secondRoundBefore: S.secondRoundBefore ?? C.lastOrders - 30,
    stayTogether: S.stayTogether ?? 40,
  };
}

/** Who comes tonight and why: { info, visitors: Map who → { beat?, with? }, beats: [ids], walkins: [ids] }. */
export function planNight(content, game) {
  const n = game.night;
  const info = nightInfo(content, n);
  const w = info.w;
  const P = schedOf(content);
  settleOutcomes(content, game, w);
  const R = rng(game.seed || 1, `plan:${n}`);
  const rule = (info.event && content.season.eventRules[info.event]) || {};
  const env = envOf(content, game, { event: info.event, weather: info.weather, cold: info.cold, week: w, season: info.season });
  const visitors = new Map();
  const beats = [];
  const arcs = Object.values(content.arcs).sort((a, b) => a.at[0] - b.at[0]);
  for (const a of arcs) {
    if (w < (a.from || 1) || drifted(game, a.who)) continue;
    const b = nextBeat(content, game, a.who, w);
    const usual = a.days.includes(info.day);
    const comes = usual || rule.allRegulars;
    if (b && !b.authored && w >= b.weeks[0] && (b.needs || []).every((c) => cond(c, env))) {
      const eventCall = (b.events || []).includes(info.event);
      // an event beat waits for its event night if that night is still ahead in the window
      const waitsForEvent = (b.events || []).length && !eventCall && eventAhead(content, b, n);
      const partnerBusy = b.with && drifted(game, b.with);
      if ((comes || eventCall) && !waitsForEvent && !partnerBusy && beats.length < P.maxBeats) {
        visitors.set(a.who, { beat: b });
        beats.push(b.id);
        if (b.with && !visitors.has(b.with)) visitors.set(b.with, { with: a.who });
        continue;
      }
    }
    if (comes && !visitors.has(a.who) && (rule.allRegulars || R() < P.regularChance)) visitors.set(a.who, {});
  }
  // a partner already coming for another beat still counts as "with"
  for (const [who, v] of visitors) if (v.beat?.with && visitors.get(v.beat.with) && !visitors.get(v.beat.with).beat) visitors.get(v.beat.with).with = who;
  // walk-ins
  const W = content.season.walkins, WK = P.walkins;
  let k = (W[info.day] || WK.base) + (W[info.weather] || 0) + (rule.walkins || 0) + effects(game, content, 'walkins').reduce((s, x) => s + x, 0);
  k += Math.round(reputation(game) * 2);
  k = Math.max(WK.min, Math.min(WK.max, k - Math.max(0, visitors.size - WK.crowd)));
  const pool = Object.entries(content.people).filter(([, p]) => p.kind === 'walkin' && !(p.only || []).length && (p.from || 1) <= w).map(([id]) => id);
  const walkins = [...(rule.extra || [])].filter((id) => content.people[id]);
  while (walkins.length < k && pool.length) {
    const id = pickOf(R, pool);
    if (walkins.filter((x) => x === id).length >= 1 && R() < WK.repeat) continue;
    walkins.push(id);
  }
  return { info, visitors, beats, walkins, rule };
}

function eventAhead(content, b, n) {
  for (let m = n + 1; m <= nightsIn(content); m++) {
    const i = nightInfo(content, m);
    if (i.w > b.weeks[1]) return false;
    if ((b.events || []).includes(i.event)) return true;
  }
  return false;
}

/** The night rules.startNight plays: a hand-written night, or one built from the plan. */
export function nightFor(content, game) {
  const n = game.night;
  const info = nightInfo(content, n);
  const authored = content.nights.find((x) => x.n === n);
  const evr = (info.event && content.season.eventRules[info.event]) || {};
  const base = { w: info.w, season: info.season, label: info.label, event: info.event, eventRule: evr, last: info.last, saturday: info.saturday };
  if (authored) {
    return { ...authored, ...base, day: authored.day, weather: authored.weather, deg: authored.deg, cold: authored.cold, last: false,
      board: null, stocked: false, beats: authored.beats || [], quiet: false, next: authored.next };
  }
  const P = schedOf(content);
  const Sv = content.M.service;
  const plan = planNight(content, game);
  const R = rng(game.seed || 1, `night:${n}`);
  const start = evr.start ?? P.start;
  const arrivals = [];
  const conversations = [];
  for (const [who, v] of plan.visitors) {
    const a = content.arcs[who];
    const p = content.people[who];
    const at = Math.round(a.at[0] + R() * (a.at[1] - a.at[0]));
    const visit = v.beat?.visit || {};
    let drink = visit.wants || [p.drink || Sv.fallbackDrink];
    drink = drink.map((d) => (content.items.get(d)?.needs && !hasUpgrade(game, content.items.get(d).needs) ? Sv.fallbackDrink : d));
    const rounds = [{ scene: visit.order, wants: drink, served: visit.served, eat: 8 }];
    if (visit.food !== false) rounds.push({ choose: 'food', served: visit.served2, eat: 12 });
    const arr = { who, at, beat: v.beat?.id || null, greet: visit.greet, bill: visit.bill, shime: visit.shime, billAt: visit.billAt ?? Math.min(P.billBy, at + 60), rounds,
      hello: !v.beat && !v.with };
    arrivals.push(arr);
    if (visit.conversation) conversations.push(visit.conversation);
    // a couple: the partner arrives right after
    const part = partnerOf(content, who);
    if (part && !(visit.alone)) {
      const pp = content.people[part];
      arrivals.push({ who: part, at: visit.partnerLate ? Math.min(P.partnerLateBy, at + 35) : at + 1, partnerOf: who, billAt: Math.min(P.partnerBillBy, at + 62),
        rounds: [{ wants: [pp.drink || Sv.partnerDrink], eat: 8 }, { choose: 'food', eat: 12 }], hello: !v.beat });
    }
  }
  // people who must meet stay until the later one has been in for a while
  const meet = [...plan.visitors].filter(([, v]) => v.beat?.with).map(([who, v]) => [who, v.beat.with]);
  for (const [x, y] of meet) {
    const ax = arrivals.find((r) => r.who === x), ay = arrivals.find((r) => r.who === y);
    if (!ax || !ay) continue;
    const both = Math.max(ax.at, ay.at);
    ax.billAt = Math.max(ax.billAt, both + P.stayTogether); ay.billAt = Math.max(ay.billAt, both + P.stayTogether);
    if (ay.at > P.lateArrival) ay.at = Math.max(start + 5, ax.at - 10);
  }
  // walk-ins, spread over the night
  const slots = plan.walkins.length;
  const until = P.walkinsUntil;
  plan.walkins.forEach((who, i) => {
    const p = content.people[who];
    const lo = start + 4 + (i * (until - start)) / Math.max(1, slots), hi = lo + (until - start) / Math.max(1, slots);
    let at = Math.round(lo + R() * (hi - lo) * 0.8);
    if (p.atRange) at = Math.round(p.atRange[0] + R() * (p.atRange[1] - p.atRange[0]));
    const rounds = [{ pick: true, eat: Math.round((8 + R() * 6) * (evr.stay || 1)) }];
    if (R() < 0.8 && at < P.secondRoundBefore) rounds.push({ pick: true, eat: 10 });
    arrivals.push({ who, at, rounds, billAt: p.leaveBy ?? 0, walkin: true });
  });
  arrivals.sort((x, y) => x.at - y.at);
  // conversations: the beats' first, then ambient ones whose window is open
  const env = envOf(content, game, { event: info.event, week: info.w, season: info.season });
  const amb = [...content.ambient, ...((content.events && content.events.conversations) || [])];
  for (const cv of amb) {
    if (conversations.includes(cv.id) || game.heard.includes(cv.id)) continue;
    if (cv.weeks && (info.w < cv.weeks[0] || info.w > cv.weeks[1])) continue;
    if (!(cv.needs || []).every((c) => cond(c, env))) continue;
    const s = content.scenes.get(cv.id);
    if (s) conversations.push(cv.id);
  }
  // the hand-written nights' conversations that were missed come back
  for (const id of content.M.tutorial.returning) if (!game.heard.includes(id) && !conversations.includes(id)) conversations.push(id);
  const intro = info.event && content.events?.events?.[info.event]?.intro;
  const events = [];
  if (evr.gift) events.push({ at: evr.gift.at, do: 'gift', item: evr.gift.item });
  return { n, ...base, day: info.day, weather: info.weather, deg: info.deg, cold: info.cold, start, intro: intro && content.scenes.get(intro) ? intro : null,
    arrivals, conversations, events, board: game.board || null, stocked: !!game.stock, beats: plan.beats, quiet: plan.beats.length === 0 && !info.event,
    next: info.last ? 'next.final' : info.saturday ? 'next.sunday' : 'next.generic', visitors: [...plan.visitors.keys()] };
}

export function partnerOf(content, who) { const a = content.arcs[who]; return a && a.partnerId ? a.partnerId : null; }

// ---------------------------------------------------------------- reputation

/** −1…1: how the guests have felt lately (the last 8 nights). */
export function reputation(game) {
  const h = (game.history || []).slice(-8).filter((x) => x.feel !== undefined);
  if (!h.length) return 0;
  return Math.round((h.reduce((s, x) => s + x.feel, 0) / h.length) * 100) / 100;
}

// ---------------------------------------------------------------- the market day

/** What market morning finds: the week's sums, rent and the other weekly costs, the nights you didn't see, spoilage. */
export function marketAccount(content, game) {
  const S = content.season, E = S.economy, K = content.M.calendar;
  const w = weekOfNight(content, game.night - 1);
  const wk = S.weeks[w - 1];
  const played = (game.history || []).filter((h) => weekOfNight(content, h.n) === w);
  // the first, tutorial week may be quieter than ordinary nights: the unseen ones are counted at a floor
  const avgTakings = Math.max(E.offNightFloor || 0, played.length ? played.reduce((s, h) => s + h.takings, 0) / played.length : 0);
  const offNights = K.offNightsThisWeek + Math.max(0, wk.span - 1) * K.offNightsPerWeek;
  const offTakings = Math.round(avgTakings * E.offNightFactor * offNights);
  const offCosts = Math.round(offTakings * E.ingredientShare);
  const weeks = Math.max(1, wk.span);
  const fixed = Object.fromEntries(Object.entries(E.weekly).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, v * weeks]));
  const spoiled = [];
  let spoiledValue = 0;
  for (const [id, n] of Object.entries(game.stock || {})) {
    const it = content.items.get(id);
    if (!it || !n) continue;
    if (it.fresh && game.settings?.spoilage !== false) { spoiled.push({ item: id, n }); spoiledValue += n * marketCost(it, wk.season, content); }
  }
  const fixedSum = Object.values(fixed).reduce((s, v) => s + v, 0);
  const playedTakings = Math.round(played.reduce((s, h) => s + h.takings, 0) * 100) / 100;
  const offEach = Math.round(avgTakings * E.offNightFactor);
  return { w, span: wk.span, offNights, offTakings, offCosts, fixed, fixedSum, spoiled, spoiledValue: Math.round(spoiledValue * 100) / 100, playedTakings, offEach,
    net: offTakings - offCosts - fixedSum, played: played.length, avgTakings: Math.round(avgTakings) };
}

const overdraftOf = (content) => content.season.economy.overdraft ?? content.M.money.overdraft;

/** Applies the market day: the account, then the plan { board, otoshi, buy: {dish: portions}, upgrades: [ids], letterRead }. */
export function applyMarketDay(content, game, plan, now = 0) {
  const g = JSON.parse(JSON.stringify(game));
  const acc = marketAccount(content, game);
  const nextW = acc.w + 1;
  const season = seasonOfWeek(content, nextW);
  const floor = overdraftOf(content);
  g.money = Math.round((g.money + acc.net) * 100) / 100;
  // leftovers: fresh food spoils, the rest keeps
  const stock = {};
  for (const [id, n] of Object.entries(g.stock || {})) { const it = content.items.get(id); if (n > 0 && it && (!it.fresh || g.settings?.spoilage === false)) stock[id] = n; }
  for (const id of plan.upgrades || []) {
    const u = content.upgrades.upgrades.find((x) => x.id === id);
    if (!u || hasUpgrade(g, id) || g.money - u.price < floor) continue;
    g.money -= u.price; g.upgrades = [...(g.upgrades || []), id];
  }
  const size = boardSize(g, content);
  const pool = new Set(boardPool(content, g, season).map((it) => it.id));
  g.board = (plan.board || []).filter((id) => pool.has(id)).slice(0, size);
  if (g.board.length < size) g.board = defaultBoard(content, g, season, g.board);
  const cover = plan.cover ?? plan.otoshi;
  g.otoshi = cover && content.menu.covers.some((o) => o.id === cover) ? cover : defaultCover(content, season);
  let spent = 0;
  for (const id of g.board) {
    const want = Math.max(0, Math.round((plan.buy || {})[id] ?? portionSteps(content)[1]));
    const it = content.items.get(id);
    const price = marketCost(it, season, content);
    let n = want;
    while (n > 0 && g.money - spent - n * price < floor) n -= 1;
    spent += n * price;
    stock[id] = (stock[id] || 0) + n;
  }
  for (const id of Object.keys(stock)) if (!g.board.includes(id)) delete stock[id];
  g.money = Math.round((g.money - spent) * 100) / 100;
  g.stock = stock;
  g.sundays = [...(g.sundays || []), { w: acc.w, net: acc.net, spent: Math.round(spent * 100) / 100, spoiled: acc.spoiledValue, upgrades: plan.upgrades || [] }];
  if (plan.letterRead) g.letters = [...new Set([...(g.letters || []), plan.letterRead])];
  g.phase = 'night';
  g.updated = now;
  return { game: g, account: acc, spent };
}

/** A default market-day plan (what the host would do on their own): keep the board's dishes still in season, normal portions, no upgrades. */
export function autoMarketDay(content, game) {
  const w = weekOfNight(content, game.night);
  const season = seasonOfWeek(content, w);
  const board = defaultBoard(content, game, season, game.board || []);
  return { board, otoshi: defaultCover(content, season), buy: Object.fromEntries(board.map((id) => [id, portionSteps(content)[1]])), upgrades: [] };
}

/** The letter of the week just played (season.json weeks[].letter), if there is one. */
export function letterOf(content, w) { const id = content.season.weeks[w - 1]?.letter; return id && content.scenes.has(id) ? id : null; }

/** Regulars whose next beat is ready (for the market day's "who has a story ready"). */
export function storiesReady(content, game) {
  const w = weekOfNight(content, game.night);
  const env = envOf(content, game, { week: w, season: seasonOfWeek(content, w) });
  const out = [];
  for (const [who, a] of Object.entries(content.arcs)) {
    if (w < (a.from || 1) || drifted(game, who)) continue;
    const b = nextBeat(content, game, who, w);
    if (b && !b.authored && w >= b.weeks[0] && (b.needs || []).every((c) => cond(c, env))) out.push({ who, beat: b.id });
  }
  return out;
}

// ---------------------------------------------------------------- the end

/** The year's verdict (module ending.lease): enough savings and a good name; helpers (a condition,
 *  usually a regular's outcome) lower the bar. Returns its pass or fail word ("kept" / "lost"). */
export function leaseOutcome(content, game) {
  const Lr = content.M.ending.lease;
  if (!Lr) return null;
  let money = Lr.money, rep = Lr.reputation;
  const env = envOf(content, game);
  for (const h of Lr.helpers || []) if (cond(h.if, env)) { if (h.money !== undefined) money = h.money; if (h.reputation !== undefined) rep = Lr.reputation + h.reputation; }
  return game.money >= money && reputation(game) >= rep ? (Lr.pass || 'kept') : (Lr.fail || 'lost');
}
export const verdictOf = leaseOutcome;

export function endingSummary(content, game) {
  const arcs = Object.keys(content.arcs).map((who) => ({ who, outcome: outcomeOf(content, game, who), stage: stageOf(content, game, who),
    bottle: (game.shelf || []).find((b) => b.who === who) || null, beats: beatsDone(content, game, who).length }));
  const cf = content.M.ending.choiceFlag;
  return { arcs, lease: game.lease || leaseOutcome(content, game), choice: (cf && game.flags?.[cf]) || null, money: game.money, reputation: reputation(game) };
}
export { shelfSize };
