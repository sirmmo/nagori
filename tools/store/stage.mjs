// Shared by the store tools (stills.mjs, art.mjs, video.mjs): opens the game served locally in
// Playwright's Chromium (WebGL through SwiftShader: there is no GPU here) with one of the shops of
// tools/store/shops.mjs loaded as a save, and drives it through the page's hook window.__nagori.
// Nothing here draws the game: every picture is the page itself, after the game's own commands.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
export const { chromium } = require('playwright');

export const RAW = process.env.RAW || 'store/.raw';
export const BASE = process.env.URL || 'http://127.0.0.1:8798/';

export function launch() {
  return chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}

/** A staged shop's save (from shops.mjs). */
export function shop(name) {
  const f = join(RAW, `${name}.json`);
  if (!existsSync(f)) throw new Error(`missing ${f}: run tools/store/shops.mjs first`);
  return JSON.parse(readFileSync(f, 'utf8'));
}

/**
 * Opens the game with a save loaded: `shop` a name from shops.mjs (or null: a new game, as a first
 * visit sees it), `lang` it or en, a desktop viewport (`width` × `height` at `scale`) or `phone`.
 * Achievements are kept out (their toasts would cover the pictures); `art: false` leaves the bought
 * portraits and icons out too (the covers show only the 3D scene). `clock` installs Playwright's
 * fake clock, for the video.
 */
export async function openGame(browser, { shop: name = null, lang = 'it', width = 1440, height = 810, scale = 4 / 3, phone = false, art = true, clock = false, query = '' } = {}) {
  const save = name ? shop(name) : null;
  const mode = save?.mode || 'season';
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang === 'en' ? 'en-GB' : 'it-IT' }
    : { viewport: { width, height }, deviceScaleFactor: scale, locale: lang === 'en' ? 'en-GB' : 'it-IT' });
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/openachievements|ERR_FAILED/.test(m.text())) page.errors.push(m.text()); });
  await page.route('**/vendor/openachievements/**', (r) => r.abort());
  await page.addInitScript(([l, key, s]) => {
    try {
      localStorage.clear();
      localStorage.setItem('nagori:lang', l);
      if (s) localStorage.setItem(key, s);
    } catch { /* */ }
  }, [lang, `nagori:${mode}`, save ? JSON.stringify(save) : null]);
  if (clock) await page.clock.install();
  const q = [mode === 'endless' ? 'mode=endless' : '', art ? '' : 'pak=none', query].filter(Boolean).join('&');
  await page.goto(`${BASE}${q ? `?${q}` : ''}`, { waitUntil: 'load' });
  if (clock) {
    for (let i = 0; i < 1200 && !(await page.evaluate(() => !!window.__nagori)); i++) { await page.clock.runFor(100); await page.waitForTimeout(25); }
  } else {
    await page.waitForFunction(() => window.__nagori, null, { timeout: 180000 });
  }
  await page.evaluate(() => document.fonts.ready);
  return page;
}

export const N = (page, fn, arg) => page.evaluate(fn, arg);

/** Sends commands as the player would (each through the page: the log, the floaters, the view). */
export function send(page, cmds) {
  return page.evaluate((list) => list.map((c) => window.__nagori.send(c, true)), Array.isArray(cmds) ? cmds : [cmds]);
}

/** The screen position of a cell's centre (x, y on level z). */
export function at(page, x, y, z = 0) {
  return page.evaluate(async ([x, y, z]) => {
    const { cellCenter } = await import('./vendor/openinn/view.js');
    const { view } = window.__nagori;
    view.updateCamera();
    const v = cellCenter(x, y, z).project(view.camera);
    const r = document.getElementById('scene').getBoundingClientRect();
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height];
  }, [x, y, z]);
}

/** Sets the camera: any of yaw, pitch, dist, target [x, y, z], multiplying `zoom`, panning `pan` [dx, dy] px. */
export function cam(page, o) {
  return page.evaluate((o) => {
    const { view } = window.__nagori;
    if (o.yaw !== undefined) view.cam.yaw = o.yaw;
    if (o.pitch !== undefined) view.cam.pitch = o.pitch;
    if (o.dist !== undefined) view.cam.dist = o.dist;
    if (o.zoom) view.cam.dist *= o.zoom;
    if (o.target) view.cam.target.set(...o.target);
    if (o.pan) view.pan(...o.pan);
    view.updateCamera();
  }, o);
}

/** Opens the doors and plays the night up to tick `to` (of 210) through the page. */
export async function night(page, to = 120, step = 3) {
  await page.evaluate(() => {
    const n = window.__nagori;
    n.setTool(null);
    if (n.state().build) n.send({ do: 'next' });
    n.setSpeed(0);
  });
  await page.evaluate(([to, step]) => {
    const n = window.__nagori;
    while (!n.state().build && (n.state().phase_tick || 0) < to) n.send({ do: 'tick', n: step });
  }, [to, step]);
}

/** Plays the rest of the night: the morning report opens. */
export function closeNight(page) {
  return page.evaluate(() => {
    const n = window.__nagori;
    for (let i = 0; i < 400 && !n.state().build; i++) n.send({ do: 'tick', n: 3 });
  });
}

/** Hides the transient bits a still should not catch: the toast, the tooltip, the hover tint. */
export function tidy(page) {
  return page.evaluate(() => {
    for (const id of ['toast', 'tip']) { const e = document.getElementById(id); if (e) e.hidden = true; }
    document.getElementById('floaters')?.replaceChildren();
  });
}

/**
 * Frames the shop's ground floor (or a `region` of it; walls included) inside a box of the screen, given as fractions
 * [left, top, right, bottom], from a yaw and pitch: the distance and the pan are found by trying.
 */
export function fit(page, { yaw, pitch, box, level = 0, height = 5, region = null }) {
  return page.evaluate(async ({ yaw, pitch, box, level, height, region }) => {
    const THREE = await import('./vendor/openinn/three.module.min.js');
    const { view, state } = window.__nagori;
    const cells = state().cells.filter((c) => (c.z ?? 0) === level);
    const xs = cells.map((c) => c.x); const ys = cells.map((c) => c.y);
    // The cells to frame: all of the floor, or a region [x0, y0, x1, y1] (cells, inclusive).
    const [cx0, cy0, cx1, cy1] = region || [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const [x0, x1, y0, y1] = [cx0 * 4, (cx1 + 1) * 4, cy0 * 4, (cy1 + 1) * 4];
    const W = innerWidth; const H = innerHeight;
    const bbox = () => {
      view.updateCamera();
      let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const x of [x0, x1]) for (const z of [y0, y1]) for (const y of [0, height]) {
        const v = new THREE.Vector3(x, y + level * 6, z).project(view.camera);
        const sx = ((v.x + 1) / 2) * W; const sy = ((1 - v.y) / 2) * H;
        l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); b = Math.max(b, sy);
      }
      return { l, t, r, b };
    };
    view.cam.yaw = yaw; view.cam.pitch = pitch;
    view.cam.target.set((x0 + x1) / 2, level * 6, (y0 + y1) / 2);
    const want = { l: box[0] * W, t: box[1] * H, r: box[2] * W, b: box[3] * H };
    // view.pan moves the target dist/600 a pixel; on screen a pixel is about 2·dist·tan(fov/2)/H
    // across, and up the screen the ground is foreshortened by the pitch.
    const px = (600 * 2 * Math.tan((view.camera.fov * Math.PI) / 360)) / H;
    for (let i = 0; i < 16; i++) {
      const k = bbox();
      const s = Math.max((k.r - k.l) / (want.r - want.l), (k.b - k.t) / (want.b - want.t));
      view.cam.dist *= Math.pow(s, 0.8);
      const k2 = bbox();
      view.pan(0.8 * px * ((want.l + want.r) / 2 - (k2.l + k2.r) / 2), 0.8 * px / Math.sin(pitch) * ((want.t + want.b) / 2 - (k2.t + k2.b) / 2));
    }
    view.updateCamera();
    return { dist: view.cam.dist, target: view.cam.target.toArray() };
  }, { yaw, pitch, box, level, height, region });
}
