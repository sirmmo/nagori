// Achievements: "Send Ottavio home happy" (OTTAVIO) only for an Ottavio who was served and went
// home pleased; not for one the closing hour put out on the door's step with nothing, nor one
// turned away at a full house or shown the door (the engine counts them all as leaving, with the
// mood they came in with). And a toast waits while the page shows something to read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, newGame } from './load.mjs';
import { Achievements } from '../js/achievements.js';
import { suggestedShopping } from '../js/core.js';

const triggers = JSON.parse(readFileSync(join(ROOT, 'game/triggers.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(ROOT, 'game/achievements.json'), 'utf8'));

/** The page's achievements on a stand-in for openachievements that records unlocks. */
function watcher(catalog) {
  const unlocked = [];
  const oa = { unlock: (id) => unlocked.push(id), add() {}, set() {} };
  return { a: new Achievements(oa, manifest, triggers, catalog), unlocked };
}

const leave = (o) => ({ type: 'leave', guest: 7, kind: 'ottavio', mood: 0.7, why: 'time to go', x: 3, y: 1, z: 0, spent: 21, ...o });

test('OTTAVIO: served and pleased, yes; with nothing, turned away or shown the door, no', async () => {
  const g = await newGame({ seed: 'ach' });
  const cases = [
    [leave(), true],
    [leave({ why: 'closing time', mood: 0.62, spent: 13 }), true],
    [leave({ why: 'closing time', mood: 0.51, spent: 0, x: 4, y: 0 }), false],
    [leave({ mood: 0.6, spent: 0, turned: true, why: 'closing time' }), false],
    [leave({ mood: 0.6, why: 'shown the door' }), false],
    [leave({ mood: 0.4 }), false],
    [leave({ kind: 'midori' }), false],
  ];
  for (const [e, want] of cases) {
    const { a, unlocked } = watcher(g.catalog);
    a.observe(g.view, [e], true);
    assert.equal(unlocked.includes('OTTAVIO'), want, JSON.stringify(e));
  }
  // a save replayed on loading is only looked at
  const { a, unlocked } = watcher(g.catalog);
  a.observe(g.view, [leave()], false);
  assert.ok(!unlocked.includes('OTTAVIO'));
});

test('in the shop: an Ottavio who came in as the doors closed, to a full house, unlocks nothing', async () => {
  const g = await newGame({ seed: 'full-house' });
  const { a, unlocked } = watcher(g.catalog);
  for (const c of suggestedShopping(g.view, 1500)) g.apply(c);
  for (let i = 0; i < 9; i++) g.apply({ do: 'expect', guest: 'office', at: 190 });
  g.apply({ do: 'expect', guest: 'ottavio', at: 203 });
  a.observe(g.view, g.apply({ do: 'next' }).events, true);
  const left = [];
  while (!g.view.build) {
    const ev = g.apply({ do: 'tick', n: 1 }).events;
    left.push(...ev.filter((e) => e.type === 'leave' && e.kind === 'ottavio'));
    a.observe(g.view, ev, true);
  }
  // the engine has him leave at closing, on the mood he came in with, having had nothing
  assert.equal(left.length, 1);
  assert.ok(left[0].mood >= 0.5 && left[0].spent === 0, JSON.stringify(left[0]));
  assert.ok(!unlocked.includes('OTTAVIO'), unlocked.join());
});

test('a toast waits while the page shows a report or a scene, then comes', async () => {
  const g = await newGame({ seed: 'ach' });
  const { a, unlocked } = watcher(g.catalog);
  let busy = true;
  a.hold = () => busy;
  a.observe(g.view, [leave()], true);
  assert.deepEqual(unlocked, []);
  a.flush();
  assert.deepEqual(unlocked, [], 'still busy');
  busy = false;
  a.flush();
  assert.deepEqual(unlocked, ['OTTAVIO']);
  a.flush();
  a.observe(g.view, [leave()], true);
  assert.deepEqual(unlocked, ['OTTAVIO'], 'once');
});
