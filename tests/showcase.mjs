// A grown shop for the store screenshots: a table room, a fryer and a hood, decor and staff, then
// the heat layer and the placement preview of a table beside the fryer, and a busy night.
//   node tests/showcase.mjs <url> [out dir]   (in the Playwright image, like play.mjs)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [url = 'http://127.0.0.1:8797/', out = 'shots'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'it-IT' })).newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => { try { localStorage.clear(); localStorage.setItem('nagori:lang', 'it'); } catch { /* */ } });
await page.goto(`${url}?mode=endless&preset=relaxed&seed=pratello-2026`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__nagori, null, { timeout: 120000 });
await page.evaluate(() => document.getElementById('mStart')?.click());
await page.evaluate(() => {
  const n = window.__nagori;
  n.skipGuide();
  const cmds = [
    { do: 'dig', x: 3, y: 0, room: 'portico' }, { do: 'build', x: 3, y: 0, unit: 'lantern' },
    { do: 'dig', x: 1, y: 1, room: 'tables' }, { do: 'dig', x: 1, y: 2, room: 'tables' }, { do: 'dig', x: 0, y: 1, room: 'tables' },
    { do: 'build', x: 1, y: 1, unit: 'table2' }, { do: 'build', x: 0, y: 1, unit: 'plant' },
    { do: 'dig', x: 3, y: 3, room: 'kitchen' }, { do: 'build', x: 3, y: 3, unit: 'fryer' },
    { do: 'dig', x: 2, y: 3, room: 'tables' },
  ];
  // Enough cash for the showcase: the first nights' takings, played quickly.
  for (const c of cmds) n.send(c, true);
});
// A night or two to earn money, then build more.
for (let k = 0; k < 2; k++) {
  await page.evaluate(() => {
    const n = window.__nagori;
    document.getElementById('shopping')?.click();
    n.setTab('supply');
    document.getElementById('shopping')?.click();
    n.send({ do: 'next' });
    for (let i = 0; i < 300 && !n.state().build; i++) n.send({ do: 'tick', n: 1 });
  });
  await page.evaluate(() => document.getElementById('mClose')?.click());
}
await page.evaluate(() => {
  const n = window.__nagori;
  for (const c of [{ do: 'build', x: 1, y: 2, unit: 'table4' }, { do: 'hire', staff: 'server' }, { do: 'dig', x: 4, y: 3, room: 'kitchen' }, { do: 'build', x: 4, y: 3, unit: 'hood' }]) n.send(c, true);
  n.setTab('shop');
  n.setTool({ kind: 'build', unit: 'table2' });
  n.view.focus(n.state().cells);
  n.view.cam.dist *= 0.9;
});
// Hover the cell beside the fryer: the preview and the heat layer.
const at = await page.evaluate(() => {
  const { view } = window.__nagori;
  const v = view.scene.position.clone().set(2 * 4 + 2, 0, 3 * 4 + 2).project(view.camera);
  const r = document.getElementById('scene').getBoundingClientRect();
  return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
});
await page.evaluate(() => document.querySelector('#layers button[data-layer="Heat"]')?.click());
await page.mouse.move(...at);
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/showcase-1-heat-preview.png` });
await page.evaluate(() => { const n = window.__nagori; n.setTool(null); document.querySelector('#layers button[data-layer=""]')?.click(); n.send({ do: 'next' }); for (let i = 0; i < 120; i++) n.send({ do: 'tick', n: 1 }); n.setSpeed(0); });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/showcase-2-night.png` });
console.log(JSON.stringify({ errors }));
await browser.close();
