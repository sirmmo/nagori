// The bot plays whole seasons and an endless stretch through the vendored engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame } from './load.mjs';
import { play } from './bot.mjs';
import { withPreset } from '../js/core.js';

for (const seed of ['1', '2']) {
  test(`a whole first week, seed ${seed}: guests served, more happy than not, the ASL called`, async () => {
    const g = await newGame({ seed });
    const ev = play(g);
    assert.ok(g.view.over, 'the season did not end');
    assert.ok(g.view.stats.served > 300, `served ${g.view.stats.served}`);
    assert.ok(g.view.stats.happy > g.view.stats.angry * 3, JSON.stringify(g.view.stats));
    assert.ok(ev.some((e) => e.type === 'inspection'), 'no inspection');
    assert.ok(ev.some((e) => e.type === 'occasion' && e.occasion === 'derby'), 'no match night');
    assert.ok(g.money > 0, `money ${g.money}`);
  });
}

test('endless: the shop keeps growing for fourteen nights', async () => {
  const g = await newGame({ seed: 'endless', mode: 'endless' });
  play(g, 14);
  assert.ok(!g.view.over);
  assert.equal(g.view.grid[2], 2);
  assert.ok(g.view.cells.length > 16, `${g.view.cells.length} cells`);
});

test('the relaxed preset plays a week too', async () => {
  const g = await newGame({ seed: 'relaxed', options: withPreset('relaxed') });
  play(g);
  assert.ok(g.view.over && g.view.stats.served > 300);
});

test('an owner who does nothing: no shopping, no food, unhappy guests', async () => {
  const g = await newGame({ seed: 'idle' });
  let angry = 0;
  for (let n = 0; n < 2; n++) {
    g.apply({ do: 'next' });
    while (!g.view.build) for (const e of g.apply({ do: 'tick', n: 30 }).events) if (e.type === 'leave' && e.mood < 0.5) angry++;
  }
  assert.ok(angry > 5, `only ${angry} unhappy`);
});
