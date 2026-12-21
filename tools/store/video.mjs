// The store's preview video (about 38 s, 1280 × 720, VP8 WebM, no sound), played through the page's
// hook window.__nagori on the "mid" shop of tools/store/shops.mjs (endless mode, a fortnight in):
// the title; a closed afternoon of placing, each piece previewed before it is placed (a table for
// four, a new kitchen row, a fryer with the heat it gives off); the doors open and a night runs, a
// guest's card opened; the morning report; the end card. A drawn pointer shows where the clicks go;
// a short caption, in Italian and English, says what is shown. The interface is the game's own.
//
// WebGL without a GPU is slow (SwiftShader), so the video is not recorded in real time: the page runs
// on Playwright's fake clock, advanced 1/25 s a frame, and each frame is a screenshot piped into the
// ffmpeg that comes with Playwright (libvpx). Every frame is whole, however slow the machine.
//
//   node tools/store/video.mjs [out = store/preview.webm]     (in the Playwright image; store/README.md)
// FFMPEG= points at another ffmpeg (it needs libvpx and the mjpeg decoder).
import { readdirSync, existsSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { launch, openGame, N, at, cam, tidy } from './stage.mjs';

const out = process.argv[2] || 'store/preview.webm';
const FPS = 25;
const ffmpeg = process.env.FFMPEG || (() => { const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright'; const d = existsSync(root) && readdirSync(root).find((x) => x.startsWith('ffmpeg-')); return d ? `${root}/${d}/ffmpeg-linux` : 'ffmpeg'; })();

const browser = await launch();
// The page laid out at 1440 × 810, as in the screenshots, drawn at 1280 × 720.
const p = await openGame(browser, { shop: 'mid', lang: 'it', width: 1440, height: 810, scale: 8 / 9, clock: true });
await p.addStyleTag({ content: `
  #vcap { position: fixed; left: 50%; bottom: 74px; transform: translateX(-30%); z-index: 90; padding: 9px 20px 11px; border-radius: 10px;
    background: rgba(17,14,24,.82); border: 1px solid #45394f; color: #f3ead8; font: 700 25px 'Zen Kaku Gothic New', sans-serif; white-space: nowrap; opacity: 0; pointer-events: none; text-align: center; }
  #vcap small { display: block; font: 500 19px 'Zen Kaku Gothic New', sans-serif; color: #d9ccb4; margin-top: 2px; }
  #vtitle { position: fixed; inset: 0; z-index: 91; opacity: 0; pointer-events: none; background: radial-gradient(ellipse at 70% 55%, rgba(17,14,24,.35), rgba(17,14,24,.92) 70%); }
  #vtitle .noren { position: absolute; left: 50%; top: 0; width: 270px; height: 215px; margin-left: -135px; }
  #vtitle .rod { position: absolute; left: -4%; right: -4%; top: 0; height: 7%; border-radius: 99px; background: linear-gradient(#6b4a2e, #3c2617); }
  #vtitle .cloth { position: absolute; left: 0; right: 0; top: 5%; bottom: 0; display: flex; gap: 2.2%; filter: drop-shadow(0 14px 22px rgba(0,0,0,.5)); }
  #vtitle .cloth i { flex: 1; border-radius: 0 0 3px 3px; background: linear-gradient(90deg, rgba(255,255,255,.04), rgba(0,0,0,.12) 50%, rgba(255,255,255,.03)), linear-gradient(#2f3d7a, #24306a 70%, #1e285a); }
  #vtitle .kanji { position: absolute; left: 0; right: 0; top: 18%; text-align: center; font: 800 92px 'Shippori Mincho', serif; color: #f6efe2; letter-spacing: .18em; text-indent: .18em; line-height: 1; }
  #vtitle .seal { position: absolute; right: 9%; bottom: 10%; width: 11%; aspect-ratio: 1; border-radius: 4px; background: #c8341f; }
  #vtitle .t { position: absolute; left: 0; right: 0; top: 250px; text-align: center; }
  #vtitle h1 { font: 800 100px 'Shippori Mincho', serif; color: #f6efe2; line-height: 1; text-shadow: 0 3px 18px rgba(0,0,0,.6); }
  #vtitle .rule { width: 150px; height: 5px; background: #e2553e; border-radius: 3px; margin: 20px auto 16px; }
  #vtitle p { font: 700 34px/1.3 'Zen Kaku Gothic New', sans-serif; color: #f3ead8; }
  #vtitle p.en { font-weight: 500; font-size: 27px; color: #d9ccb4; margin-top: 4px; }
  #vtitle p.url { font-size: 25px; color: #e7b54a; margin-top: 22px; font-weight: 500; }
  #vfade { position: fixed; inset: 0; z-index: 95; background: #110e18; opacity: 0; pointer-events: none; }
  #vptr { position: fixed; z-index: 96; width: 26px; height: 26px; margin: -3px 0 0 -3px; pointer-events: none; opacity: 0; transition: none;
    background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 26'%3E%3Cpath d='M3 2 L3 21 L8 16.5 L11.5 24 L15 22.5 L11.6 15.2 L18.5 15.2 Z' fill='%23fff' stroke='%23110e18' stroke-width='1.6' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat; }
  #vptr.down { transform: scale(.85); }` });
await N(p, () => {
  for (const id of ['vcap', 'vtitle', 'vfade', 'vptr']) { const d = document.createElement('div'); d.id = id; document.body.append(d); }
  const noren = '<div class="noren"><div class="rod"></div><div class="cloth"><i></i><i></i><i></i></div><div class="kanji">名残</div><div class="seal"></div></div>';
  window.__v = {
    tick({ cap, title, fade, ptr }) {
      const c = document.getElementById('vcap');
      if (cap) { c.innerHTML = cap.text; c.style.opacity = cap.a; } else c.style.opacity = 0;
      document.getElementById('vtitle').style.opacity = title ?? 0;
      document.getElementById('vfade').style.opacity = fade ?? 0;
      const q = document.getElementById('vptr');
      if (ptr) { q.style.left = `${ptr.x}px`; q.style.top = `${ptr.y}px`; q.style.opacity = 1; q.classList.toggle('down', !!ptr.down); } else q.style.opacity = 0;
    },
    titleCard(end) {
      document.getElementById('vtitle').innerHTML = `${noren}<div class="t"><h1>Nagori</h1><div class="rule"></div><p>Un izakaya sotto i portici</p><p class="en">An Izakaya Under the Porticoes</p>${end ? '<p class="url">Gioca gratis nel browser · Play free in your browser<br>ingmmo.com/nagori</p>' : ''}</div>`;
    },
  };
});

/** Moves the page's clock on without recording (a command's work, loading). */
async function idle(ms) { for (let t = 0; t < ms; t += 50) { await p.clock.runFor(50); if (t % 500 === 0) await p.waitForTimeout(20); } }

const enc = spawn(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0',
  '-c:v', 'libvpx', '-b:v', '2000k', '-crf', '8', '-qmin', '4', '-qmax', '36', '-deadline', 'good', '-cpu-used', '1', '-g', '125', '-pix_fmt', 'yuv420p', '-an', out], { stdio: ['pipe', 'inherit', 'inherit'] });
let frames = 0;
const ease = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => { const t = ease(x); return t * t * (3 - 2 * t); };

// The pointer: where it is, where it is going, whether it is pressed.
const ptr = { x: 900, y: 450, on: false, down: 0 };
let glide = null;
/** Glides the pointer (and the real mouse, for the hover preview) to (x, y) over n frames. */
function moveTo(x, y, n = 14) { glide = { fx: ptr.x, fy: ptr.y, tx: x, ty: y, k: 0, n }; ptr.on = true; }
async function stepPointer() {
  if (!glide) return;
  glide.k++;
  const t = smooth(glide.k / glide.n);
  ptr.x = glide.fx + (glide.tx - glide.fx) * t;
  ptr.y = glide.fy + (glide.ty - glide.fy) * t;
  await p.mouse.move(ptr.x, ptr.y);
  if (glide.k >= glide.n) glide = null;
}
/** A click where the pointer is: on the scene (the game's own handler) or on an element. */
async function click(sel = null) {
  ptr.down = 4;
  if (sel) await p.click(sel); else await p.mouse.click(ptr.x, ptr.y);
}
async function centreOf(sel) {
  // Scrolled into the panel's view first, as a player would scroll to it.
  return p.evaluate((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, sel);
}

/**
 * A segment of n frames. `cap`: its caption (or [[from frame, html], …]); `title`: the title card's
 * opacity by frame; `each(k)`: Node-side work before frame k. It fades in from dark over its first
 * frames and out over its last unless told not to.
 */
async function segment(n, { cap = null, title = null, each = null, fadeIn = 0, fadeOut = 0 } = {}) {
  for (let k = 0; k < n; k++) {
    if (each) await each(k);
    await stepPointer();
    let text = null;
    if (Array.isArray(cap)) { for (const [from, t] of cap) if (k >= from) text = t; } else text = cap;
    const starts = Array.isArray(cap) ? cap.map((c) => c[0]) : [0];
    const from = Math.max(...starts.filter((s) => s <= k));
    const next = Math.min(n, ...starts.filter((s) => s > k));
    const a = text ? Math.min(ease((k - from - 3) / 8), ease((next - k - 2) / 8)) : 0;
    const fade = Math.max(fadeIn ? 1 - ease(k / fadeIn) : 0, fadeOut ? 1 - ease((n - 1 - k) / fadeOut) : 0);
    if (ptr.down > 0) ptr.down--;
    await p.evaluate((t) => window.__v.tick(t), { cap: text ? { text, a } : null, title: title ? title(k) : 0, fade, ptr: ptr.on ? { x: ptr.x, y: ptr.y, down: ptr.down > 0 } : null });
    await p.clock.runFor(1000 / FPS);
    const jpg = await p.screenshot({ type: 'jpeg', quality: 92 });
    if (!enc.stdin.write(jpg)) await new Promise((r) => enc.stdin.once('drain', r));
    frames++;
  }
  console.log(`${frames} frames`);
}
const C = (it, en) => `${it}<small>${en}</small>`;

// ---- Before recording: the shop framed, every model loaded.
await N(p, () => { const n = window.__nagori; n.setTab('shop'); n.setLayer(null); });
await cam(p, { pan: [150, -110], zoom: 0.92 });  // the new kitchen row (y = 3) must be on screen
await idle(2500);
await p.clock.pauseAt(await p.evaluate(() => Date.now() + 100));

// 1. The title, over the shop (the interface hidden).
await N(p, () => { document.getElementById('hud').style.visibility = 'hidden'; window.__v.titleCard(false); });
const spin = (d) => N(p, (d) => { window.__nagori.view.cam.yaw += d; }, d);
await segment(80, { title: (k) => ease((k - 4) / 14) * (1 - ease((k - 66) / 12)), each: () => spin(0.0018), fadeIn: 10 });
await N(p, () => { document.getElementById('hud').style.visibility = ''; });

// 2. The afternoon: a table for four, previewed, then placed; a new kitchen row; the fryer, with the
// heat it will give off.
const afternoon = [
  [0, C('Il pomeriggio, a porte chiuse: arreda', 'The afternoon, doors shut: furnish the shop')],
  [120, C('Ogni pezzo con l’anteprima: «se lo metti qui»', 'Every piece previewed: “if you put it here”')],
  [230, C('Il calore della friggitrice, a pieno servizio', 'The fryer’s heat, as it will be in full service')],
];
const plan = [];
plan[6] = async () => { moveTo(...(await centreOf('#build-table4')), 16); };
plan[24] = async () => { await click('#build-table4'); await N(p, () => window.__nagori.setLayer(null)); };
plan[30] = async () => { moveTo(...(await at(p, 1, 2)), 22); };
plan[96] = async () => { await click(); };
plan[118] = async () => { moveTo(...(await centreOf('#dig-kitchen')), 16); };
plan[136] = async () => { await click('#dig-kitchen'); };
plan[142] = async () => { moveTo(...(await at(p, 3, 3)), 18); };
plan[168] = async () => { await click(); };
plan[174] = async () => { moveTo(...(await at(p, 4, 3)), 10); };
plan[190] = async () => { await click(); };
plan[198] = async () => { moveTo(...(await centreOf('#build-fryer')), 16); };
plan[216] = async () => { await click('#build-fryer'); };
plan[222] = async () => { moveTo(...(await at(p, 3, 3)), 22); };
plan[290] = async () => { await click(); };
await segment(320, { cap: afternoon, each: async (k) => { if (plan[k]) await plan[k](); } });
await N(p, () => { const n = window.__nagori; n.setTool(null); n.setLayer(null); });
await tidy(p);

// 3. The night: the doors open, the guests come in from under the portico; a guest's card.
const nightCap = [
  [0, C('La notte: dalle 23:30 alle 3:00, gira da sola', 'The night: 23:30 to 3:00, it runs by itself')],
  [150, C('Ogni ospite ha i suoi bisogni, e un umore', 'Every guest has needs, and a mood')],
];
const nplan = [];
nplan[2] = async () => { moveTo(...(await centreOf('#openDoors')), 16); };
nplan[20] = async () => { await click('#openDoors'); };
nplan[30] = async () => { moveTo(...(await centreOf('[data-speed="3"]')), 14); };
nplan[46] = async () => { await click('[data-speed="3"]'); };
nplan[150] = async () => {
  const xy = await N(p, () => {
    const { view } = window.__nagori;
    const r = document.getElementById('scene').getBoundingClientRect();
    let best = null;
    for (const g of view.guests.values()) { if (!g.obj.visible) continue; const d = Math.abs(g.obj.position.x - 14) + Math.abs(g.obj.position.z - 6); if (!best || d < best.d) best = { d, pos: g.obj.position }; }
    if (!best) return null;
    const v = best.pos.clone().setY(best.pos.y + 1.6).project(view.camera);
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  });
  if (xy) moveTo(...xy, 16);
};
nplan[168] = async () => { await click(); };
nplan[176] = async () => { await N(p, () => window.__nagori.setSpeed(1)); };
await segment(270, { cap: nightCap, each: async (k) => { if (nplan[k]) await nplan[k](); } });

// 4. The morning: the report, with where the placement helped or hurt.
await N(p, () => { const n = window.__nagori; n.setSpeed(0); for (let i = 0; i < 400 && !n.state().build; i++) n.send({ do: 'tick', n: 3 }); });
await tidy(p);
ptr.on = false;
await idle(600);
await p.clock.pauseAt(await p.evaluate(() => Date.now() + 100));
await segment(150, { cap: [[0, C('Il mattino: i conti, e dove la disposizione ha aiutato o pesato', 'The morning: the accounts, and where the layout helped or hurt')]], fadeIn: 6 });

// 5. The end card.
await N(p, () => { document.querySelectorAll('#modal').forEach((m) => { m.hidden = true; }); document.getElementById('hud').style.visibility = 'hidden'; window.__v.titleCard(true); });
await segment(100, { title: (k) => ease((k - 2) / 14), each: () => spin(0.0018), fadeOut: 14 });

enc.stdin.end();
await new Promise((r) => enc.on('close', r));
if (p.errors.length) console.error('page errors:', p.errors.slice(0, 5));
await browser.close();
console.log(`${out}: ${frames} frames, ${(frames / FPS).toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
