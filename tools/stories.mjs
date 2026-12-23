// Builds stories/: Nagori's stories, an OpenIzakaya module made from Izakaya di mezzanotte's
// people, arcs, notes and scenes (the same bar: Emi's Nagori on Via del Pratello), adapted to the
// management game's rhythm. OpenInn runs the shop; the story layer (vendor/openizakaya/hosts/)
// runs these on top of it.
//
//   node tools/stories.mjs [path to izakaya-di-mezzanotte]     (default ../izakaya-di-mezzanotte)
//
// The writing is Marco Montanari's, all rights reserved (as in Izakaya di mezzanotte): every file
// this writes says so. What changes from Izakaya:
//  - the regulars Nagori's ruleset has as guests: Ottavio, Midori, Bruno, Rosaria (Giulia and Taka
//    have no guest kind in Nagori yet, so their arcs, and the talk only they are in, stay out);
//  - the calendar: a Nagori week is one season of seven nights (four in a year: autumn, winter,
//    spring, summer), where Izakaya's year is twelve weeks of four; Izakaya's week w is Nagori's
//    week ceil(w / 3), for every beat's window and every conversation's;
//  - the first nights are not written by hand: Ottavio's and Midori's first visits are beats like
//    the others, and the first nights ask the shop for who should come (nights.json `expect`);
//  - Bruno and Rosaria first come from the fourth night, and Rosaria a little earlier in the night;
//  - on the first two nights only their own talk is overheard (the rest waits for the third), so the
//    first nights stay the shop's to learn;
//  - the visit's scenes are read when the player chooses (or at closing, or in the morning), not
//    as the guest orders: what a scene's choice orders (`wants`, a sake's temperature) does not reach
//    the shop; what it gives on the house (`free`) does, as a treat;
//  - two night events stay, as nights of the calendar: New Year's Eve and the blackout.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2] || process.env.IZAKAYA || join(ROOT, '../izakaya-di-mezzanotte');
const OUT = join(ROOT, 'stories');
const read = (p) => JSON.parse(readFileSync(join(SRC, p), 'utf8'));
if (!existsSync(join(SRC, 'data/people/ottavio.json'))) { console.error(`no Izakaya di mezzanotte at ${SRC}`); process.exit(1); }

const LICENCE = 'Writing © Marco Montanari, all rights reserved. From Izakaya di mezzanotte (data/), adapted for Nagori by tools/stories.mjs. Not under the code\'s GPL; not to be copied out of Nagori and Izakaya di mezzanotte.';
const REGULARS = ['ottavio', 'midori', 'bruno', 'rosaria'];
const OUTSIDERS = ['giulia', 'taka', 'sami'];
const wk = (w) => Math.ceil(w / 3);
const weeks = ([a, b]) => [wk(a), wk(b)];
const stamp = (o, about) => ({ _about: about, _licence: LICENCE, ...Object.fromEntries(Object.entries(o).filter(([k]) => k !== '_about')) });

// ---------------------------------------------------------------- people and arcs

const nights = read('data/nights.json');
const firstVisit = (n, who) => {
  const a = nights.nights.find((x) => x.n === n).arrivals.find((x) => x.who === who);
  return { greet: a.greet, order: a.rounds[0].scene, served: a.rounds[0].served, bill: a.bill };
};
const people = {};
for (const who of REGULARS) {
  const f = read(`data/people/${who}.json`);
  const arc = f.arc;
  arc.from = 1;
  for (const b of arc.beats) {
    b.weeks = weeks(b.weeks);
    if (b.authored) {
      delete b.authored;
      b.visit = firstVisit(who === 'ottavio' ? 1 : 2, who);
    }
  }
  const beat = (id) => arc.beats.find((b) => b.id === id);
  // Ottavio and Midori meet first (the second night's talk), then he tells her about Fukui.
  if (who === 'ottavio') beat('ottavio-2').needs = ['heard:conv-n2-ottavio-midori'];
  if (who === 'midori') beat('midori-2').visit = { greet: 'midori-2-door', order: 'midori-2-order', ...beat('midori-2').visit };
  if (who === 'bruno') beat('bruno-1').needs = ['night:>=4'];
  if (who === 'rosaria') beat('rosaria-1').needs = ['night:>=4'];
  // Rosaria comes in a little earlier than in Izakaya (at 1:20–2:00, not 2:00–2:15): by then
  // Nagori's counter is full, and her talks need a seat beside someone
  if (who === 'rosaria') arc.at = [110, 150];
  // the regulars' talk with others waits for the third night: the first two are the shop's to learn
  for (const cv of f.conversations || []) { cv.weeks = weeks(cv.weeks); cv.needs = [...(cv.needs || []), 'night:>=3']; }
  f.conversations = (f.conversations || []).filter((cv) => !OUTSIDERS.some((o) => cv.id.includes(o)));
  people[who] = stamp(f, `${f.person.name.en}: a regular of Nagori's (Izakaya di mezzanotte's ${who}.json, the week windows on Nagori's calendar).`);
}

// ---------------------------------------------------------------- shared data

const cast = read('data/cast.json');
const notes = read('data/notes.json');
const events = read('data/events.json');
for (const cv of events.conversations || []) { cv.weeks = weeks(cv.weeks); cv.needs = [...(cv.needs || []), 'night:>=3']; }
const keptEvents = ['newyear', 'blackout'];
events.events = Object.fromEntries(Object.entries(events.events).filter(([id]) => keptEvents.includes(id)));
const glossary = read('data/glossary.json');
const menu = read('data/menu.json');
const izSeason = read('data/season.json');
const module0 = read('module.json');

// what the shop calls the dishes a gesture or a keepsake names (others are the same word)
const ROOM_ITEMS = { sake: 'atsukan', tortellini_dashi: 'ochazuke', shochu: 'hiya', pignoletto: 'hiya' };
const keepItems = new Set(['saba', 'tortellini_dashi', 'sake', 'shochu', 'pignoletto', 'ochazuke', 'atsukan', 'nurukan', 'oden']);
const storyMenu = {
  cover: menu.otoshi ? { price: 0, cost: 0, name: menu.otoshi.name } : { price: 0, cost: 0, name: { it: 'otōshi', en: 'otōshi' } },
  stations: [], options: [],
  items: menu.items.filter((it) => keepItems.has(it.id)).map((it) => ({ id: it.id, kind: it.kind, name: it.name, ...(it.sub ? { sub: it.sub } : {}), price: 0, cost: 0, station: 'counter', minutes: 1 })),
  glossary: menu.glossary || {},
};

// The calendar: four weeks of seven nights, a season each, Wednesday first (the shop's own days do
// not matter here: a regular comes on their days of the week, as in Izakaya).
const DAYS = ['wed', 'thu', 'fri', 'sat', 'sun', 'mon', 'tue'];
const SEASONS = ['autumn', 'winter', 'spring', 'summer'];
const LETTERS = ['letter-w1', 'letter-w4', 'letter-w7', 'letter-w10'];
const season = {
  seasons: izSeason.seasons, days: DAYS, coldBelow: 6,
  weeks: SEASONS.map((s, i) => ({ w: i + 1, season: s, label: izSeason.weeks[i * 3].label, span: 1, letter: LETTERS[i],
    nights: DAYS.map((d) => ({ day: d, weather: 'clear', deg: s === 'winter' ? 3 : s === 'autumn' ? 9 : s === 'spring' ? 15 : 24 })) })),
  eventRules: {}, economy: { weekly: {}, offNightFactor: 0, ingredientShare: 0, overdraft: 0, offNightFloor: 0 }, walkins: {},
};

const storyNights = {
  clock: { open: 0, lastOrders: 180, close: 210, closingFrom: 150 },
  nights: [
    { n: 1, expect: [], conversations: ['conv-n1-nightwork'] },
    { n: 2, expect: [{ who: 'midori', at: 12 }, { who: 'ottavio', at: 15, with: 'midori' }], conversations: ['conv-n2-ottavio-midori', 'conv-n2-money'],
      stories: [{ who: 'ottavio', scenes: ['ottavio-2-door', 'ottavio-2-order', 'ottavio-2-food', 'ottavio-2-bill'] }] },
    { n: 3, expect: [], conversations: ['conv-n3-nightwork'], intro: 'night3-intro' },
  ],
};

// ---------------------------------------------------------------- the scenes this needs

const index = read('data/scenes/index.json').scenes;
const want = new Set();
for (const f of Object.values(people)) {
  for (const b of f.arc.beats) {
    if (b.main) want.add(b.main);
    for (const [k, v] of Object.entries(b.visit || {})) if (typeof v === 'string' && !['question', 'gesture'].includes(k)) want.add(v);
  }
  for (const j of f.joins || []) want.add(j.scene);
  for (const cv of f.conversations || []) want.add(cv.id);
}
for (const j of notes.joins) want.add(j.scene);
for (const cv of events.conversations || []) want.add(cv.id);
for (const id of module0.tutorial.returning) want.add(id);
for (const n of storyNights.nights) {
  for (const id of n.conversations) want.add(id);
  if (n.intro) want.add(n.intro);
  for (const x of n.stories || []) for (const id of x.scenes) want.add(id);
}
for (const e of Object.values(events.events)) if (e.intro) want.add(e.intro);
for (const id of LETTERS) want.add(id);
const scenes = {};
for (const id of [...want].sort()) {
  if (!index.includes(id)) throw new Error(`no scene ${id}`);
  const s = read(`data/scenes/${id}.json`);
  if ((s.cast || []).some((c) => OUTSIDERS.includes(c)) || (s.pair || []).some((c) => OUTSIDERS.includes(c))) continue;
  scenes[id] = stamp(s, `A scene of Izakaya di mezzanotte (data/scenes/${id}.json), unchanged.`);
}

// ---------------------------------------------------------------- module.json

const manifest = {
  _about: 'Nagori\'s stories: an OpenIzakaya module (vendor/openizakaya/docs/FORMAT.md) whose room is Nagori\'s OpenInn shop (`room`). Built by tools/stories.mjs from Izakaya di mezzanotte.',
  _licence: LICENCE,
  format: 'openizakaya/1', id: 'nagori-stories', version: 'nagori-1',
  title: { it: 'Le storie di Nagori', en: 'Nagori\'s stories' }, venueName: { it: 'Nagori', en: 'Nagori' },
  languages: ['it', 'en'], storage: 'nagori-stories',
  people: module0.people, money: module0.money, time: { from: '23:30' },
  listeners: 1, attention: 3,
  timing: { ...(module0.timing || {}), overheardAfter: 3, overheardFor: 25 },
  respect: module0.respect, stages: module0.stages, keepsake: module0.keepsake,
  tutorial: { joinsFrom: 2, returning: module0.tutorial.returning },
  scheduler: { ...module0.scheduler, maxBeats: 2 },
  outcomes: module0.outcomes,
  closing: module0.closing,
  room: {
    phase: 'night', week: 7,
    people: Object.fromEntries(REGULARS.map((w) => [w, w])),
    walkins: { nightshift: ['nurse', 'rider', 'taxi', 'warden', 'porter', 'baker'], student: ['student', 'erasmus'], crowd: ['fans'] },
    items: ROOM_ITEMS,
    seasons: { autunno: 'autumn', inverno: 'winter', primavera: 'spring', estate: 'summer' },
    cold: ['autumn', 'winter'],
    events: { newyear: [2, 7], blackout: [3, 3] },
    arrive: [8, 150], meet: 3,
    shelf: 'shelf',
    neighbours: { within: 0.6, same: ['table2', 'table4', 'zataku', 'private_table', 'standtable', 'window_seat'] },
  },
};

// ---------------------------------------------------------------- write

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'data/scenes'), { recursive: true });
mkdirSync(join(OUT, 'data/people'), { recursive: true });
const put = (p, o) => writeFileSync(join(OUT, p), `${JSON.stringify(o, null, 1)}\n`);
put('module.json', manifest);
put('data/cast.json', stamp(cast, 'The host, the voices and the walk-ins (Izakaya di mezzanotte\'s cast.json).'));
put('data/notes.json', stamp(notes, 'The shared notes and joins (Izakaya di mezzanotte\'s notes.json).'));
put('data/events.json', stamp(events, 'The night events kept for Nagori (New Year\'s Eve, the blackout) and the walk-ins\' talk, weeks on Nagori\'s calendar.'));
put('data/glossary.json', stamp(glossary, 'The Japanese words (Izakaya di mezzanotte\'s glossary.json).'));
put('data/menu.json', stamp(storyMenu, 'Only the dishes the stories name (gestures, keepsakes): the shop\'s menu is OpenInn\'s (game/menu.inn).'));
put('data/nights.json', stamp(storyNights, 'The clock of a Nagori night (210 minutes from 23:30), and who the first nights ask the shop to bring.'));
put('data/season.json', stamp(season, 'Nagori\'s year for the stories: four weeks of seven nights, a season each; Fumiko\'s letter at the end of each.'));
put('data/upgrades.json', stamp({ upgrades: [] }, 'None: the shop\'s furniture is OpenInn\'s.'));
const izUi = read('data/ui.json');
const ui = Object.fromEntries(Object.entries(izUi).filter(([k]) => /^(stage|topic|end\.outcome)\./.test(k)));
put('data/ui.json', stamp(ui, 'The stages\' and outcomes\' names (Izakaya di mezzanotte\'s ui.json); the page has its own words (js/stories-i18n.js).'));
put('data/scenes/index.json', stamp({ scenes: Object.keys(scenes) }, 'Every scene file.'));
for (const [id, s] of Object.entries(scenes)) put(`data/scenes/${id}.json`, s);
put('data/people/index.json', stamp({ people: REGULARS }, 'The regulars.'));
for (const [id, f] of Object.entries(people)) put(`data/people/${id}.json`, f);

// ---------------------------------------------------------------- checks

const allNotes = new Set([...notes.notes.map((n) => n.id), ...Object.values(people).flatMap((f) => (f.notes || []).map((n) => n.id))]);
const noteFrom = new Map();
for (const s of Object.values(scenes)) for (const l of s.lines) if (l.note) noteFrom.set(l.note, s.id);
for (const j of [...notes.joins, ...Object.values(people).flatMap((f) => f.joins || [])]) {
  for (const n of j.notes) {
    if (!allNotes.has(n)) throw new Error(`join ${j.id}: no note ${n}`);
    if (!noteFrom.has(n)) console.warn(`join ${j.id}: note ${n} is written by no scene here`);
  }
  if (!scenes[j.scene]) console.warn(`join ${j.id}: no scene ${j.scene}`);
}
for (const f of Object.values(people)) for (const b of f.arc.beats) if (!scenes[b.main]) throw new Error(`beat ${b.id}: no scene ${b.main}`);
console.log(`stories/: ${Object.keys(scenes).length} scenes, ${REGULARS.length} regulars, ${allNotes.size} notes`);
