// The pre-commit check refuses the packed bought art.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './load.mjs';

test('the pre-commit check names dist/, .pak and the GuttyKreum packs', () => {
  const sh = readFileSync(join(ROOT, 'tools/check-staged.sh'), 'utf8');
  assert.match(sh, /dist\/\*\|\*\.pak/);
  assert.match(sh, /GuttyKreum/);
  const ignore = readFileSync(join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^dist\/$/m);
  assert.match(ignore, /^\*\.pak$/m);
});
