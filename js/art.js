// The 2D art of the interface: portraits of guests and staff, icons of dishes and ingredients.
// The bought GuttyKreum art comes in a .pak (js/pak.js) from the base URL in
// <meta name="nagori-pak-base"> (or ?pak=…; ?pak=none forces the stand-ins); it is unpacked in
// memory and drawn onto canvases, never given a URL. Without it, everything has a drawn stand-in.

import { unpak } from './pak.js';

const images = new Map(); // name -> ImageBitmap
let packs = [];

export function pakBase() {
  const q = new URLSearchParams(location.search).get('pak');
  if (q) return q;
  return document.querySelector('meta[name="nagori-pak-base"]')?.content || 'dist/';
}

/** Loads the pak if there is one. Never fails: the stand-ins are always there. */
export async function loadArt() {
  const base = pakBase();
  if (base === 'none') return { packs: [] };
  try {
    const idx = await (await fetch(new URL('pak.json', new URL(base, location.href)))).json();
    packs = idx.packs || [];
    if (!idx.art) return { packs };
    const buf = await (await fetch(new URL(idx.art.file, new URL(base, location.href)))).arrayBuffer();
    const entries = await unpak(buf);
    await Promise.all([...entries].map(async ([name, e]) => {
      try { images.set(name, await createImageBitmap(new Blob([e.bytes], { type: e.type }))); } catch { /* skip */ }
    }));
  } catch (e) {
    console.info('no art pak, drawing stand-ins:', e.message);
  }
  return { packs };
}

export function artPacks() { return packs; }
export function hasArt() { return images.size > 0; }

function canvas(size) {
  const c = document.createElement('canvas');
  const k = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = Math.round(size * k);
  c.style.width = c.style.height = `${size}px`;
  c.className = 'art';
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  return [c, g, c.width];
}

function hue(s) {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** A portrait: `guest/<kind>`, `staff/emi`, `staff/<n>`. */
export function portrait(key, size = 48, label = '') {
  const [c, g, w] = canvas(size);
  const img = images.get(`portrait/${key}`);
  g.fillStyle = '#2a2230';
  g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.fill();
  if (img) {
    g.save();
    g.beginPath(); g.arc(w / 2, w / 2, w / 2, 0, Math.PI * 2); g.clip();
    g.drawImage(img, 0, 0, w, w);
    g.restore();
  } else {
    // A stand-in: a head and shoulders in the person's colour, and an initial.
    const h = hue(key);
    g.fillStyle = `hsl(${h} 35% 45%)`;
    g.beginPath(); g.ellipse(w / 2, w * 0.95, w * 0.36, w * 0.3, 0, Math.PI, 0); g.fill();
    g.fillStyle = `hsl(${(h + 30) % 360} 30% 78%)`;
    g.beginPath(); g.arc(w / 2, w * 0.42, w * 0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = `hsl(${h} 30% 22%)`;
    g.beginPath(); g.arc(w / 2, w * 0.36, w * 0.21, Math.PI, 0); g.fill();
    if (label) {
      g.fillStyle = '#fff';
      g.font = `700 ${Math.round(w * 0.22)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(label.slice(0, 1).toUpperCase(), w * 0.82, w * 0.3);
    }
  }
  c.setAttribute('aria-hidden', 'true');
  return c;
}

const GLYPH = {
  beer: '泡', oolong: '茶', hojicha: '茶', mugicha: '麦', yuzu: '柚', amazake: '甘', umeshu: '梅',
  atsukan: '燗', nurukan: '燗', hiya: '酒', edamame: '豆', hiyayakko: '豆', yakitori: '串', tsukune: '串',
  karaage: '揚', agedashi: '揚', tamagoyaki: '卵', onigiri: '米', saba: '魚', sashimi: '刺', oden: '煮',
  ochazuke: '茶', otoshi: '小',
};

/** An icon: a dish or drink by service id, or an ingredient as `i/<id>`. */
export function icon(key, size = 28) {
  const [c, g, w] = canvas(size);
  const img = images.get(`icon/${key}`);
  if (img) {
    g.drawImage(img, 0, 0, w, w);
  } else {
    const h = hue(key);
    g.fillStyle = `hsl(${h} 35% 30%)`;
    const r = w * 0.2;
    g.beginPath();
    g.moveTo(r, 0); g.arcTo(w, 0, w, w, r); g.arcTo(w, w, 0, w, r); g.arcTo(0, w, 0, 0, r); g.arcTo(0, 0, w, 0, r);
    g.fill();
    g.fillStyle = '#f5ecd9';
    g.font = `${Math.round(w * 0.55)}px "Noto Sans JP", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(GLYPH[key.replace('i/', '')] || key.replace('i/', '').slice(0, 1).toUpperCase(), w / 2, w * 0.54);
  }
  c.setAttribute('aria-hidden', 'true');
  return c;
}
