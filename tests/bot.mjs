// A plain owner for the tests: each afternoon buys the suggested shopping, works down
// game/bot.plan (dig, build, hire) keeping money back, rests whoever is worn out, opens the doors.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './load.mjs';
import { suggestedShopping, DISH_STATION } from '../js/core.js';

export function plan() {
  return readFileSync(join(ROOT, 'game/bot.plan'), 'utf8').split('\n').map((l) => l.split('#')[0].trim().split(/\s+/)).filter((w) => w[0])
    .map((w) => (w[0] === 'hire' ? { do: 'hire', staff: w[1] } : { do: w[0], x: +w[1], y: +w[2], [w[0] === 'dig' ? 'room' : 'unit']: w[3] }));
}

const RESERVE = 400;

/** One afternoon; `open` opens the doors (the stories' bot sends it through the story layer). */
export function afternoon(g, steps, done, open = () => g.apply({ do: 'next' })) {
  const events = [];
  for (const c of suggestedShopping(g.view, Math.max(0, g.money - RESERVE / 2))) events.push(...g.apply(c).events);
  for (const l of g.view.shop.lots) if (l.spoiled) g.apply({ do: 'discard', lot: l.id });
  let hired = false;
  steps.forEach((c, i) => {
    if (done[i]) return;
    const cost = c.do === 'dig' ? g.catalog.rooms.find((r) => r.id === c.room).cost : c.do === 'build' ? g.catalog.units.find((u) => u.id === c.unit).cost : 0;
    // A hand is taken on once everything before it in the plan stands.
    if (c.do === 'hire' && (hired || g.money < RESERVE || g.view.day < 2 || done.slice(0, i).some((d) => !d))) return;
    if (g.money - cost < RESERVE) return;
    const r = g.apply(c);
    if (!r.error) { done[i] = true; events.push(...r.events); if (c.do === 'hire') hired = true; }
  });
  // Dishes whose station now stands go on the menu.
  const units = new Set(g.view.units.map((u) => u.unit));
  for (const m of g.view.menu) if (!m.on && (!DISH_STATION[m.service] || units.has(DISH_STATION[m.service]))) g.apply({ do: 'menu', service: m.service, on: true });
  const crew = g.view.shop.crew;
  for (const m of crew) {
    const off = m.tired > 70 && crew.filter((o) => o.id !== m.id && o.on).length >= 2;
    if (off === m.on) g.apply({ do: 'shift', member: m.id, on: !off });
  }
  events.push(...open().events);
  return events;
}

/** Plays up to `nights` nights (or the season). Returns every event. */
export function play(g, nights = 99) {
  const steps = plan();
  const done = steps.map(() => false);
  const events = [];
  let n = 0;
  while (!g.view.over && n < nights) {
    if (g.view.build) { events.push(...afternoon(g, steps, done)); n++; } else events.push(...g.apply({ do: 'tick', n: 30 }).events);
  }
  while (!g.view.build && !g.view.over) events.push(...g.apply({ do: 'tick', n: 30 }).events);
  return events;
}
