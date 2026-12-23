// OpenIzakaya: a player that follows the "Now:" line. The tests use it for simulated nights and
// years, a host uses it to let a quiet night run on its own ("Let it run"), and a game master can
// use it to advance an evening nobody plays.
// pick(sceneId, options) chooses in scenes; listen/join can be turned off; dish(N, c) chooses food.
// opts.ops replaces { act, tick, waitAhead } (a session passes its own, to record the commands).
import * as Rules from './rules.js';
import { careCheck, dishOk, tonightsDishes, guide, closeNight, startNight } from './rules.js';
import { Runner } from './story.js';

export function sceneEnv(N, extra = {}) {
  const B = Rules.book(N.game, extra.by || null);
  return { flags: N.game.flags, notes: B.notes, joins: B.joins, used: B.used, heard: N.game.heard, beats: N.game.beats, night: N.n,
    present: (who) => N.order.some((id) => N.custs[id].who === who && !['gone', 'leaving', 'door'].includes(N.custs[id].state)),
    event: N.night.event || null, weather: N.night.weather, cold: !!N.night.cold, week: N.night.w || 1, season: N.night.season || 'autumn',
    upgrades: N.game.upgrades || [], stageOrder: N.stageOrder, ...extra };
}

export function playScene(N, content, e, pick = () => 0, extraEnv = {}, ops = Rules) {
  const s = content.scenes.get(e.scene);
  N.stageOrder = content.stages;
  const r = new Runner(s, sceneEnv(N, extraEnv));
  const seen = [];
  for (let i = 0; i < 300; i++) {
    const st = r.next();
    if (st.kind === 'end') break;
    if (st.kind === 'line') seen.push(st.line.id);
    if (st.kind === 'choice') r.choose(st.options[Math.min(st.options.length - 1, Math.max(0, pick(s.id, st.options)))]);
  }
  ops.act(N, content, { type: 'sceneDone', scene: s.id, cust: e.cust, effects: r.effects, notes: r.notes, ...(e.by ? { by: e.by } : {}) });
  return { scene: s.id, seen, notes: r.notes };
}

/** The dish a sensible host serves someone who lets her choose: their favourite on tonight, else a liked tag. */
export function goodDish(N, content, c) {
  const p = content.people[c.who] || {};
  const ok = tonightsDishes(N, content).filter((it) => dishOk(N, content, it.id));
  const likes = p.likes || {}, dis = p.dislikes || {};
  const fine = ok.filter((it) => !(dis.items || []).includes(it.id) && !(it.tags || []).some((x) => (dis.tags || []).includes(x)));
  return ((likes.items || []).map((id) => fine.find((it) => it.id === id)).find(Boolean)
    || fine.find((it) => (it.tags || []).some((x) => (likes.tags || []).includes(x))) || fine[0] || ok[0] || { id: content.M.pantry.fallback }).id;
}

/** Plays one night to the end. opts: pick, listen (default true), join (default true), dish(N, c), temp(c), pour, idle, extraEnv. */
export function playNight(content, game, rules, opts = {}) {
  const ops = opts.ops || Rules;
  const { act, tick, waitAhead } = ops;
  const N = opts.N || startNight(content, game, rules, opts.night || null);
  const log = { scenes: [], actions: [], guides: [] };
  let guard = 0;
  const pending = [];
  while (N.phase !== 'closed' && guard++ < 8000) {
    while (N.feed.length) { const e = N.feed.shift(); if (e.type === 'scene') pending.push(e); }
    if (pending.length) {
      const e = pending.shift();
      log.scenes.push(playScene(N, content, e, opts.pick, opts.extraEnv, ops).scene);
      if (e.cust && N.custs[e.cust]?.state === 'order' && N.custs[e.cust].pending) order(N, content, e.cust, opts, log, ops);
      continue;
    }
    const g = guide(N, content);
    log.guides.push(g.key);
    const tg = g.target;
    const c = tg.id ? N.custs[tg.id] : null;
    let r = null;
    switch (g.key) {
      case 'guide.greet': r = act(N, content, { type: 'greet', id: tg.id }); break;
      case 'guide.seat': case 'guide.seatShare': case 'guide.seatFav': case 'guide.seatClash': case 'guide.seatPartner': case 'guide.seatTalk':
        r = act(N, content, { type: 'seat', id: tg.id, seat: opts.seat ? opts.seat(N, c) ?? tg.seat : tg.seat }); break;
      case 'guide.serve': r = act(N, content, { type: 'serve', id: tg.id }); break;
      case 'guide.listen':
        if (opts.listen === false || skipped(content, opts, content.mainOf?.get(tg.conv), N.night.w)) { r = { ok: false }; tick(N, content, 1); break; }
        r = act(N, content, { type: 'listen', conv: tg.conv }); break;
      case 'guide.bill': r = act(N, content, { type: 'settle', id: tg.id }); break;
      case 'guide.order': {
        r = act(N, content, { type: 'takeOrder', id: tg.id });
        if (r.ok && !r.scene) order(N, content, tg.id, opts, log, ops);
        break;
      }
      case 'guide.join':
        if (opts.join === false) { tick(N, content, 1); break; }
        r = act(N, content, { type: 'join', join: content.joins.find((j) => !N.game.joins.includes(j.id) && j.notes.every((x) => N.game.notes.includes(x))).id }); break;
      case 'guide.ask':
        if (opts.join === false || skipped(content, opts, content.joinBeat?.get(g.p.join)?.id, N.night.w)) { tick(N, content, 1); break; }
        r = act(N, content, { type: 'ask', join: g.p.join }); break;
      case 'guide.gesture':
        if (opts.join === false || skipped(content, opts, content.joinBeat?.get(g.p.join)?.id, N.night.w)) { tick(N, content, 1); break; }
        r = act(N, content, { type: 'gesture', id: tg.id, join: g.p.join }); break;
      case 'guide.shime': r = act(N, content, { type: 'offerShime', id: tg.id }); break;
      case 'guide.close': r = act(N, content, { type: 'close' }); break;
      default: {
        const n = waitAhead(N, content);
        if (!n) tick(N, content, 1);
      }
    }
    if (r) log.actions.push(`${g.key}:${r.ok ? 'ok' : r.why}`);
    if (opts.idle) tick(N, content, opts.idle);
  }
  if (N.phase !== 'closed') throw new Error(`night ${N.n} did not end (clock ${N.clock}, guide ${guide(N, content).key})`);
  if (opts.keepOpen) return { N, log };
  N.phase = 'open';
  const res = closeNight(N, content, opts.now || 1);
  return { N, log, ...res };
}

/** opts.skip: story beats this player lets pass (never listens to or asks what they hinge on). */
// "anna-3" lets it pass for good; "piet-3@6" only until week 6.
function skipped(content, opts, beatId, week = 1) {
  if (!beatId || !opts.skip) return false;
  return opts.skip.some((x) => { const [id, w] = x.split('@'); return id === beatId && (!w || week < Number(w)); });
}

function order(N, content, id, opts, log, { act } = Rules) {
  const c = N.custs[id];
  const r = act(N, content, { type: 'takeOrder', id });
  if (r.scene) return; // played next round
  if (!c.pending) return;
  const wants = c.pending.wants;
  const a = { type: 'placeOrder', id };
  if (wants.some((w) => content.items.get(w)?.options)) a.temp = opts.temp ? opts.temp(c) : (c.pending.temp || content.people[c.who].likes?.option || content.M.service.guess);
  if (c.pending.choose) a.dish = opts.dish ? opts.dish(N, c) : goodDish(N, content, c);
  if (careCheck(N, content, c)) a.swapToTea = opts.pour ? null : content.M.respect.careDrink;
  let p = act(N, content, a);
  if (!p.ok && p.why === 'soldOut' && c.pending?.choose) { a.dish = goodDish(N, content, c); p = act(N, content, a); }
  if (!p.ok && c.pending) { act(N, content, { type: 'dropSoldOut', id }); if (c.pending.choose) a.dish = goodDish(N, content, c); p = act(N, content, a); }
  log.actions.push(`place:${c.who}:${p.ok ? 'ok' : p.why}`);
}
