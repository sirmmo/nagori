// The store's covers and banners: the game's own 3D scene (the grown shop of tools/store/shops.mjs,
// the page's interface hidden, the bought 2D art not loaded at all), lit for the night, with our own
// typography over it: a noren drawn here in CSS with 名残 on it, and the title in Shippori Mincho and
// Zen Kaku Gothic New (SIL OFL, the game's own fonts, from Google Fonts).
//   node tools/store/art.mjs [out dir = store]
// writes cover.png (1920 × 1080), itch-cover.png (630 × 500), itch-header.png (1920 × 600: the itch.io
// page "banner" at 2×) and itch-header-960.png (960 × 300). Raw renders go to store/.raw/.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, openGame, N, night, fit, RAW } from './stage.mjs';

const out = process.argv[2] || 'store';
const browser = await launch();

// ---- The raw scenes.
const p = await openGame(browser, { shop: 'grown', art: false, width: 1920, height: 1080, scale: 1 });
// A few guests at the counter, the doors just opened.
await night(p, 16);
await N(p, async () => {
  const THREE = await import('./vendor/openinn/three.module.min.js');
  const { cellCenter } = await import('./vendor/openinn/view.js');
  const n = window.__nagori;
  const v = n.view;
  document.getElementById('hud').hidden = true;
  for (const id of ['menu', 'modal', 'toast', 'tip']) { const e = document.getElementById(id); if (e) e.hidden = true; }
  v.showHints([]);
  v.setHover(null);
  // Night: a dim blue sky light, the moon low, warm lamps over the counter and the kitchen, the
  // red lantern glowing under the portico.
  v.hemi.color.set(0x9fa8e0); v.hemi.groundColor.set(0x1a1424); v.hemi.intensity = 0.7;
  v.sun.color.set(0xaab8ff); v.sun.intensity = 0.5;
  v.scene.background.set(0x110e18);
  v.scene.fog.color.set(0x110e18);
  const lamp = (x, y, colour, power, h = 3.2) => {
    const l = new THREE.PointLight(colour, power * 2.4, 0, 2);
    l.position.copy(cellCenter(x, y)).setY(h);
    v.scene.add(l);
  };
  for (const x of [2, 3, 4, 5]) lamp(x, 1, 0xffb46b, 26);
  for (const x of [3, 5]) lamp(x, 2.6, 0xffd29a, 18);
  lamp(1, 1.5, 0xffc27a, 20);
  lamp(0.8, 4.6, 0xffc27a, 16);
  lamp(3, 0, 0xff4a2a, 22, 2.6);
});

async function render(name, w, h, box, o = {}) {
  await p.setViewportSize({ width: w, height: h });
  await N(p, () => { window.__nagori.view.resize(); });
  await fit(p, { yaw: o.yaw ?? 0.8, pitch: o.pitch ?? 0.55, box, region: o.region, height: o.height ?? 5 });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: join(RAW, `${name}.png`) });
  console.log('raw', name);
}
// The camera looks in from behind the kitchen (the walls on this side are drawn low): the counter,
// the kitchen, the table room and the zashiki, the red lantern by the door at the back. The shop is
// framed in the part of the picture the title leaves free.
// Closer than the whole shop: the table room, the counter and the kitchen, the doorway behind.
const CLOSE = { region: [1, 0, 6, 3], height: 3 };
await render('scene-cover', 1920, 1080, [0.38, 0.3, 1.0, 1.22], CLOSE);
await render('scene-header', 1920, 600, [0.32, -0.02, 1.0, 1.08], { ...CLOSE, pitch: 0.6 });
await render('scene-itch', 1260, 1000, [-0.04, 0.36, 1.04, 1.06], CLOSE);
if (p.errors.length) console.error('page errors:', p.errors.slice(0, 5));
await p.context().close();

// ---- Composed with the title.
const pic = (name) => `data:image/png;base64,${readFileSync(join(RAW, `${name}.png`)).toString('base64')}`;
const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@600;800&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap" rel="stylesheet">';
const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body { overflow: hidden; background: #110e18; color: #f3ead8; font-family: 'Zen Kaku Gothic New', sans-serif; }
.art { position: absolute; inset: 0; overflow: hidden; }
.art > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.veil { position: absolute; inset: 0; }
/* The noren: three panels of indigo cloth on a wooden rod, 名残 across them in white. */
.noren { position: absolute; }
.noren .rod { position: absolute; left: -4%; right: -4%; top: 0; height: 7%; border-radius: 99px; background: linear-gradient(#6b4a2e, #3c2617); box-shadow: 0 4px 10px rgba(0,0,0,.45); }
.noren .cloth { position: absolute; left: 0; right: 0; top: 5%; bottom: 0; display: flex; gap: 2.2%; filter: drop-shadow(0 14px 22px rgba(0,0,0,.5)); }
.noren .cloth i { flex: 1; border-radius: 0 0 3px 3px;
  background: linear-gradient(90deg, rgba(255,255,255,.04), rgba(0,0,0,.12) 50%, rgba(255,255,255,.03)), linear-gradient(#2f3d7a, #24306a 70%, #1e285a); }
.noren .kanji { position: absolute; left: 0; right: 0; top: 18%; text-align: center; font-family: 'Shippori Mincho', serif; font-weight: 800; color: #f6efe2; letter-spacing: .18em; text-indent: .18em; line-height: 1; text-shadow: 0 2px 0 rgba(0,0,0,.15); }
.noren .seal { position: absolute; right: 9%; bottom: 10%; width: 11%; aspect-ratio: 1; border-radius: 4px; background: #c8341f; box-shadow: inset 0 0 0 3px rgba(255,255,255,.18); }
.title h1 { font-family: 'Shippori Mincho', serif; font-weight: 800; line-height: 1; letter-spacing: .01em; color: #f6efe2; text-shadow: 0 3px 18px rgba(0,0,0,.6); white-space: nowrap; }
.title .rule { height: 5px; background: #e2553e; border-radius: 3px; }
.title p { font-weight: 700; color: #f3ead8; line-height: 1.25; text-shadow: 0 2px 12px rgba(0,0,0,.7); white-space: nowrap; }
.title p.en { font-weight: 500; color: #d9ccb4; }
`;
const html = (w, h, body) => `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${CSS} body{width:${w}px;height:${h}px;position:relative}</style></head><body>${body}</body></html>`;
const noren = ({ left, top, w, h, size }) => `<div class="noren" style="left:${left}px;top:${top}px;width:${w}px;height:${h}px"><div class="rod"></div><div class="cloth"><i></i><i></i><i></i></div><div class="kanji" style="font-size:${size}px">名残</div><div class="seal"></div></div>`;
const LEFT = 'linear-gradient(90deg, rgba(17,14,24,.94) 0%, rgba(17,14,24,.86) 28%, rgba(17,14,24,.4) 44%, rgba(17,14,24,0) 58%)';

function banner() {
  return `<div class="art" style="width:1920px;height:600px"><img src="${pic('scene-header')}"><div class="veil" style="background:${LEFT}"></div>
    ${noren({ left: 110, top: 0, w: 300, h: 250, size: 104 })}
    <div class="title" style="position:absolute;left:110px;top:300px"><h1 style="font-size:116px">Nagori</h1><div class="rule" style="width:150px;margin:22px 0 18px"></div>
      <p style="font-size:38px">Un izakaya sotto i portici</p><p class="en" style="font-size:30px;margin-top:6px">An Izakaya Under the Porticoes</p></div></div>`;
}

const PAGES = [
  ['cover.png', 1920, 1080, html(1920, 1080, `<div class="art"><img src="${pic('scene-cover')}"><div class="veil" style="background:${LEFT}, linear-gradient(0deg, rgba(17,14,24,.4), rgba(17,14,24,0) 30%)"></div>
    ${noren({ left: 130, top: 0, w: 480, h: 400, size: 168 })}
    <div class="title" style="position:absolute;left:130px;top:470px"><h1 style="font-size:156px">Nagori</h1><div class="rule" style="width:200px;margin:30px 0 26px"></div>
      <p style="font-size:50px">Un izakaya sotto i portici</p><p class="en" style="font-size:38px;margin-top:10px">An Izakaya Under the Porticoes</p></div></div>`)],
  ['itch-cover.png', 630, 500, html(630, 500, `<div class="art"><img src="${pic('scene-itch')}"><div class="veil" style="background:linear-gradient(180deg, rgba(17,14,24,.86) 0%, rgba(17,14,24,.6) 36%, rgba(17,14,24,0) 58%)"></div>
    ${noren({ left: 40, top: 0, w: 190, h: 158, size: 66 })}
    <div class="title" style="position:absolute;left:256px;top:34px"><h1 style="font-size:70px">Nagori</h1><div class="rule" style="width:80px;height:4px;margin:14px 0 12px"></div>
      <p style="font-size:21px">Un izakaya sotto i portici</p><p class="en" style="font-size:17px;margin-top:3px">An Izakaya Under the Porticoes</p></div></div>`)],
  ['itch-header.png', 1920, 600, html(1920, 600, banner())],
  ['itch-header-960.png', 960, 300, html(960, 300, `<div style="width:1920px;height:600px;transform:scale(.5);transform-origin:0 0;position:relative">${banner()}</div>`)],
];

const page = await browser.newPage();
for (const [file, w, h, doc] of PAGES) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(doc, { waitUntil: 'networkidle' }).catch(() => page.setContent(doc));
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => document.fonts.check('800 40px "Shippori Mincho"') && document.fonts.check('700 20px "Zen Kaku Gothic New"'));
  if (!fonts) console.error(file, ': the fonts did not load (Google Fonts unreachable?)');
  // Nothing may run off the picture.
  const over = await page.evaluate(() => [...document.querySelectorAll('.title h1, .title p, .noren')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.right > innerWidth - 6 || r.bottom > innerHeight - 4;
  }).map((e) => e.textContent.trim().slice(0, 30)));
  if (over.length) console.error(file, 'runs over:', over);
  await page.screenshot({ path: join(out, file) });
  console.log('composed', file);
}
await browser.close();
