// Export to Foundry (vendor/openinn/foundry.js): a floor of the shop as an ofm-scene/1 scene, and
// in its 3d block only the models game/look.inn gives an open licence, as their sources say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { newGame, ROOT } from './load.mjs';
import { exportLook } from '../js/core.js';
import { toFoundryScene } from '../vendor/openinn/foundry.js';
import { sceneCode, readSceneCode } from '../vendor/openinn/ofm-scene.js';

const LOOK = exportLook(readFileSync(join(ROOT, 'game/look.inn'), 'utf8'));
const SPEC = JSON.parse(readFileSync(join(ROOT, 'tools/models.json'), 'utf8')).models;
const VINISH = '3D models by vinish.dev (https://vinish.dev/free-3d-models/), CC BY 4.0';

// What each model's source says its licence is (tools/models.json; `gen`: made by tools/models.py).
function sourceLicence(name) {
  const s = SPEC[name];
  if (!s) return null;
  if (s.gen) return 'CC0';
  if (/^vinish\.dev, CC BY 4\.0$/.test(s.credit)) return 'CC-BY-4.0';
  if (/^Kenney .*, CC0$/.test(s.credit)) return 'CC0';
  return null;
}

async function scene(level = 0) {
  const g = await newGame();
  const cat = { ...g.catalog, look: { ...g.catalog.look, ...LOOK } };
  return { g, d: toFoundryScene(g.view, cat, { level, base: LOOK['model-base'] }) };
}

test('the look\'s licence lines and model-base keep their URLs', () => {
  assert.equal(LOOK['model-base'], 'https://ingmmo.com/nagori/');
  assert.equal(LOOK['licence-izakaya/counter'], `CC-BY-4.0 ${VINISH}`);
  assert.match(LOOK['licence-izakaya/table'], /^CC0 Kenney's Furniture Kit \(https:\/\/kenney\.nl\), CC0$/);
});

test('every licence line agrees with the model\'s source, and every model has one', () => {
  for (const [k, v] of Object.entries(LOOK)) {
    if (!k.startsWith('licence-')) continue;
    const path = k.slice('licence-'.length);
    assert.ok(/^(izakaya|guests)\/[\w-]+$/.test(path), `${k}: one model, not a folder`);
    const name = path.split('/')[1];
    assert.ok(existsSync(join(ROOT, 'models', `${path}.glb`)), `${k}: models/${path}.glb`);
    const [lic, ...credit] = v.split(' ');
    assert.equal(lic, sourceLicence(name), `${k}: as tools/models.json says`);
    if (lic === 'CC-BY-4.0') assert.equal(credit.join(' '), VINISH, `${k}: the vinish.dev credit`);
  }
  for (const f of readdirSync(join(ROOT, 'models/izakaya')).filter((f) => f.endsWith('.glb'))) {
    assert.ok(LOOK[`licence-izakaya/${f.slice(0, -4)}`], `models/izakaya/${f} has a licence line`);
  }
  // the characters (Kenney Mini Characters) are not furniture and are never exported
  assert.ok(!Object.keys(LOOK).some((k) => /character|portrait|icon/i.test(k)));
});

test('a floor of the shop as a scene, its furniture as licensed models from the public site', async () => {
  const { g, d } = await scene(0);
  assert.equal(d.format, 'ofm-scene/1');
  assert.equal(d.source, 'openinn');
  assert.equal(d.floors.length, g.view.cells.filter((c) => (c.z ?? 0) === 0).length);
  assert.equal(d.props.length, g.view.units.filter((u) => (u.z ?? 0) === 0).length);
  assert.ok(d.walls.some((w) => w.kind === 'door'), 'the front door');
  const t = d['3d'];
  assert.ok(t, 'a 3d block');
  assert.equal(t.base, 'https://ingmmo.com/nagori/');
  assert.equal(t.left, undefined, 'every model in the shop has a licence line');
  assert.ok(t.models.length > d.floors.length);
  for (const m of t.models) {
    assert.match(m.src, /^models\/(izakaya|guests)\/[\w-]+\.glb$/);
    assert.ok(existsSync(join(ROOT, m.src)), m.src);
    const c = t.credits[m.credit];
    assert.ok(c && ['CC0', 'CC-BY-4.0'].includes(c.licence) && c.text && !/https:$|\($/.test(c.text), `${m.src}: credited in full`);
    assert.equal(c.licence, sourceLicence(m.src.split('/').pop().slice(0, -4)));
  }
  assert.ok(Object.values(t.credits).some((c) => c.licence === 'CC-BY-4.0' && c.text === VINISH), 'the vinish.dev credit');
  const back = await readSceneCode(await sceneCode(d));
  assert.deepEqual(back['3d'].models.length, t.models.length);
});

