// OpenIzakaya: a module's data, read and indexed. No DOM, no fetch: the host reads the files (with
// whatever it has: fetch in a browser, fs in Node, Foundry's own loader) and hands them in.
//
//   const raw = await loadModule(readJSON, hooks);   // readJSON(path) → a parsed JSON file
//   const content = makeContent(raw);                  // what every rule reads
//
// A module is module.json (the manifest: the venue, the respect rules, the economy's shape, the
// stages, the ending…) plus the data files it names (menu, cast, notes, nights, glossary, ui,
// season, upgrades, events, scenes/, people/). docs/FORMAT.md is the reference.

/** Everything a module may leave out, and what it then means. A module overrides any of it. */
export const MODULE_DEFAULTS = {
  format: 'openizakaya/1',
  id: 'module',
  version: '1',
  languages: ['en'],
  storage: null, // the prefix of the host's storage keys; defaults to the id
  files: {
    menu: 'data/menu.json', cast: 'data/cast.json', notes: 'data/notes.json', nights: 'data/nights.json',
    glossary: 'data/glossary.json', ui: 'data/ui.json', season: 'data/season.json', upgrades: 'data/upgrades.json',
    events: 'data/events.json', scenes: 'data/scenes/', people: 'data/people/',
  },
  people: { host: 'host', narrator: 'narr', letters: null },
  money: { symbol: '€', decimals: 2, locales: {}, start: 1000, overdraft: -400 },
  venue: {
    seats: 8,
    // "row": seat s sits beside s−1 and s+1 (a counter). Or a list of pairs: [[1, 2], [2, 3], [1, 3], …].
    neighbours: 'row',
    quiet: [], // seats a quiet person likes (a little)
    draughty: [], // seats by the door: on cold nights, without an upgrade with noDraught, they cost a little mood
  },
  listeners: 1, // how many people at the bar listen and keep a notebook (one per player character)
  attention: 3, // what each listener can follow in a night
  timing: {
    patienceMinutes: 15, settle: 2, coolAfter: 8, overheardAfter: 3, overheardFor: 25, listenCost: 6,
    fullLeaveAfter: 12, counterSlots: 2, smokeMinutes: 6, leaving: 1.5,
  },
  service: {
    default: null, // the option poured when nobody chose one
    guess: null, // the option the simulated player picks when the guest has no preference
    fallbackDrink: null, // what a regular drinks when their drink needs an upgrade not bought
    partnerDrink: null, // a partner's drink when their data names none
    walkinDrinks: [], // what a walk-in with no preference may order
    hotFrom: null, // options from this index on are served hot (they can go cold); or mark each option "hot"
  },
  pantry: { fallback: null, firstWeek: [] },
  closing: { item: null },
  respect: {
    careAfter: 2, // after this many alcoholic drinks the host thinks twice (rule careNudge)
    careDrink: null, // what the host offers instead
    smokingOutside: true, // smokers step outside; nobody smokes indoors
    drunkennessRewarded: false, // cannot be true: the engine refuses it (see lint)
    alcoholFreeEqual: true, // alcohol-free drinks score and count like any other
  },
  stages: [{ id: 'stranger' }, { id: 'familiar', visits: 1 }, { id: 'regular', visits: 2 }, { id: 'keepsake', keepsake: true }, { id: 'friend', keepsake: true, afterBeat: 5 }],
  keepsake: { afterBeat: 3, shelf: 4 },
  tutorial: { joinsFrom: 3, returning: [] },
  scheduler: { maxBeats: 3, regularChance: 0.55, start: 8, walkins: { min: 2, max: 10, crowd: 3, repeat: 0.8, base: 2 } },
  // drift: an arc with fewer than min beats played among beats from…to drifts away; settle: when the
  // outcome is fixed ("lastBeatDue": when the last beat comes due; "end": at the year's end)
  outcomes: { drift: { from: 2, to: 5, min: 3 }, resolvedStages: ['keepsake', 'friend'], settle: 'lastBeatDue' },
  market: { steps: [8, 14, 20], peak: 0.7, perStation: 3, board: 8, stalls: [], stallDefault: 'market', firstWeekFloor: 0 },
  calendar: { offNightsThisWeek: 1, offNightsPerWeek: 5 },
  ending: { scenes: [], choiceFlag: null, lease: null },
  web: {},
};

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
/** Deep merge: arrays and scalars replace, objects merge. */
export function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

/** The manifest with every default filled in. */
export function moduleOf(manifest = {}) {
  const M = merge(MODULE_DEFAULTS, manifest);
  if (!M.storage) M.storage = M.id;
  return M;
}

/** Reads a module: readJSON(path) is the host's file reader (paths are relative to the module).
 *  Returns the raw files, ready for makeContent. hooks: the module's optional code (see FORMAT.md). */
export async function loadModule(readJSON, hooks = null, manifestPath = 'module.json') {
  const manifest = await readJSON(manifestPath);
  const M = moduleOf(manifest);
  const F = M.files;
  const opt = (p) => (p ? readJSON(p).catch(() => null) : Promise.resolve(null));
  const [menu, cast, notes, nights, glossary, ui, season, upgrades, events, index, peopleIndex] = await Promise.all([
    readJSON(F.menu), readJSON(F.cast), readJSON(F.notes), readJSON(F.nights), opt(F.glossary), opt(F.ui),
    opt(F.season), opt(F.upgrades), opt(F.events), readJSON(F.scenes + 'index.json'), readJSON(F.people + 'index.json')]);
  const scenes = {}, people = {};
  await Promise.all([
    ...index.scenes.map(async (id) => { scenes[id] = await readJSON(`${F.scenes}${id}.json`); }),
    ...peopleIndex.people.map(async (id) => { people[id] = await readJSON(`${F.people}${id}.json`); }),
  ]);
  return { module: manifest, hooks, menu, cast, notes, nights, glossary: glossary || { terms: {} }, ui: ui || {}, scenes, index, people, peopleIndex,
    season, upgrades, events };
}

// Names that earlier modules (the first, Izakaya di mezzanotte) use and that still read: the cover
// dish was "otoshi", the service options "temps", the closing dish's hour "shimeFrom".
function normalize(menu, nights) {
  menu.cover = menu.cover || menu.otoshi || { price: 0, cost: 0, name: {} };
  menu.covers = menu.covers || menu.otoshis || [];
  menu.options = menu.options || menu.temps || [];
  menu.stations = menu.stations || [];
  for (const it of menu.items) if (it.options === undefined && it.temps !== undefined) it.options = it.temps;
  const clock = nights.clock;
  if (clock.closingFrom === undefined) clock.closingFrom = clock.shimeFrom ?? clock.lastOrders;
}

/** Indexes the raw data files into what the rules use. */
export function makeContent(raw) {
  const M = moduleOf(raw.module || {});
  normalize(raw.menu, raw.nights);
  // The regulars each have their own file (people/<id>.json: the person, notes, joins, arc,
  // postcards, glossary words); everything else is shared. Merge them into one set of tables.
  const people = { ...raw.cast.people };
  const notes = [...raw.notes.notes], joins = [...raw.notes.joins];
  const subjects = { ...raw.notes.subjects };
  const glossary = { ...(raw.glossary?.terms || {}), ...(raw.menu.glossary || {}), ...(raw.events?.glossary || {}) };
  const arcs = {}, postcards = {}, ambient = [], bottles = {};
  for (const f of Object.values(raw.people || {})) {
    people[f.id] = f.person;
    notes.push(...(f.notes || [])); joins.push(...(f.joins || []));
    Object.assign(subjects, f.subjects || {});
    Object.assign(glossary, f.glossary || {});
    if (f.arc) arcs[f.id] = { who: f.id, ...f.arc, partnerId: f.partner ? f.partner.id : null };
    postcards[f.id] = f.postcards || {};
    if (f.bottle) bottles[f.id] = f.bottle;
    for (const cv of f.conversations || []) ambient.push({ ...cv, owner: f.id });
    if (f.partner) people[f.partner.id] = f.partner.person;
  }
  for (const p of Object.values(people)) if (p.likes && p.likes.option === undefined && p.likes.temp !== undefined) p.likes.option = p.likes.temp;
  // a glossary word: "word" is how it is written in the text (the first module called it "romaji",
  // with its kana beside it); the gloss in each language; a note
  for (const g of Object.values(glossary)) { if (g.romaji === undefined && g.word !== undefined) g.romaji = g.word; if (g.kana === undefined) g.kana = ''; }
  const c = {
    M, hooks: raw.hooks || null,
    menu: raw.menu, people, topics: raw.cast.topics, clashes: raw.cast.clashes || [],
    items: new Map(raw.menu.items.map((i) => [i.id, i])),
    stations: raw.menu.stations, options: raw.menu.options,
    notes: new Map(notes.map((n) => [n.id, n])), subjects, joins,
    scenes: new Map(Object.values(raw.scenes).map((s) => [s.id, s])),
    nights: raw.nights.nights, clock: raw.nights.clock,
    glossary, arcs, postcards, ambient, bottles,
    season: raw.season || null, upgrades: raw.upgrades || { upgrades: [] }, events: raw.events || null,
    stages: M.stages.map((s) => s.id),
  };
  // izakaya-era name, kept for the hosts and tests that read it
  c.temps = c.options;
  c.beats = new Map();
  for (const a of Object.values(arcs)) for (const b of a.beats) c.beats.set(b.id, { ...b, who: a.who });
  // joins that are a story beat (a question or gesture) wait for that beat's turn
  c.joinBeat = new Map();
  for (const b of c.beats.values()) for (const k of ['question', 'gesture']) if (b.visit && b.visit[k]) c.joinBeat.set(b.visit[k], b);
  c.mainOf = new Map();
  for (const b of c.beats.values()) if (b.main) c.mainOf.set(b.main, b.id);
  c.optIndex = Object.fromEntries(c.options.map((t, i) => [t.id, i]));
  c.tempIndex = c.optIndex;
  c.venue = venueOf(M.venue);
  c.calendar = calendarOf(c);
  return c;
}

/** Seats 1…n and who sits beside whom. */
export function venueOf(V) {
  const n = V.seats;
  const pairs = V.neighbours === 'row' || !V.neighbours ? Array.from({ length: n - 1 }, (_, i) => [i + 1, i + 2]) : V.neighbours.map(([a, b]) => (a < b ? [a, b] : [b, a]));
  const near = Array.from({ length: n + 1 }, () => []);
  for (const [a, b] of pairs) { near[a].push(b); near[b].push(a); }
  for (const l of near) l.sort((x, y) => x - y);
  return { seats: n, pairs, near, center: (n + 1) / 2, quiet: V.quiet || [], draughty: V.draughty || [],
    beside: (a, b) => near[a]?.includes(b) || false };
}

/** The calendar: weeks of nights, from season.json (or, with none, the authored nights only). */
export function calendarOf(c) {
  const S = c.season;
  const days = S?.days || (S?.weeks?.[0]?.nights || []).map((x) => x.day);
  const per = Math.max(1, days.length || 1);
  const weeks = S?.weeks?.length || 1;
  const nights = S?.weeks ? per * weeks : Math.max(...c.nights.map((x) => x.n));
  return { days, perWeek: per, weeks, nights, week: (n) => Math.ceil(n / per), dayIndex: (n) => (n - 1) % per, day: (n) => days[(n - 1) % per] };
}
