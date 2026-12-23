// Nagori's stories: the module made from Izakaya di mezzanotte (stories/, tools/stories.mjs), and a
// year of Nagori with the stories on, played by the bot and a listener who does everything there is.
// The year replayed from its save (the shop's commands and the layer's) gives the same shop and
// the same stories; played again, the same logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, newGame } from './load.mjs';
import { plan, afternoon } from './bot.mjs';
import { loadStories, storyHost, storyApply, listenAll, playFed, defaultStoryOptions, storyPreset, storyPresetOf, storyRules } from '../js/stories-core.js';
import { replayStory } from '../vendor/openizakaya/hosts/layer.js';

const C = await loadStories(async (p) => JSON.parse(readFileSync(join(ROOT, 'stories', p), 'utf8')));

test('the module: four regulars, every scene and note it names, the writing marked as reserved', () => {
  assert.deepEqual(Object.keys(C.arcs).sort(), ['bruno', 'midori', 'ottavio', 'rosaria']);
  for (const b of C.beats.values()) {
    assert.ok(C.scenes.has(b.main), `${b.id}: ${b.main}`);
    for (const [k, v] of Object.entries(b.visit || {})) if (typeof v === 'string' && !['question', 'gesture'].includes(k)) assert.ok(C.scenes.has(v), `${b.id}: ${v}`);
    assert.ok(b.weeks[0] >= 1 && b.weeks[1] <= 4, `${b.id} weeks ${b.weeks}`);
    assert.ok(!b.authored, b.id);
  }
  const written = new Set([...C.scenes.values()].flatMap((s) => s.lines.map((l) => l.note).filter(Boolean)));
  for (const j of C.joins) for (const n of j.notes) assert.ok(written.has(n), `join ${j.id}: note ${n} is written by no scene`);
  for (const s of C.scenes.values()) {
    for (const who of s.pair || []) assert.ok(C.people[who], `${s.id}: ${who}`);
    for (const l of s.lines) if (l.who) assert.ok(C.people[l.who], `${s.id}: ${l.who}`);
  }
  for (const f of ['module.json', 'data/cast.json', 'data/scenes/ottavio-1-order.json', 'data/people/midori.json']) {
    assert.match(JSON.parse(readFileSync(join(ROOT, 'stories', f), 'utf8'))._licence, /© Marco Montanari, all rights reserved/);
  }
  // the guests the shop has for them
  const guests = readFileSync(join(ROOT, 'game/guests.inn'), 'utf8');
  for (const kind of [...Object.keys(C.M.room.people), ...Object.keys(C.M.room.walkins)]) assert.match(guests, new RegExp(`^guest ${kind}$`, 'm'));
});

test('the settings: presets, and off is off', () => {
  assert.equal(storyPresetOf(defaultStoryOptions()), 'full');
  assert.equal(storyPresetOf(storyPreset('light')), 'light');
  assert.equal(storyPresetOf(storyPreset('off')), 'off');
  assert.equal(storyRules(storyPreset('light')).attentionLimit, false);
});

/** A year (or `nights`) of Nagori, endless, with the stories on. */
async function storyYear(seed, nights = 28) {
  const g = await newGame({ seed, mode: 'endless' });
  const H = storyHost(C, { seed, look: g.catalog.look });
  const steps = plan();
  const done = steps.map(() => false);
  const nightly = [];
  const send = (c) => { const r = storyApply(g, H, c); for (const k of [...listenAll(C, H), ...playFed(C, H)]) storyApply(g, H, k); return r; };
  for (let n = 0; n < nights; n++) {
    // a regular would leave a bottle with their name on it: the owner puts up the kept-bottle shelf
    if (H.layer.last?.noShelf?.length && !g.view.units.some((u) => u.unit === 'shelf') && g.money > 900) {
      g.apply({ do: 'dig', x: 0, y: 3, room: 'tables' });
      g.apply({ do: 'build', x: 0, y: 3, unit: 'shelf' });
    }
    afternoon(g, steps, done, () => send({ do: 'next' }));
    while (!g.view.build) { send({ do: 'tick', n: 3 }); for (const k of playFed(C, H)) send(k); }
    nightly.push(H.layer.last);
    // the morning: stories left unread
    listenAll(C, H);
  }
  return { g, H, nightly };
}

test('a year with the stories: regulars expected, talk overheard, stories read; replayed from the save, the same', async () => {
  const { g, H, nightly } = await storyYear('pratello-4242');
  const L = H.layer;
  // the first nights: Ottavio's first visit, then the first talk overheard (Midori and Ottavio)
  assert.deepEqual(nightly[0].beats, ['ottavio-1'], JSON.stringify(nightly[0]));
  assert.ok(nightly[1].heard.includes('conv-n2-ottavio-midori'), JSON.stringify(nightly[1]));
  const beats = Object.keys(L.game.beats);
  assert.ok(beats.length >= 14, `${beats.length} beats: ${beats}`);
  for (const who of ['ottavio', 'midori', 'bruno', 'rosaria']) assert.ok(beats.some((b) => b.startsWith(who)), `${who}: ${beats}`);
  assert.ok(L.game.notes.length >= 20, `${L.game.notes.length} notes`);
  assert.ok(L.game.heard.length >= 8, `${L.game.heard.length} heard`);
  assert.ok(L.game.used.length >= 3, `used ${L.game.used}`);
  assert.equal(Object.keys(L.game.outcomes).length, 4, JSON.stringify(L.game.outcomes));
  assert.ok((L.game.shelf || []).length >= 1, 'a bottle on the shelf');
  const save = JSON.parse(JSON.stringify({ ...g.save(), stories: L.log }));
  // the layer's log alone gives the same stories
  assert.equal(JSON.stringify(replayStory(C, save.stories).game), JSON.stringify(L.game));
  // the shop's commands give the same shop (the expected guests and the treats are among them)
  assert.ok(save.commands.some((c) => c.do === 'expect') && save.commands.some((c) => c.do === 'treat'));
  const again = await newGame({ seed: save.seed, mode: save.mode, commands: save.commands });
  assert.equal(again.fingerprint(), g.fingerprint());
  // played again from nothing: the same logs, command for command
  const twice = await storyYear('pratello-4242');
  assert.equal(JSON.stringify(twice.H.layer.log), JSON.stringify(L.log));
  assert.equal(JSON.stringify(twice.g.save().commands), JSON.stringify(save.commands));
});

test('the first week (the season): Ottavio, Midori and the first talk, without crowding the first night', async () => {
  const g = await newGame({ seed: '1' });
  const H = storyHost(C, { seed: '1', look: g.catalog.look });
  const steps = plan();
  const done = steps.map(() => false);
  const first = [];
  for (let n = 0; n < 7 && !g.view.over; n++) {
    afternoon(g, steps, done, () => storyApply(g, H, { do: 'next' }));
    const expected = g.save().commands.filter((c) => c.do === 'expect').length;
    first.push(expected);
    while (!g.view.build && !g.view.over) { storyApply(g, H, { do: 'tick', n: 3 }); listenAll(C, H); }
  }
  assert.equal(first[0], 1, 'night 1: only Ottavio is expected');
  assert.ok(H.layer.game.heard.includes('conv-n2-ottavio-midori'));
  assert.ok(Object.keys(H.layer.game.beats).length >= 4, JSON.stringify(H.layer.game.beats));
});

test('a save from before the stories: it replays as it was, and the stories start with its next night', async () => {
  const g = await newGame({ seed: 'old-save' });
  const steps = plan();
  const done = steps.map(() => false);
  for (let n = 0; n < 3; n++) { afternoon(g, steps, done); while (!g.view.build) g.apply({ do: 'tick', n: 30 }); }
  const old = JSON.parse(JSON.stringify({ v: 1, ...g.save() })); // as main saved it: no `stories`
  const again = await newGame({ seed: old.seed, mode: old.mode, commands: old.commands });
  assert.equal(again.fingerprint(), g.fingerprint());
  const H = storyHost(C, { seed: old.seed, look: again.catalog.look });
  afternoon(again, steps, done.map(() => true), () => storyApply(again, H, { do: 'next' }));
  assert.equal(H.layer.N.n, 4);
  while (!again.view.build) { storyApply(again, H, { do: 'tick', n: 3 }); listenAll(C, H); }
  assert.equal(H.layer.last.n, 4);
  assert.equal(JSON.stringify(replayStory(C, H.layer.log).game), JSON.stringify(H.layer.game));
});
