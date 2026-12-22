// Nagori's ruleset on the vendored engine: it loads with every option, starts from the plan, and the
// tycoon lines work as the game uses them (menu, prices, placement and its forecast, the law on
// alcohol, cold storage, crew, saves).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, files } from './load.mjs';
import { OPTIONS, defaultOptions, withPreset, fileNames, transform } from '../js/core.js';

test('the ruleset loads with every option on and off, and with each preset', async () => {
  for (const k of Object.keys(OPTIONS)) {
    const g = await newGame({ options: { ...defaultOptions(), [k]: false } });
    assert.ok(g.view.cells.length >= 12, k);
  }
  for (const p of ['normal', 'relaxed', 'sandbox']) await newGame({ options: withPreset(p) });
});

test('options leave files out or change lines, and nothing else', async () => {
  assert.ok(!fileNames({ placement: false }).some((n) => n.startsWith('opt-placement')));
  assert.ok(fileNames({}).includes('opt-inspection.inn'));
  const supply = (await files({ ...defaultOptions(), spoilage: false })).find(([n]) => n === 'supply.inn')[1];
  assert.ok(!/^\s*keeps\b/m.test(supply) && !/^\s*cold\b/m.test(supply));
  assert.equal(transform('izakaya.inn', '    upkeep 110 4', { rent: false }).trim(), 'upkeep 0 0');
  const g = await newGame({ options: { ...defaultOptions(), rent: false } });
  assert.deepEqual(g.catalog.inn.upkeep, [0, 0]);
});

test('the game starts as Emi took the shop over: eight seats, a kitchen, a toilet, the noren', async () => {
  const g = await newGame();
  const units = g.view.units.map((u) => u.unit);
  assert.equal(units.filter((u) => u === 'counter_seat').length, 4);
  for (const u of ['grill', 'coldboard', 'kandoko', 'sink', 'fridge', 'toilet', 'noren', 'ashtray']) assert.ok(units.includes(u), u);
  assert.equal(g.money, 9300 - 7130);
  assert.equal(g.view.shop.crew.length, 1);
  assert.equal(g.view.shop.crew[0].name, 'Emi');
});

test('a lantern at the door: the forecast shows more passers-by before it is placed, and nothing changes', async () => {
  const g = await newGame();
  g.apply({ do: 'dig', x: 3, y: 0, room: 'portico' });
  const fp = g.fingerprint();
  const before = g.forecast();
  const after = g.forecast({ do: 'build', x: 3, y: 0, unit: 'lantern' });
  assert.equal(g.fingerprint(), fp);
  assert.ok(after.visitors > before.visitors, `${before.visitors} -> ${after.visitors}`);
  assert.ok(after.scores[0].total > before.scores[0].total);
});

test('a table beside the fryer: the forecast says so before it is placed', async () => {
  const g = await newGame();
  g.apply({ do: 'dig', x: 3, y: 3, room: 'kitchen' });
  g.apply({ do: 'build', x: 3, y: 3, unit: 'fryer' });
  g.apply({ do: 'dig', x: 2, y: 3, room: 'tables' });
  const near = g.forecast({ do: 'build', x: 2, y: 3, unit: 'table2' });
  assert.ok(!near.error, near.error);
  const unit = near.units.find((u) => u.x === 2 && u.y === 3);
  assert.ok(unit.combos.includes('byfryer'), JSON.stringify(unit));
  assert.ok(near.comfort < g.forecast().comfort + 1e-9);
});

test('moving furniture changes what holds, and only while the doors are shut', async () => {
  const g = await newGame();
  g.apply({ do: 'dig', x: 1, y: 1, room: 'tables' });
  g.apply({ do: 'build', x: 1, y: 1, unit: 'table2' });
  g.apply({ do: 'dig', x: 0, y: 1, room: 'tables' });
  const cash = g.money;
  assert.ok(!g.apply({ do: 'move', x: 1, y: 1, tx: 0, ty: 1 }).error);
  assert.equal(g.money, cash - 5);
  assert.ok(g.view.units.some((u) => u.x === 0 && u.y === 1 && u.unit === 'table2'));
  g.apply({ do: 'next' });
  assert.ok(g.apply({ do: 'move', x: 0, y: 1, tx: 1, ty: 1 }).error);
});

test('the menu: off is never served; prices are the player\'s', async () => {
  const g = await newGame();
  for (const c of (await import('../js/core.js')).suggestedShopping(g.view, 1500)) g.apply(c);
  g.apply({ do: 'menu', service: 'beer', on: false });
  g.apply({ do: 'menu', service: 'yakitori', price: 7.5 });
  assert.equal(g.view.menu.find((m) => m.service === 'yakitori').price, 7.5);
  g.apply({ do: 'next' });
  const events = [];
  while (!g.view.build) events.push(...g.apply({ do: 'tick', n: 30 }).events);
  assert.ok(!events.some((e) => e.type === 'serve' && e.service === 'beer'));
  assert.ok(events.filter((e) => e.type === 'serve' && e.service === 'yakitori').every((e) => e.price === 7.5));
});

test('every drink earns the same margin: alcohol-free ones as much as the rest', async () => {
  const g = await newGame();
  const ing = Object.fromEntries(g.catalog.craft.ingredients.map((i) => [i.global, i.price]));
  const margins = g.catalog.services.filter((s) => s.need === 'Thirst').map((s) => {
    const cost = s.takes.filter((t) => t.resource !== 'Floor').reduce((a, t) => a + (ing[t.resource] ?? ing.Sake) * t.amount, 0);
    return [s.id, Math.round((s.price - cost) * 100) / 100];
  });
  for (const [id, m] of margins) assert.equal(m, 3.5, id);
});

test('saves replay to the same fingerprint; another seed differs', async () => {
  const { play } = await import('./bot.mjs');
  // One engine holds one game at a time: take each fingerprint before starting the next game.
  const g = await newGame({ seed: 'replay' });
  play(g, 2);
  const s = g.save();
  const fp = g.fingerprint();
  const again = await newGame({ seed: s.seed, commands: s.commands });
  assert.equal(again.fingerprint(), fp);
  const other = await newGame({ seed: 'other' });
  play(other, 2);
  assert.notEqual(other.fingerprint(), fp);
});

test('seats are kept all night, and a full house turns guests away at a small cost', async () => {
  const { play } = await import('./bot.mjs');
  const g = await newGame({ seed: '1' });
  assert.ok(g.catalog.inn.turned_away > 0 && g.catalog.inn.turned_away < 0.15 / 2, 'a small cost, under half a bad review');
  const ev = play(g, 7);
  const turned = ev.filter((e) => e.type === 'leave' && e.turned);
  assert.ok(turned.length > 0, 'nobody was turned away in a week');
  assert.ok(turned.every((e) => e.why === 'no accoglienza to be had' || e.why === 'closing time'), 'turned away only for want of a seat');
  assert.equal(g.view.turned, turned.length);
  // Each guest is served at one seat for the whole visit.
  const seatOf = new Map();
  const units = new Map(g.view.units.map((u) => [`${u.x},${u.y},${u.z}`, u.unit]));
  const holds = new Set(g.catalog.units.filter((u) => u.hold).map((u) => u.id));
  for (const e of ev.filter((x) => x.type === 'serve' && holds.has(units.get(`${x.x},${x.y},${x.z}`)))) {
    const k = `${e.x},${e.y},${e.z}`;
    assert.equal(seatOf.get(e.guest) ?? k, k, `guest ${e.guest} moved`);
    seatOf.set(e.guest, k);
  }
});

test('the portico is outside the walls: joined through the doorway\'s doors, the smokers smoke there', async () => {
  const { play } = await import('./bot.mjs');
  const g = await newGame({ seed: '2' });
  const portico = g.catalog.rooms.find((r) => r.id === 'portico');
  assert.ok(portico.outdoor && portico.covered);
  const doors = g.view.walls.filter((w) => w.door && w.y === 0).map((w) => `${w.x}${w.side}`).sort();
  assert.deepEqual(doors, ['3e', '4e'], 'a sliding door on each side of the doorway');
  const ev = play(g, 7);
  const smokes = ev.filter((e) => e.type === 'serve' && e.service === 'fumare');
  assert.ok(smokes.length > 5, `${smokes.length} cigarettes under the portico`);
  assert.ok(smokes.every((e) => g.view.cells.find((c) => c.x === e.x && c.y === e.y && c.z === e.z)?.room === 'portico'));
});
