// Words and names: every id the ruleset has is named in Italian and English, every Japanese word
// in the text is in the glossary, and nothing in the repository looks like an ad to a blocker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { newGame, ROOT } from './load.mjs';

const glossary = JSON.parse(readFileSync(join(ROOT, 'data/glossary.json'), 'utf8')).terms;

test('every room, unit, service, guest, ingredient, market, staff, combo and occasion has both names', async () => {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  const { NAMES } = await import('../js/i18n.js');
  const g = await newGame();
  const c = g.catalog;
  const check = (kind, ids) => { for (const id of ids) assert.ok(NAMES[kind]?.[id]?.length === 2, `${kind} ${id}`); };
  check('room', c.rooms.map((r) => r.id));
  check('unit', c.units.map((u) => u.id));
  check('service', c.services.map((s) => s.id));
  check('guest', c.guests.map((x) => x.id));
  check('ingredient', c.craft.ingredients.map((x) => x.id));
  check('market', c.craft.markets.map((x) => x.id));
  check('staff', c.craft.staff.map((x) => x.id));
  check('combo', c.combos.map((x) => x.id));
  check('occasion', c.craft.occasions.filter((o) => o.text).map((x) => x.id));
  check('need', c.needs.map((x) => x.id));
});

test('every [[word]] in the text is in the glossary, with kana and both glosses', () => {
  const texts = ['js/i18n.js', 'js/main.js', 'help-it.html', 'help-en.html'].map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');
  for (const [, id] of texts.matchAll(/\[\[(\w+)\]\]/g)) {
    if (id === 'term') continue; // the comment that explains the marks
    assert.ok(glossary[id], `missing glossary entry ${id}`);
    assert.ok(glossary[id].kana && glossary[id].it && glossary[id].en, id);
  }
});

test('no ad-like names (ad blockers hide them)', () => {
  const bad = /(^|[^a-z])(ad-|ads\b|banner|sponsor)|-ad\b/i;
  const walk = (d) => readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    if (['node_modules', '.git', 'dist', 'shots', 'target', 'vendor', 'models'].includes(f)) return [];
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
  for (const p of walk(ROOT)) {
    assert.ok(!bad.test(p.slice(ROOT.length)), p);
    if (/\.(html|css|js|mjs)$/.test(p)) {
      const t = readFileSync(p, 'utf8');
      for (const m of t.matchAll(/(?:class|id)=["'`]([^"'`]+)["'`]/g)) assert.ok(!bad.test(m[1]), `${p}: ${m[1]}`);
    }
  }
});
