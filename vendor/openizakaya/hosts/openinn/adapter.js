// OpenIzakaya on OpenInn: the story layer (hosts/layer.js) on top of an OpenInn game.
//
// OpenInn (https://github.com/sirmmo/openinn) runs the room: rooms and furniture, guests who come
// in, choose a seat, are served and leave, the crew, the money. This host listens to what it says
// after every command (its events, its snapshot and its `seating`) and turns it into the layer's
// commands: who came in (an OpenInn guest kind is a regular, or one of the walk-ins it may be), who
// holds which seat, who sits beside whom, what was served, who left, when the night opens and ends.
// What the layer wants from the room goes back as OpenInn commands, so the economy stays OpenInn's:
// the regulars whose story is ready tonight are `expect`ed, and a gesture is a `treat` (a dish on
// the house, from the inn's own kitchen and stock). Listening, notes, questions and scenes stay in
// the layer.
//
//   const H = openinnStories(content, { seed, look: catalog.look, rules });
//   // after every OpenInn apply (with `seating: true`, or the `seating` op):
//   for (const cmd of H.observe(answer.events, answer.view, answer.seating)) apply(cmd);   // the expected guests
//   const r = H.act({ type: 'gesture', join: 'mackerel' });  for (const cmd of r.openinn) apply(cmd);
//   save({ openinn: inn.save(), stories: H.layer.log });  …  openinnStories(content, { log })   // replays it
//
// Who sits beside whom comes from the ruleset's look: the seats' anchors (`seats-<unit> x:z:…`, seat
// `slot` of a unit is its anchor `slot`) and a `story-neighbours` line:
//
//   story-neighbours within:0.6 same:table2,table4      seats closer than 0.6 cells, on one level, are
//                                                        neighbours; at these units everyone at one is
//
// The module may give the same as `room.neighbours` ({ within, same }). Nothing here touches a page.

import { createStoryLayer, replayStory, roomOf, kindOf, roomItem } from '../layer.js';

/** The seats of each unit from the look's `seats-<unit>` lines: [{ x, z }] in cells from the centre. */
export function seatAnchors(look = {}) {
  const out = {};
  for (const [key, value] of Object.entries(look)) {
    if (!key.startsWith('seats-')) continue;
    out[key.slice(6)] = String(value).trim().split(/\s+/).map((p) => { const [x, z] = p.split(':'); return { x: +x || 0, z: +z || 0 }; });
  }
  return out;
}

/** Who counts as a neighbour: the look's `story-neighbours` line, else the module's room.neighbours. */
export function neighbourRule(look = {}, room = {}) {
  const rule = { within: 0.6, same: [], ...(room.neighbours || {}) };
  const line = look['story-neighbours'];
  if (line) for (const part of String(line).trim().split(/\s+/)) {
    const [k, v] = part.split(':');
    if (k === 'within') rule.within = Number(v);
    if (k === 'same') rule.same = v ? v.split(',') : [];
  }
  return rule;
}

/** Where a held seat is, in cells (x along the grid's x, y along its y): the unit's cell centre plus
 *  the seat's anchor turned as the unit is. turn: the unit's turn in radians (the view's own, if
 *  the page has it; else from its quarter turns, as OpenInn's view turns a unit with no walls to face). */
export function seatPoint(s, anchors, turn) {
  const list = anchors[s.unit] || [];
  const a = list.length ? list[s.slot % list.length] : { x: 0, z: 0 };
  const th = turn;
  const [c, sn] = [Math.cos(th), Math.sin(th)];
  return { x: s.x + 0.5 + a.x * c + a.z * sn, y: s.y + 0.5 + (-a.x * sn + a.z * c), z: s.z || 0 };
}

/** Pairs of guests sitting beside each other now: [[guest, guest], …] (each pair once, lower id first). */
export function neighbourPairs(seating, units, look, rule, turnOf = null) {
  const anchors = seatAnchors(look);
  const rot = new Map((units || []).map((u) => [`${u.x},${u.y},${u.z}`, u]));
  const turn = (s) => {
    const u = rot.get(`${s.x},${s.y},${s.z}`);
    if (turnOf) { const t = turnOf(s, u); if (t !== null && t !== undefined) return t; }
    return -((u?.rot || 0) * Math.PI) / 2;
  };
  const pts = seating.map((s) => ({ s, p: seatPoint(s, anchors, turn(s)) }));
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const A = pts[i], B = pts[j];
      if (A.p.z !== B.p.z) continue;
      const sameUnit = A.s.x === B.s.x && A.s.y === B.s.y && A.s.z === B.s.z;
      const close = Math.hypot(A.p.x - B.p.x, A.p.y - B.p.y) <= rule.within + 1e-9;
      if ((sameUnit && rule.same.includes(A.s.unit)) || close) out.push(A.s.guest < B.s.guest ? [A.s.guest, B.s.guest] : [B.s.guest, A.s.guest]);
    }
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

/** The module's week of nights for a room's day (room.week nights a week; module calendar days). */
export function calendarFor(content, day) {
  const R0 = roomOf(content);
  const per = R0.week || content.calendar.perWeek || 7;
  const days = content.calendar.days || [];
  const w = Math.ceil(day / per);
  const d = (day - 1) % per;
  return { n: day, week: w, day: days.length ? days[d % days.length] : null, nightOfWeek: d + 1 };
}

/**
 * The host. opts: seed (the OpenInn game's), look (its catalog's look block), rules (the layer's
 * switches), night (the id of the phase that is a night: default "night"), log (a saved layer log
 * to replay), turnOf ((seat, unit) → radians, the page's view's turn of a unit; optional).
 */
export function openinnStories(content, opts = {}) {
  const R0 = roomOf(content);
  const layer = opts.log ? replayStory(content, opts.log) : createStoryLayer(content, { seed: opts.seed ?? 7 });
  const look = opts.look || {};
  const rule = neighbourRule(look, R0);
  const night = opts.night || R0.phase || 'night';
  const H = {
    layer, rules: { ...(opts.rules || {}) }, seats: new Map(), pairs: '', turnOf: opts.turnOf || null,
    /** After every OpenInn apply: returns the OpenInn commands to send now (the night's expected guests). */
    observe(events = [], view = null, seating = null) {
      const out = [];
      const L = H.layer;
      const t = view && view.phase === night ? view.phase_tick : (L.N ? L.N.t : 0);
      const arrive = [], served = [], leave = [];
      let opened = null, closed = false;
      for (const e of events) {
        if (e.type === 'arrive') arrive.push({ guest: e.guest, kind: e.kind, ...(e.expected ? { expected: true } : {}) });
        else if (e.type === 'serve') served.push({ guest: e.guest, item: e.service, ...(e.free ? { free: true } : {}) });
        else if (e.type === 'leave') leave.push(e.guest);
        else if (e.type === 'phase') { if (e.phase === night) opened = e; else if (L.N) closed = true; }
      }
      if (opened) {
        const cal = calendarFor(content, opened.day);
        const season = R0.seasons[view?.shop?.season] || view?.shop?.season || null;
        const event = Object.entries(R0.events || {}).find(([, [w, d]]) => w === cal.week && d === cal.nightOfWeek)?.[0] || null;
        const plan = L.dispatch({ c: 'night', n: cal.n, week: cal.week, day: cal.day, season, event, rules: H.rules });
        H.seats.clear(); H.pairs = '';
        for (const x of plan.expect) {
          const kind = kindOf(content, x.who);
          if (kind) out.push({ do: 'expect', guest: kind, at: x.at, ...(x.with !== undefined ? { with: x.with } : {}) });
        }
      }
      if (!L.N) return out;
      const cmd = { c: 'step', t };
      if (arrive.length) cmd.arrive = arrive;
      if (served.length) cmd.served = served;
      if (leave.length) cmd.leave = leave;
      if (seating) {
        const seat = [];
        const now = new Map(seating.map((s) => [s.guest, s]));
        for (const s of seating) {
          const k = `${s.unit}:${s.x},${s.y},${s.z}:${s.slot}`;
          if (H.seats.get(s.guest) !== k) seat.push({ guest: s.guest, unit: s.unit, x: s.x, y: s.y, z: s.z, slot: s.slot });
        }
        H.seats = new Map([...now].map(([g, s]) => [g, `${s.unit}:${s.x},${s.y},${s.z}:${s.slot}`]));
        if (seat.length) cmd.seat = seat;
        const pairs = neighbourPairs(seating, view?.units, look, rule, H.turnOf);
        const key = JSON.stringify(pairs);
        if (key !== H.pairs) { cmd.beside = pairs; H.pairs = key; }
      }
      const changed = Object.keys(cmd).length > 2;
      if (changed || (!closed && t >= L.wake())) L.dispatch(cmd);
      if (closed) {
        const shelf = R0.shelf ? !!view?.units?.some((u) => u.unit === R0.shelf) : true;
        L.dispatch({ c: 'close', t, shelf });
        H.seats.clear(); H.pairs = '';
      }
      return out;
    },
    /** A player's act; r.openinn lists the OpenInn commands it needs (a gesture's treat). */
    act(a) {
      const r = H.layer.dispatch({ c: 'act', a });
      const openinn = [];
      if (r.treat) openinn.push({ do: 'treat', guest: r.treat.guest, service: r.treat.roomItem || roomItem(content, r.treat.item) });
      for (const k of r.treats || []) openinn.push({ do: 'treat', guest: k.guest, service: k.roomItem });
      return { ...r, openinn };
    },
  };
  return H;
}
