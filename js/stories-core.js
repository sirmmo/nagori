// Nagori's stories, shared by the page (js/stories.js), the Node tests and tools: the story
// settings and their presets, the module (stories/, built by tools/stories.mjs from Izakaya di
// mezzanotte), the OpenIzakaya story layer on top of the OpenInn game (vendor/openizakaya/hosts/),
// one step of the game with the stories on, a scene played to its end, and a listener who does
// everything there is to do (for the tests and the bot).
//
// With the stories off nothing here runs: the OpenInn game gets exactly the commands it gets
// without them (tests/golden.test.mjs checks the bot's games against main's).

import { loadModule, makeContent } from '../vendor/openizakaya/engine/content.js';
import { Runner } from '../vendor/openizakaya/engine/story.js';
import { openinnStories } from '../vendor/openizakaya/hosts/openinn/adapter.js';

/** Every part of the stories can be switched off; the settings are the player's, kept in the save,
 *  and change nothing in the shop's rules (they can change between nights, or during one). */
export const STORY_OPTIONS = {
  stories: { def: true },     // the stories at all ("off": Nagori as it was)
  overheard: { def: true },   // talk between neighbours, as a bubble over them
  autoPause: { def: true },   // the night waits while you read
  attention: { def: true },   // only so many conversations a night (three)
  visits: { def: true },      // a regular with a story tonight brings it (read when it is quiet)
  expect: { def: true },      // the regulars whose story is ready come that night (they told Emi)
  joins: { def: true },       // notes joined become questions and gestures (a dish on the house)
  closing: { def: true },     // at closing, a story still waiting is told before the report
  storyGuide: { def: true },  // the guide line points at the stories
};

export const STORY_PRESETS = {
  full: {},
  light: { attention: false, closing: false },
  off: { stories: false },
};

export function defaultStoryOptions() {
  return Object.fromEntries(Object.entries(STORY_OPTIONS).map(([k, v]) => [k, v.def]));
}
export function storyPreset(name) { return { ...defaultStoryOptions(), ...(STORY_PRESETS[name] || {}) }; }
export function storyPresetOf(o) {
  for (const name of Object.keys(STORY_PRESETS)) {
    const p = storyPreset(name);
    if (name === 'off' ? !o.stories : Object.keys(STORY_OPTIONS).every((k) => !!o[k] === !!p[k])) return name;
  }
  return 'custom';
}

/** The layer's rules for these settings. */
export function storyRules(o) {
  return {
    overheard: !!o.overheard, attentionLimit: !!o.attention, visits: !!o.visits, expect: !!o.expect,
    questions: !!o.joins, gestures: !!o.joins, keepsakes: true, returning: true,
  };
}

/** The module, from a reader of its JSON files (fetch on the page, fs in Node), paths from stories/. */
export async function loadStories(readJSON) {
  return makeContent(await loadModule(readJSON));
}

/** The story layer on an OpenInn game. log: a saved layer log to go on from. */
export function storyHost(content, { seed, look, options = defaultStoryOptions(), log = null, turnOf = null }) {
  return openinnStories(content, { seed, look, rules: storyRules(options), log, turnOf });
}

/**
 * One command to the OpenInn game (js/core.js Game) with the stories on: the command, then what the
 * layer asks for (the expected guests when the doors open, a treat). Returns every event, and the
 * OpenInn commands the layer added.
 */
export function storyApply(game, H, command) {
  const r = game.apply(command, { seating: true });
  if (r.error) return r;
  const events = [...r.events];
  const added = [];
  const queue = H.observe(r.events, game.view, r.seating);
  while (queue.length) {
    const c = queue.shift();
    const q = game.apply(c, { seating: true });
    if (q.error) continue;
    added.push(c);
    events.push(...q.events);
    queue.push(...H.observe(q.events, game.view, q.seating));
  }
  return { events, added, seating: r.seating };
}

/** A scene played to its end on a copy of the layer's state: choose(options, i) picks a choice
 *  (the first by default). Returns what sceneDone wants: { scene, notes, effects }, and the lines. */
export function playScene(content, H, id, choose = () => 0) {
  const scene = content.scenes.get(id);
  const env = H.layer.env();
  const r = new Runner(scene, { ...env, flags: { ...env.flags } });
  const lines = [];
  for (let i = 0; i < 400; i++) {
    const s = r.next();
    if (s.kind === 'end') break;
    if (s.kind === 'line') lines.push(s.line);
    if (s.kind === 'choice') r.choose(s.options[Math.min(s.options.length - 1, Math.max(0, choose(s.options, i)))]);
  }
  return { scene: id, notes: r.notes, effects: r.effects, lines };
}

/**
 * A listener who does everything there is: listens to every conversation while attention lasts,
 * reads every story waiting, joins every note that joins, asks every question and makes every
 * gesture. For the tests and the bot. Returns the OpenInn commands its gestures need.
 */
export function listenAll(content, H, choose = () => 0) {
  const L = H.layer;
  const out = [];
  const done = (r, guest) => {
    const fin = H.act({ type: 'sceneDone', ...(guest !== undefined ? { guest } : {}), ...playScene(content, H, r, choose) });
    out.push(...fin.openinn);
  };
  for (let k = 0; k < 20; k++) {
    let did = false;
    for (const o of L.overheard()) {
      const r = H.act({ type: 'listen', conv: o.conv });
      if (r.ok) { done(r.scene); did = true; }
    }
    for (const s of L.stories()) {
      const r = H.act({ type: 'open', story: s.id });
      if (!r.ok) continue;
      for (const id of r.scenes) done(id, s.guest ?? undefined);
      did = true;
    }
    for (const j of L.joinable()) { if (H.act({ type: 'join', join: j.id }).ok) did = true; }
    for (const q of L.questions()) {
      const r = H.act({ type: 'ask', join: q.join });
      if (r.ok) { done(r.scene, q.guest); did = true; }
    }
    for (const g of L.gestures()) {
      const r = H.act({ type: 'gesture', join: g.join });
      if (r.ok) { out.push(...r.openinn); did = true; }
    }
    if (!did) break;
  }
  return out;
}

/** The gesture scenes the layer asked the host to play (served on the house): play them too. */
export function playFed(content, H, choose = () => 0) {
  const L = H.layer;
  const out = [];
  const feed = L.feed.splice(0);
  for (const e of feed) {
    if (e.type !== 'scene') continue;
    const fin = H.act({ type: 'sceneDone', guest: e.guest, ...playScene(content, H, e.scene, choose) });
    out.push(...fin.openinn);
  }
  return out;
}
