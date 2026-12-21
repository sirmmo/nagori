// Plays the guided first day and night through the page, on desktop or phone, in Italian or
// English, with screenshots; fails on console errors, sideways scroll or broken text.
//   node tests/play.mjs <url> [desktop|phone] [it|en] [out dir]
// Run in the Playwright image (three.js needs WebGL: SwiftShader), e.g.
//   docker run --rm --network host -v $PWD:/w -v <node_modules with playwright>:/w/node_modules -w /w \
//     mcr.microsoft.com/playwright:v1.58.0-noble node tests/play.mjs http://127.0.0.1:8797/ desktop it shots
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [url = 'http://127.0.0.1:8797/', device = 'desktop', lang = 'it', out = 'shots'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const phone = device === 'phone';
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext(phone
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang === 'en' ? 'en-GB' : 'it-IT' }
  : { viewport: { width: 1440, height: 900 }, locale: lang === 'en' ? 'en-GB' : 'it-IT' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
await page.addInitScript((l) => { try { localStorage.clear(); localStorage.setItem('nagori:lang', l); } catch { /* */ } }, lang);
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__nagori, null, { timeout: 120000 });
await page.waitForTimeout(1500);
const tag = `${device}-${lang}`;
let n = 0;
const shot = async (name) => {
  n++;
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${tag}-${String(n).padStart(2, '0')}-${name}.png` });
  const bad = await page.evaluate(() => {
    const text = document.body.innerText;
    const broken = /undefined|NaN|\[object|\[\[/.exec(text);
    const wide = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { broken: broken && broken[0], wide };
  });
  if (bad.broken) errors.push(`${name}: text shows "${bad.broken}"`);
  if (bad.wide) errors.push(`${name}: the page scrolls sideways`);
};
const N = (f, ...a) => page.evaluate(f, ...a);
const onCanvas = async (p, what) => {
  const id = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id || document.elementFromPoint(x, y)?.className, p);
  if (id !== 'scene') errors.push(`${what}: the square to tap is under "${id}", not on the scene`);
};

await shot('welcome');
await page.click('#mStart');
await shot('afternoon');
// 1. Buy: the supplier tab and the suggested shopping.
await page.click('#tab-supply');
await shot('suppliers');
await page.click('#shopping');
await shot('bought');
// 2. Place: dig the portico left of the door, then the lantern, with its preview.
await page.click('#tab-shop');
await page.click('#dig-portico');
const at = await N(() => {
  const { view } = window.__nagori;
  const p = (x, y) => { const v = { x: x * 4 + 2, y: 0, z: y * 4 + 2 }; const w = view.camera; const r = document.getElementById('scene').getBoundingClientRect(); const THREEv = view.scene.position.clone().set(v.x, v.y, v.z).project(w); return [r.left + ((THREEv.x + 1) / 2) * r.width, r.top + ((1 - THREEv.y) / 2) * r.height]; };
  return { portico: p(3, 0) };
});
await onCanvas(at.portico, 'portico');
if (phone) { await page.touchscreen.tap(...at.portico); await page.waitForTimeout(300); await page.touchscreen.tap(...at.portico); } else { await page.mouse.move(...at.portico); await page.mouse.click(...at.portico); }
await page.waitForTimeout(300);
await page.click('#build-lantern');
const at2 = await N(() => {
  const { view } = window.__nagori;
  const v = view.scene.position.clone().set(3 * 4 + 2, 0, 0 * 4 + 2).project(view.camera);
  const r = document.getElementById('scene').getBoundingClientRect();
  return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
});
await onCanvas(at2, 'lantern');
if (phone) await page.touchscreen.tap(...at2); else await page.mouse.move(...at2);
await shot('lantern-preview');
if (phone) await page.touchscreen.tap(...at2); else await page.mouse.click(...at2);
await shot('lantern-placed');
// 3. The menu.
await page.click('#tab-menu');
await shot('menu');
// 4. Staff, for the record.
await page.click('#tab-staff');
await shot('staff');
// 5. Open, and run the night quickly.
await page.click('#openDoors');
await page.waitForTimeout(phone ? 4000 : 6000);
await shot('night');
await N(() => { for (let i = 0; i < 200 && !window.__nagori.state().build; i++) window.__nagori.send({ do: 'tick', n: 1 }); });
await page.waitForTimeout(800);
await shot('report');
await page.click('#mClose');
await shot('day2');
// 6. A move with its preview: the counter seat at (2,1) to the window? Move the lantern instead.
await N(() => window.__nagori.setTool({ kind: 'move', from: [3, 0, 0] }));
await page.waitForTimeout(300);
await shot('move-tool');
console.log(JSON.stringify({ device, lang, errors, guide: await N(() => window.__nagori.guide()) }));
await browser.close();
if (errors.length) process.exitCode = 1;
