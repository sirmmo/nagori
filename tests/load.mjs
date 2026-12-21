// The engine and the ruleset from disk, for the Node tests and tools (no browser).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { engineFrom, rulesetFiles, Game, defaultOptions } from '../js/core.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const START = JSON.parse(readFileSync(join(ROOT, 'game/start.json'), 'utf8'));

let engine = null;
export async function getEngine() {
  engine ||= await engineFrom(readFileSync(join(ROOT, 'vendor/openinn/openinn.wasm')));
  return engine;
}

export async function files(options = defaultOptions()) {
  return rulesetFiles(async (n) => readFileSync(join(ROOT, 'game', n), 'utf8'), options);
}

export async function newGame({ seed = 'test', mode = 'season', options = defaultOptions(), commands = null } = {}) {
  return new Game(await getEngine(), await files(options), START, { seed, mode, commands });
}
