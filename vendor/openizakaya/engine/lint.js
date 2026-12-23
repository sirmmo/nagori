// OpenIzakaya: a module's checks. lintModule(content) lists what is wrong (an empty list: nothing).
// The module tests run it; a writer can too (node tools/lint.mjs <module dir>).
//
// The respect rules are checked here, not only written down: drunkenness is never rewarded (the
// setting cannot be turned on, the care rule always has an alcohol-free drink to offer), alcohol-free
// drinks stand beside the others, and whoever smokes steps outside.

export function lintModule(content) {
  const C = content, M = C.M, out = [];
  const bad = (s) => out.push(s);
  const item = (id, where) => { if (id && !C.items.has(id)) bad(`${where}: no item ${id}`); return C.items.get(id); };
  // the venue
  const V = C.venue;
  if (!(V.seats >= 1)) bad('venue.seats: at least one seat');
  for (const [a, b] of V.pairs) if (a < 1 || b > V.seats || a === b) bad(`venue.neighbours: ${a}–${b} is not a pair of seats`);
  for (const s of [...V.quiet, ...V.draughty]) if (s < 1 || s > V.seats) bad(`venue: seat ${s} does not exist`);
  for (const [id, p] of Object.entries(C.people)) if (p.seat && (p.seat < 1 || p.seat > V.seats)) bad(`${id}: favourite seat ${p.seat} does not exist`);
  // stations, items, options
  const stations = new Set(['counter', ...C.stations.map((s) => s.id)]);
  for (const it of C.menu.items) {
    if (!stations.has(it.station)) bad(`item ${it.id}: no station ${it.station}`);
    if (Array.isArray(it.options)) for (const o of it.options) if (!C.options.some((x) => x.id === o)) bad(`item ${it.id}: no service option ${o}`);
    if (it.options && !C.options.length) bad(`item ${it.id}: service options, but the menu has none`);
  }
  for (const o of C.options) if (!stations.has(o.station)) bad(`service option ${o.id}: no station ${o.station}`);
  if (M.service.default && !C.options.some((o) => o.id === M.service.default)) bad(`service.default: no option ${M.service.default}`);
  if (M.service.guess && !C.options.some((o) => o.id === M.service.guess)) bad(`service.guess: no option ${M.service.guess}`);
  for (const d of [M.service.fallbackDrink, M.service.partnerDrink, ...M.service.walkinDrinks]) item(d, 'service');
  if (M.closing.item) { const it = item(M.closing.item, 'closing.item'); if (it && it.kind !== 'dish') bad('closing.item: a dish'); }
  if (M.pantry.fallback) { const it = item(M.pantry.fallback, 'pantry.fallback'); if (it && !it.pantry) bad('pantry.fallback: mark it "pantry": true (always in the house)'); }
  for (const id of M.pantry.firstWeek) item(id, 'pantry.firstWeek');
  for (const u of C.upgrades.upgrades || []) {
    const e = u.effects || {};
    for (const st of Object.keys(e.slots || {})) if (!stations.has(st)) bad(`upgrade ${u.id}: slots for no station ${st}`);
    for (const st of e.keeps || []) if (!stations.has(st)) bad(`upgrade ${u.id}: keeps no station ${st}`);
  }
  for (const it of C.menu.items) if (it.needs && !(C.upgrades.upgrades || []).some((u) => u.id === it.needs)) bad(`item ${it.id}: needs no upgrade ${it.needs}`);
  // the respect rules
  const R = M.respect;
  if (R.drunkennessRewarded) bad('respect.drunkennessRewarded: getting someone drunk is never rewarded; it cannot be true');
  const drinks = C.menu.items.filter((it) => it.kind === 'drink' && !it.offmenu);
  const soft = drinks.filter((it) => !it.alcohol && !it.needs);
  if (drinks.some((it) => it.alcohol)) {
    if (!soft.length) bad('respect: a menu with alcohol needs alcohol-free drinks beside it');
    const care = item(R.careDrink, 'respect.careDrink');
    if (!R.careDrink) bad('respect.careDrink: the alcohol-free drink the host offers instead');
    else if (care && care.alcohol) bad('respect.careDrink: must be alcohol-free');
    if (!(R.careAfter >= 1)) bad('respect.careAfter: at least 1');
  }
  if (R.alcoholFreeEqual === false) bad('respect.alcoholFreeEqual: alcohol-free drinks count as much as any other; it cannot be false');
  for (const [id, p] of Object.entries(C.people)) {
    if (p.smokes && !R.smokingOutside) bad(`${id} smokes: respect.smokingOutside must be true (nobody smokes indoors)`);
    for (const k of ['items', 'tags']) for (const x of p.likes?.[k] || []) if (k === 'tags' && x === 'alcohol') bad(`${id}: likes "alcohol" — liking a drink is fine, liking being drunk is not a taste`);
  }
  // stages, keepsakes, people
  const ids = C.stages;
  if (new Set(ids).size !== ids.length) bad('stages: ids must be unique');
  for (const s of M.outcomes.resolvedStages) if (!ids.includes(s)) bad(`outcomes.resolvedStages: no stage ${s}`);
  for (const role of ['host', 'narrator']) if (M.people[role] && !C.people[M.people[role]]) bad(`people.${role}: no person ${M.people[role]}`);
  for (const [who, a] of Object.entries(C.arcs)) {
    if (!a.beats.some((b) => b.n === M.keepsake.afterBeat)) bad(`${who}: no beat ${M.keepsake.afterBeat} (keepsake.afterBeat)`);
    for (const b of a.beats) if (b.main && !C.scenes.has(b.main)) bad(`${b.id}: no scene ${b.main}`);
    for (const d of a.days || []) if (C.calendar.days.length && !C.calendar.days.includes(d)) bad(`${who}: day ${d} is not in the calendar`);
  }
  // the calendar
  if (C.season) {
    for (const [i, w] of C.season.weeks.entries()) {
      if (w.nights.length !== C.calendar.perWeek) bad(`season week ${i + 1}: ${w.nights.length} nights, not ${C.calendar.perWeek}`);
      if (w.letter && !C.scenes.has(w.letter)) bad(`season week ${i + 1}: no letter scene ${w.letter}`);
    }
  }
  for (const id of M.tutorial.returning) if (!C.scenes.has(id)) bad(`tutorial.returning: no scene ${id}`);
  for (const id of M.ending.scenes) if (!C.scenes.has(id)) bad(`ending.scenes: no scene ${id}`);
  return out;
}
