// Plays the first two nights with the stories through the page (after the guided first day, as
// tests/play.mjs): Ottavio's first visit and his story at closing, then Midori and Ottavio
// overheard on night 2, the scene, the notebook. Screenshots; fails on console errors, sideways
// scroll or broken text.
//   node tests/play-stories.mjs <url> [desktop|phone] [it|en] [out dir]
// Run in the Playwright image (three.js needs WebGL: SwiftShader), e.g.
//   docker run --rm --network host -v $PWD:/w -v <node_modules with playwright>:/w/node_modules -w /w \
//     mcr.microsoft.com/playwright:v1.58.0-noble node tests/play-stories.mjs http://127.0.0.1:8797/ desktop it shots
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
// 4. Open, and run the first night until Ottavio is in his seat.
const tickUntil = (cond, max = 230) => N(([c, m]) => {
  const f = new Function('n', `return (${c})(n)`);
  const n = window.__nagori;
  for (let i = 0; i < m; i++) { if (f(n)) return i; if (n.state().build && i > 0) return -1; n.send({ do: 'tick', n: 1 }); }
  return -2;
}, [String(cond), max]);
await page.click('#openDoors');
await N(() => window.__nagori.setSpeed(0));
const regularSeated = (who) => `(n) => { const L = n.stories && n.stories.state && n.stories.state(); return L && L.N && Object.values(L.N.guests).some((x) => x.who === '${who}' && x.seat && x.left === null); }`;
const r1 = await tickUntil(regularSeated('ottavio'));
if (r1 < 0) errors.push(`night 1: Ottavio never sat down (${r1})`);
await N(() => window.__nagori.send({ do: 'tick', n: 3 }));
await page.waitForTimeout(2500);
await shot('n1-ottavio-story');
// Let his story wait: the night runs to its end, and the story is told at closing.
await N(() => { for (let i = 0; i < 260 && !window.__nagori.state().build; i++) window.__nagori.send({ do: 'tick', n: 1 }); });
await page.waitForTimeout(1200);
const closingShown = await N(() => !document.getElementById('story')?.hidden);
if (!closingShown) errors.push('night 1: no story at closing');
await shot('n1-closing-scene');
const readAll = async (label) => {
  for (let i = 0; i < 80; i++) {
    const s = await N(() => { const b = document.getElementById('story'); if (!b || b.hidden) return 'closed'; if (document.getElementById('sDone')) return 'done'; if (document.querySelector('#storyCard [data-choice]')) return 'choice'; return 'line'; });
    if (s === 'closed') return;
    if (s === 'done') { await shot(`${label}-end`); await page.click('#sDone'); return; }
    if (s === 'choice') { if (i > 1 && !(await N(() => window.__shotChoice))) { await N(() => { window.__shotChoice = 1; }); await shot(`${label}-choice`); } await page.click('#storyCard [data-choice="0"]'); }
    else await page.click('#sNext');
  }
};
await readAll('n1-closing');
await page.waitForTimeout(400);
await shot('n1-report');
await page.click('#mClose');
// 5. Night 2: Midori, then Ottavio beside her: the first conversation overheard.
await page.click('#openDoors');
await N(() => window.__nagori.setSpeed(0));
// (the walk-ins' talk may come first: let it pass, wait for the regulars')
const r2 = await tickUntil(`(n) => { const L = n.stories.state(); return L.N && L.overheard().some((o) => o.conv === 'conv-n2-ottavio-midori'); }`);
if (r2 < 0) errors.push(`night 2: nothing overheard (${r2})`);
await page.waitForTimeout(2500);
await shot('n2-overheard');
await page.click('#storyFloat .ovh[data-conv="conv-n2-ottavio-midori"]');
await page.waitForTimeout(300);
await shot('n2-overheard-scene');
await readAll('n2-overheard');
await page.click('#tab-notebook');
await shot('n2-notebook');
const guide = await N(() => document.getElementById('guideText').innerText);
console.log(JSON.stringify({ device, lang, errors, guide, heard: await N(() => window.__nagori.stories.state().game.heard) }));
await browser.close();
if (errors.length) process.exitCode = 1;
