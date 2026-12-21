// The store's screenshots: six desktop pictures (1920 × 1080: the page at 1440 × 810, 4/3 pixels
// a point) in Italian, three phone screens (390 × 844 at 2×, touch) in English, each the page itself
// driven through window.__nagori on a shop from tools/store/shops.mjs, and the phone screens side by
// side as a seventh picture.
//   node tools/store/stills.mjs [out dir = store]     (in the Playwright image; see store/README.md)
// LANG=en (or it) and PHONE_LANG=it switch the languages.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, openGame, N, at, cam, night, closeNight, tidy } from './stage.mjs';

const out = process.argv[2] || 'store';
const LANG = process.env.LANG_STORE || process.env.LANG_DESK || 'it';
const PHONE = process.env.PHONE_LANG || 'en';
mkdirSync(out, { recursive: true });
const browser = await launch();
const errors = [];
const snap = async (p, file) => {
  await tidy(p);
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(out, file) });
  console.log('shot', file);
};
const done = async (p) => { errors.push(...p.errors); await p.context().close(); };

/** Hovers a cell with the mouse (desktop) so the page previews the tool there. */
async function hover(p, x, y, z = 0) {
  await p.mouse.move(5, 5);
  await p.mouse.move(...(await at(p, x, y, z)), { steps: 4 });
  await p.waitForTimeout(900);
}

/** Clicks a guest on the ground floor (the one nearest the given cell) so their card opens. */
async function pickGuest(p, near = [3, 1]) {
  const xy = await N(p, async (near) => {
    const { view } = window.__nagori;
    const r = document.getElementById('scene').getBoundingClientRect();
    let best = null;
    for (const g of view.guests.values()) {
      if (!g.obj.visible) continue;
      const pos = g.obj.position;
      const d = Math.hypot(pos.x / 4 - 0.5 - near[0], pos.z / 4 - 0.5 - near[1]);
      if (!best || d < best.d) best = { d, pos };
    }
    if (!best) return null;
    const v = best.pos.clone().setY(best.pos.y + 1.6).project(view.camera);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }, near);
  if (xy) await p.mouse.click(...xy);
  await p.waitForTimeout(500);
}

// ---- 1. Placing a piece: a table for four in the new table room, with "if you put it here" (the
// week's shop, the afternoon of day 4).
{
  const p = await openGame(browser, { shop: 'week', lang: LANG });
  await cam(p, { pan: [170, 40], zoom: 0.9 });
  await N(p, () => { const n = window.__nagori; n.setTab('shop'); n.setTool({ kind: 'build', unit: 'table4' }); n.setLayer(null); });
  await hover(p, 1, 2);
  await snap(p, 'screenshot-1-place.png');
  await done(p);
}

// ---- 2. A night in the grown shop (endless, about a month in): guests at the counter, the log, a
// guest's card with their needs.
{
  const p = await openGame(browser, { shop: 'grown', lang: LANG });
  await night(p, 44);
  await cam(p, { yaw: 0.25, pitch: 0.62, zoom: 0.8, pan: [40, 90] });
  await p.waitForTimeout(1600);
  await pickGuest(p, [4, 1]);
  await snap(p, 'screenshot-2-night.png');
  // ---- 3. The morning report: the accounts and where the placement helped or hurt.
  await closeNight(p);
  await p.waitForTimeout(1200);
  await snap(p, 'screenshot-3-report.png');
  await done(p);
}

// ---- 4. The crew and the kitchen; 5. the heat layer (the grown shop's afternoon).
{
  const p = await openGame(browser, { shop: 'grown', lang: LANG });
  await N(p, () => window.__nagori.setTab('staff'));
  await cam(p, { yaw: 0.5, pitch: 0.9, zoom: 0.8, pan: [-30, 60] });
  await p.waitForTimeout(800);
  await snap(p, 'screenshot-4-crew.png');
  await N(p, () => { const n = window.__nagori; n.setTab('shop'); n.setLayer('Heat'); });
  await cam(p, { yaw: 0.35, pitch: 0.95, zoom: 1 / 0.8, pan: [30, -60] });
  await p.waitForTimeout(800);
  await snap(p, 'screenshot-5-heat.png');
  await done(p);
}

// ---- 6. Endless: the floor above, reached by the stairs (the upper shop's afternoon), with a
// preview upstairs.
{
  const p = await openGame(browser, { shop: 'upper', lang: LANG });
  await N(p, () => { const n = window.__nagori; n.setTab('shop'); n.setLevel(1); n.view.focus(n.state().cells.filter((c) => c.z === 1)); });
  await cam(p, { yaw: 0.45, pitch: 0.9, zoom: 1.25, pan: [130, 10] });
  await N(p, () => window.__nagori.setTool({ kind: 'build', unit: 'andon' }));
  await hover(p, 2, 3, 1);
  await snap(p, 'screenshot-6-upstairs.png');
  await done(p);
}

// ---- Phone (390 × 844 at 2×): the afternoon with a tap's preview, the night, the report.
{
  const p = await openGame(browser, { shop: 'week', lang: PHONE, phone: true });
  await cam(p, { zoom: 0.8, pan: [40, 70] });
  await N(p, () => { const n = window.__nagori; n.setTab('shop'); n.setTool({ kind: 'build', unit: 'table4' }); n.setLayer(null); });
  await p.waitForTimeout(400);
  await p.touchscreen.tap(...(await at(p, 1, 2)));
  await p.waitForTimeout(900);
  await p.evaluate(() => { const e = document.getElementById('toast'); if (e) e.hidden = true; });
  await p.screenshot({ path: join(out, 'phone-a.png') });
  console.log('shot phone-a.png');
  await N(p, () => window.__nagori.setTool(null));
  await night(p, 70);
  await p.waitForTimeout(1600);
  await snap(p, 'phone-b.png');
  await closeNight(p);
  await p.waitForTimeout(1200);
  await snap(p, 'phone-c.png');
  await done(p);
}

// ---- 7. The three phone screens side by side, 1000 px high, on the game's night colour (1920 × 1080).
{
  const { readFileSync } = await import('node:fs');
  const src = (f) => `data:image/png;base64,${readFileSync(join(out, f)).toString('base64')}`;
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.setContent(`<body style="margin:0;width:1920px;height:1080px;background:#15121d;position:relative">${['phone-a.png', 'phone-b.png', 'phone-c.png'].map((f, i) =>
    `<img src="${src(f)}" style="position:absolute;top:40px;left:${118 + i * 611}px;height:1000px;border-radius:28px;box-shadow:0 0 0 2px #45394f,0 20px 50px rgba(0,0,0,.5)">`).join('')}</body>`);
  await page.screenshot({ path: join(out, 'screenshot-7-phone.png') });
  console.log('shot screenshot-7-phone.png');
  await page.close();
}

await browser.close();
if (errors.length) { console.error('page errors:', errors.slice(0, 8)); process.exitCode = 1; }
