// With the stories off, Nagori is the game it was: the bot's games give the same shop, fingerprint
// for fingerprint, as on main before the stories (tests/fixtures/golden-main.json, recorded from
// main with its vendored engine). The Rust sim's seasons are compared the same way (README).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, newGame } from './load.mjs';
import { play } from './bot.mjs';
import { withPreset } from '../js/core.js';

const golden = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/golden-main.json'), 'utf8'));
const games = {
  'season-1': [{ seed: '1' }, 99], 'season-2': [{ seed: '2' }, 99], 'season-pratello': [{ seed: 'pratello-4242' }, 99],
  relaxed: [{ seed: 'relaxed', options: withPreset('relaxed') }, 99],
  'endless-14': [{ seed: 'endless', mode: 'endless' }, 14], 'endless-28': [{ seed: 'portico-77', mode: 'endless' }, 28],
};

for (const [name, [opts, nights]] of Object.entries(games)) {
  test(`stories off: ${name} is main's game`, async () => {
    const g = await newGame(opts);
    play(g, nights);
    const s = g.save();
    assert.deepEqual({ fingerprint: g.fingerprint(), commands: s.commands.length, money: Math.round(g.money * 100) / 100, served: g.view.stats.served, day: g.view.day }, golden[name]);
    assert.ok(!s.commands.some((c) => c.do === 'expect' || c.do === 'treat'));
  });
}
