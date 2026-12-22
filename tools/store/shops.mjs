// The shops the store's pictures and video show, built the way a player builds them: the game's own
// commands, on the vendored engine, with the test bot (tests/bot.mjs) playing the nights in between.
// Each afternoon the bot buys what the menu needs, then works down a plan (dig, build, hire) as far
// as the money goes, keeping some back; the nights are played out by the engine. What comes out is
// a save (the commands from the start), which the page replays as if the player had played it.
//
//   node tools/store/shops.mjs [out dir = store/.raw]     (Node 20+; writes <name>.json per shop)
//
// The shops (all on the normal rules, nothing switched off):
//   week   the first week (season mode), an afternoon from day 4 with money for a table for four:
//          the counter, a table room, the lantern under the portico;
//   grown  endless mode, about a month in: tables, a fryer row, a zashiki, the decor;
//   upper  the same shop later still, with the stairs and the floor above (tables, a private room);
//   mid    for the video: endless, a fortnight in, a table room begun and money put by.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { newGame } from '../../tests/load.mjs';
import { afternoon } from '../../tests/bot.mjs';
import { defaultOptions, suggestedShopping, DISH_STATION, DISH_NEEDS, stockOf } from '../../js/core.js';

const P = (s) => s.trim().split('\n').map((l) => l.split('#')[0].trim().split(/\s+/)).filter((w) => w[0]).map((w) => {
  if (w[0] === 'hire') return { do: 'hire', staff: w[1] };
  const c = { do: w[0], x: +w[1], y: +w[2] };
  const z = w.length > 4 ? +w[4] : 0;
  if (z) c.z = z;
  c[w[0] === 'dig' ? 'room' : 'unit'] = w[3];
  return c;
});

// The grid: y = 0 is the portico (outdoors, under the arcade) with the doorway at (4, 0) between
// its two first cells, the counter (2..5, 1), the kitchen behind it (2..6, 2), the toilet (6, 1).
// The plan grows west and back from there, and along the arcade.
const GROUND = P(`
build 3 0 lantern
hire server
dig 1 1 tables
dig 1 2 tables
build 1 1 table2
build 1 2 table4
dig 0 1 tables
build 0 1 plant
dig 3 3 kitchen
build 3 3 fryer
dig 4 3 kitchen
build 4 3 hood
hire cook
dig 6 0 portico
build 6 0 menuboard
dig 2 0 portico
build 2 0 standtable
dig 0 2 tables
build 0 2 screen
dig 1 3 tables
build 1 3 table2
hire dishwasher
dig 5 3 kitchen
build 5 3 odenpot
dig 1 4 zashiki
dig 1 5 zashiki
dig 0 4 zashiki
dig 0 5 zashiki
build 1 4 zataku
build 0 4 getabako
build 1 5 andon
build 0 5 plant
`);

// The floor above: stairs in a new table cell at the back, then the rooms over them.
const UPPER = P(`
dig 0 3 tables
build 0 3 stairs
dig 0 3 upstairs 1
dig 1 3 upstairs 1
dig 1 2 upstairs 1
dig 0 2 upstairs 1
build 1 3 table2 1
build 1 2 table4 1
build 0 2 plant 1
dig 2 3 private 1
dig 2 2 private 1
build 2 2 private_table 1
dig 1 1 upstairs 1
dig 0 1 upstairs 1
build 1 1 table2 1
build 0 1 screen 1
hire server
`);

// The video's shop: endless, the table room started and the money saved for a table, a new
// kitchen row and a fryer (the video places them).
const MID = P(`
build 3 0 lantern
hire server
dig 1 1 tables
dig 1 2 tables
build 1 1 table2
dig 0 1 tables
build 0 1 plant
dig 6 0 portico
build 6 0 menuboard
dig 0 2 tables
build 0 2 screen
`);

/** Plays nights until `until(g)` holds in an afternoon (or `max` nights), working down `steps`. */
function grow(g, steps, until, max = 200) {
  const done = steps.map(() => false);
  let n = 0;
  for (; n < max && !g.view.over; n++) {
    if (until(g, done)) break;
    afternoon(g, steps, done);
    while (!g.view.build && !g.view.over) g.apply({ do: 'tick', n: 30 });
  }
  return { nights: n, left: steps.filter((_, i) => !done[i]) };
}

/** The afternoon's chores before the doors open, as the bot does them: the suggested shopping,
 * spoiled stock thrown out, every dish whose station stands on the menu. */
function prepare(g) {
  for (const c of suggestedShopping(g.view, Math.max(0, g.money - 200))) g.apply(c);
  for (const l of g.view.shop.lots) if (l.spoiled) g.apply({ do: 'discard', lot: l.id });
  const units = new Set(g.view.units.map((u) => u.unit));
  for (const m of g.view.menu) if (!m.on && (!DISH_STATION[m.service] || units.has(DISH_STATION[m.service]))) g.apply({ do: 'menu', service: m.service, on: true });
}

/** Whether the pantry is stocked (as the page's advice reads it: at most three ingredients short). */
function stocked(g) {
  const items = Object.values(DISH_NEEDS).flat().filter((i, k, a) => a.indexOf(i) === k);
  return items.filter((i) => stockOf(g.view, i) < 2).length <= 3;
}

/** Plays on, a night at a time (no new building), until an afternoon where the pantry can be
 * stocked: the wholesaler restocks once a week. */
function untilStocked(g, max = 8) {
  let n = 0;
  for (; n < max; n++) {
    prepare(g);
    if (stocked(g)) break;
    afternoon(g, [], []);
    while (!g.view.build && !g.view.over) g.apply({ do: 'tick', n: 30 });
  }
  return n;
}

/** A shop's save: what the page keeps in localStorage (`nagori:<mode>`). */
function saveOf(g, options) {
  return { v: 1, options, ...g.save() };
}

export async function stageShops() {
  const options = defaultOptions();
  const out = {};

  // The first week: an afternoon from day 4 with the money for a table for four (the still places
  // one), the table room dug and still empty.
  const week = await newGame({ mode: 'season', seed: 'pratello-2026', options });
  const WEEK = GROUND.filter((c) => !(c.do === 'build' && c.unit === 'table4'));
  const w = grow(week, WEEK, (g) => (g.view.day >= 4 && g.money >= 720) || g.view.day >= 7);
  prepare(week);
  out.week = { save: saveOf(week, options), day: week.view.day, money: week.money, nights: w.nights };

  // The video's: endless, the plan above done, then nights until there is money to build.
  const m = await newGame({ mode: 'endless', seed: 'portico-2026', options });
  const c = grow(m, MID, (x, done) => done.every(Boolean) && x.money >= 2900);
  c.nights += untilStocked(m);
  out.mid = { save: saveOf(m, options), day: m.view.day, money: m.money, nights: c.nights, left: c.left.length };

  // Endless: grown on the ground floor, then upstairs.
  const g = await newGame({ mode: 'endless', seed: 'pratello-2026', options });
  const a = grow(g, GROUND, (x, done) => done.every(Boolean));
  a.nights += untilStocked(g);
  out.grown = { save: saveOf(g, options), day: g.view.day, money: g.money, nights: a.nights, left: a.left.length };
  const b = grow(g, UPPER, (x, done) => done.every(Boolean));
  b.nights += untilStocked(g);
  out.upper = { save: saveOf(g, options), day: g.view.day, money: g.money, nights: b.nights, left: b.left.length };
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] || 'store/.raw';
  mkdirSync(dir, { recursive: true });
  const shops = await stageShops();
  for (const [name, s] of Object.entries(shops)) {
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(s.save));
    console.log(name, `day ${s.day}`, `€${Math.round(s.money)}`, `${s.nights} nights`, s.left ? `${s.left} steps not done` : '');
  }
}
