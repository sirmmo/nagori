// Nagori's page: loads the OpenInn engine and the ruleset, draws the shop in 3D (OpenInn's view),
// and runs the afternoon (build, place and move with a preview of the effect, the menu and prices,
// suppliers and stock, the crew) and the night (guests, speeds, the log), the report after each
// night, the guide, the options, saves and the two languages.

import { View, cellCenter } from '../vendor/openinn/view.js';
import { Game, engineFrom, rulesetFiles, exportLook, defaultOptions, withPreset, OPTIONS, stockOf, suggestedShopping, DISH_NEEDS, DISH_STATION } from './core.js';
import { t, getLang, setLang, nameOf, textOf } from './i18n.js';
import { loadArt, portrait, icon, artPacks } from './art.js';
import { startAchievements } from './achievements.js';
import { toFoundryScene } from '../vendor/openinn/foundry.js';
import { sceneCode, sceneFile, sceneFileName, sceneSummary } from '../vendor/openinn/ofm-scene.js';
import * as stories from './stories.js';
import { st } from './stories-i18n.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MODE = params.get('mode') === 'endless' ? 'endless' : 'season';
const SAVE_KEY = `nagori:${MODE}`;
const TICK_MS = 200;
const OPEN_AT = 23 * 60 + 30; // the night's first tick: 23:30

let engine, game, catalog, view, S, start, glossary = {}, achievements = null;
let options = defaultOptions();
let tab = 'shop';
let tool = null; // { kind: 'dig', room } | { kind: 'build', unit } | { kind: 'move', from } | { kind: 'turn' } | { kind: 'sell' } | { kind: 'wall'|'door'|'unwall' }
let layer = null;
let speed = 1;
let timer = null;
let selected = null; // guest id
let selectedStaff = null; // crew member id (the snapshot's `staff`)
let hover = null; // cell or edge under the pointer, while placing
let base = null; // the forecast of the shop as it is (cached per state)
let baseKey = '';
const fcache = new Map();
const kinds = new Map(); // guest id -> kind
let tally = newTally();
let report = null; // the last night's report, for the accounts tab
const turnedNights = []; // guests turned away at a full house, night by night (for the advice)
let guideStep = null;
let version = 0;

// ---------- words ----------

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Text with [[term]] marks: each Japanese word in rōmaji, glossed on hover and in the glossary. */
function rich(s) {
  return esc(s).replace(/\[\[(\w+)\]\]/g, (_, id) => {
    const g = glossary[id];
    if (!g) return id;
    const gloss = g[getLang()];
    return `<span class="jp" data-term="${id}" title="${esc(`${g.kana} · ${gloss}`)}">${esc(g.romaji)}</span>`;
  });
}

/** The same text plain: rōmaji, no marks. */
function plain(s) {
  return String(s ?? '').replace(/\[\[(\w+)\]\]/g, (_, id) => glossary[id]?.romaji || id);
}

const N = (kind, id) => nameOf(kind, id, catalogName(kind, id));
function catalogName(kind, id) {
  const list = { room: catalog?.rooms, unit: catalog?.units, service: catalog?.services, guest: catalog?.guests }[kind];
  return list?.find((x) => x.id === id)?.name || id;
}
// Money in each language's own way: "€1,590" in English, "1.590 €" in Italian (as the text strings write it).
const euro = (v) => {
  const n = (Math.round(v * 100) / 100).toLocaleString(getLang() === 'en' ? 'en-GB' : 'it-IT', { minimumFractionDigits: Math.abs(v % 1) > 0.001 ? 2 : 0, maximumFractionDigits: 2 });
  return getLang() === 'en' ? `€${n}` : `${n} €`;
};
const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(getLang() === 'en' ? 'en-GB' : 'it-IT');
const sign = (v, d = 1) => `${v > 0 ? '+' : ''}${num(v, d)}`;

// ---------- start ----------

async function boot() {
  document.documentElement.lang = getLang();
  $('loadsub').textContent = t('loading');
  try {
    view = new View($('scene'));
    view.setVariety(variedGuests());
    view.setStaff(crewShown());
  } catch (e) {
    $('loadsub').textContent = t('noWebgl');
    return;
  }
  const [wasm, startJson, gl] = await Promise.all([
    fetch('vendor/openinn/openinn.wasm').then((r) => r.arrayBuffer()),
    fetch('game/start.json').then((r) => r.json()),
    fetch('data/glossary.json').then((r) => r.json()),
    loadArt(),
  ]);
  start = startJson;
  glossary = gl.terms;
  engine = await engineFrom(wasm);
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { saved = null; }
  if (saved?.options) options = { ...defaultOptions(), ...saved.options };
  if (params.get('preset')) options = withPreset(params.get('preset'));
  const seed = params.get('seed') || saved?.seed || newSeed();
  const commands = saved && (!params.get('seed') || params.get('seed') === saved.seed) ? saved.commands : null;
  game = await newGameFrom(seed, commands);
  if (!game) return;
  catalog = game.catalog;
  view.setSeed(seed);
  await view.load(catalog, (k) => { $('loadbar').style.width = `${Math.round(k * 100)}%`; });
  // The stories (stories/, on OpenIzakaya): their settings and their log come with the save.
  try { await stories.init(storyCtx, { seed, saved: commands ? saved?.stories : { settings: saved?.stories?.settings } }); } catch (e) { console.warn('stories:', e); }
  try { achievements = await startAchievements(catalog.look || {}, catalog); } catch (e) { console.warn('achievements:', e); }
  // An achievement's toast does not cover the report or a story being read: it waits for them.
  if (achievements) achievements.hold = () => !$('modal').hidden || !($('story')?.hidden ?? true);
  setupHud();
  // On a phone the preview lives at the top of the panel, out of the way of the scene.
  if (matchMedia('(max-width: 760px)').matches) $('panel').insertBefore($('preview'), $('panelBody'));
  S = game.view;
  view.sync(S);
  hideGems();
  view.focus(S.cells);
  render();
  $('loading').hidden = true;
  $('hud').hidden = false;
  frame();
  window.__nagori = { send, stories, foundry: showFoundry, state: () => S, game: () => game, view, setSpeed, setTab, setTool, setLevel, setLayer, forecast: (c) => forecast(c), guide: () => guideStep, options: () => options, report: () => report, skipGuide };
  if (!commands && options.guide) startGuide();
  else guideStep = null;
  render();
  if (replayNote !== null) {
    toast(t('replayed', replayNote));
    replayNote = null;
    save();
  }
}

/** Replays a save's commands one by one on the current rules, skipping those that fail now. */
function replayLoosely(files, seed, commands) {
  try {
    const g = new Game(engine, files, start, { seed, mode: MODE, commands: [] });
    let skipped = 0;
    for (const c of commands) if (g.apply(c).error) skipped++;
    replayNote = skipped;
    return g;
  } catch (e) {
    console.warn('the save does not replay at all:', e.message);
    return null;
  }
}

let replayNote = null; // steps of an old save left out when it was replayed on new rules

async function newGameFrom(seed, commands) {
  const files = await rulesetFiles(async (n) => (await fetch(`game/${n}`)).text(), options);
  try {
    return new Game(engine, files, start, { seed, mode: MODE, commands });
  } catch (e) {
    if (commands) {
      // A save from older rules (the seats, the portico outside): played again on these, step by
      // step, leaving out what no longer fits (a purchase the money no longer covers).
      console.warn('the save does not replay as it was:', e.message);
      const g = replayLoosely(files, seed, commands);
      if (g) return g;
      return new Game(engine, files, start, { seed, mode: MODE });
    }
    $('loadsub').textContent = e.message;
    return null;
  }
}

// Varied guests (OpenInn's view: each guest their own build and colours, from the seed): a
// setting of the player's, on unless they turned it off.
const VARIED_KEY = 'nagori:varied-guests';
function variedGuests() {
  try { return localStorage.getItem(VARIED_KEY) !== 'off'; } catch { return true; }
}

// The crew at work in the scene (OpenInn's view draws whoever is on shift, at what they are
// doing): on unless the player hid them (fewer people to draw on a slow phone).
const CREW_KEY = 'nagori:crew-shown';
function crewShown() {
  try { return localStorage.getItem(CREW_KEY) !== 'off'; } catch { return true; }
}

function newSeed() {
  const w = (catalog?.look?.seeds || 'pratello portico noren lanterna oden').split(/\s+/);
  return `${w[Math.floor(Math.random() * w.length)]}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

async function restart(opts = options, seed = newSeed()) {
  stopNight();
  options = { ...defaultOptions(), ...opts };
  try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ }
  const g = await newGameFrom(seed, null);
  if (!g) return;
  game = g;
  catalog = game.catalog;
  view.setSeed(seed);
  stories.reset(seed);
  for (const m of [view.guests, view.cells, view.units, view.walls]) {
    for (const v of m.values()) view.scene.remove(v.obj || v.group);
    m.clear();
  }
  kinds.clear();
  selected = null;
  selectedStaff = null;
  tally = newTally();
  report = null;
  turnedNights.length = 0;
  $('log').innerHTML = '';
  S = game.view;
  view.sync(S);
  setLevel(0);
  frame();
  setTool(null);
  save();
  if (options.guide) startGuide(); else guideStep = null;
  setTab('shop');
}

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, options, ...game.save(), stories: stories.save() }));
  } catch { /* full or private: play on */ }
}

// ---------- commands ----------

/** The engine's messages, in the page's language (the engine writes English). */
function localize(err) {
  const en = getLang() === 'en';
  const m = /^not enough (\w+): ([\d.]+) needed/.exec(err);
  if (m) return en ? `Not enough money: €${m[2]} needed.` : `Non bastano i soldi: servono ${m[2]} €.`;
  const b = /^an? (.+) belongs in: (.+)$/.exec(err);
  if (b) return en ? `That goes in: ${b[2]}.` : `Va messo in: ${b[2]}.`;
  const table = {
    'something already stands there': ['C\'è già qualcosa lì.', 'Something already stands there.'],
    'dig there first': ['Prima aggiungi quella casella al locale.', 'Add that square to the shop first.'],
    'dig next to the inn': ['Si amplia solo accanto al locale.', 'You can only add squares next to the shop.'],
    'that is already dug': ['Quella casella è già del locale.', 'That square is already part of the shop.'],
    'that is outside the inn': ['Fuori dal locale.', 'Outside the shop.'],
    'nothing stands there': ['Lì non c\'è niente.', 'Nothing stands there.'],
  };
  if (table[err]) return table[err][en ? 1 : 0];
  if (/while (building|the doors are shut)/.test(err)) return en ? 'Only while the doors are shut.' : 'Solo a porte chiuse.';
  return err;
}

function send(command, quiet = false) {
  const before = S;
  const money = game.money;
  const r = stories.apply(command);
  if (r.error) {
    if (!quiet) toast(localize(plain(r.error)));
    return false;
  }
  S = game.view;
  version++;
  if (['dig', 'build', 'move', 'remove', 'wall', 'unwall', 'turn'].includes(command.do)) tally.building += money - game.money;
  for (const e of r.events) onEvent(e, before);
  achievements?.observe(S, r.events, true);
  view.sync(S);
  hideGems();
  if (layer) showLayer();
  render(before);
  if (command.do !== 'tick' || S.build) save();
  else if (S.phase_tick % 15 === 0) save();
  guideCheck(command, r.events);
  // A new station: its dishes go on the menu.
  if (command.do === 'build') {
    const on = Object.entries(DISH_STATION).filter(([sv, st]) => st === command.unit && S.menu.some((m) => m.service === sv && !m.on)).map(([sv]) => sv);
    for (const sv of on) game.apply({ do: 'menu', service: sv, on: true });
    if (on.length) { S = game.view; version++; save(); render(); toast(t('menuOn', on.map((sv) => plain(N('service', sv))).join(', '))); }
    if (command.unit === 'stairs') toast(t('stairsBuilt'));
  }
  return true;
}

// ---------- events, the log, the night's tally ----------

function newTally() {
  return { arrived: 0, served: 0, happy: 0, unhappy: 0, turned: 0, refused: 0, takings: 0, purchases: 0, building: 0, rent: 0, wages: 0, fines: 0,
    dishes: {}, seats: {}, sad: {}, spent: [], spoiled: [], waste: 0, inspection: null, occasions: [], night: 0, money0: null };
}

function onEvent(e, before) {
  switch (e.type) {
    case 'phase': {
      if (e.phase === 'night') {
        tally.night = S.day;
        log(`${t('day')} ${e.day}: ${t('open')}`, 'phase');
      } else if (before && !before.build) {
        // The doors close: what was cooked and not sold goes; the report waits for the morning's costs.
        const dishes = ['Yakitori', 'Tsukune', 'Saba', 'Onigiri', 'Karaage', 'Agedashi', 'Tamagoyaki', 'Oden', 'Ochazuke', 'Edamame', 'Hiyayakko', 'Sashimi', 'Otoshi', 'Kan'];
        tally.waste = dishes.reduce((s, d) => s + (before.globals.find(([k]) => k === d)?.[1] || 0), 0);
        pendingReport = true;
      }
      break;
    }
    case 'arrive':
      kinds.set(e.guest, e.kind);
      tally.arrived++;
      if (Math.random() < 0.5) log(t('arrived', plain(N('guest', e.kind))));
      break;
    case 'serve': {
      tally.served++;
      tally.takings += e.price;
      tally.dishes[e.service] = (tally.dishes[e.service] || 0) + 1;
      const k = `${e.x},${e.y},${e.z}`;
      tally.seats[k] = (tally.seats[k] || 0) + e.price;
      if (e.price > 0 && (e.z ?? 0) === view.level) floater(`+${euro(e.price)}`, e.x, e.y, e.z);
      break;
    }
    case 'leave': {
      if (e.turned) {
        // Turned away at a full house: no review, a small cost to the reputation (the engine's).
        tally.turned++;
        log(t('turnedLog', plain(N('guest', e.kind))), 'bad');
        kinds.delete(e.guest);
        break;
      }
      const happy = e.mood >= 0.5;
      if (happy) { tally.happy++; tally.spent.push(e.spent); } else {
        tally.unhappy++;
        const k = `${e.x},${e.y},${e.z}`;
        const s = (tally.sad[k] ||= { n: 0, spent: 0, causes: {} });
        s.n++;
        s.spent += e.spent;
        const why = e.cause || (e.why.startsWith('no ') ? 'wait' : null);
        if (why) s.causes[why] = (s.causes[why] || 0) + 1;
      }
      const why = t(`whyLeft.${e.why}`) !== `whyLeft.${e.why}` ? t(`whyLeft.${e.why}`) : leaveWhy(e.why);
      log(t('left', plain(N('guest', e.kind)), why) + ` ${stars(e.mood)}`, happy ? 'good' : 'bad');
      kinds.delete(e.guest);
      break;
    }
    case 'refuse':
      tally.refused++;
      log(t('refused', plain(N('guest', kinds.get(e.guest)))), 'law');
      break;
    case 'bought':
      tally.purchases += e.cost;
      boughtBatch.push(e);
      clearTimeout(boughtTimer);
      boughtTimer = setTimeout(() => {
        const list = boughtBatch.splice(0);
        if (list.length === 1) log(t('boughtLog', list[0].qty, plain(N('ingredient', list[0].item)), num(list[0].cost, 2)));
        else if (list.length) log(t('boughtMany', list.length, num(list.reduce((a, b) => a + b.cost, 0), 0)));
      }, 50);
      break;
    case 'upkeep':
      tally.rent += e.amount;
      log(t('upkeep', num(e.amount, 0)), 'phase');
      break;
    case 'inspection': {
      tally.inspection = e;
      if (e.why === 'visit') aslPassed = (aslPassed ?? true) && e.faults.length === 0;
      tally.fines += e.fine;
      const what = e.faults.length ? t('inspectionFined', e.faults.length, num(e.fine, 0)) : t('inspectionClean', num(e.reputation, 1));
      log(t('inspectionDone', what), e.faults.length ? 'bad' : 'good');
      break;
    }
    case 'spoiled':
      tally.spoiled.push(e.item);
      log(t('spoiledLog', plain(N('ingredient', e.item))), 'bad');
      break;
    case 'occasion':
      if (e.occasion !== 'cold_season') {
        tally.occasions.push(e.occasion);
        log(t('occasionLog', plain(N('occasion', e.occasion))), 'phase');
        toast(`${plain(N('occasion', e.occasion))}: ${plain(textOf('occasion', e.occasion))}`);
      }
      break;
    case 'staff': {
      const key = { hired: 'hiredLog', dismissed: 'dismissedLog', unpaid: 'unpaidLog', trained: 'trainedLog' }[e.why];
      if (key && e.name) log(t(key, e.name), e.why === 'unpaid' ? 'bad' : 'good');
      break;
    }
    case 'over':
      showOver();
      break;
    default:
  }
}

let pendingReport = false;
let aslPassed = null; // the week's inspection: null until it calls
const boughtBatch = [];
let boughtTimer = null;

function leaveWhy(why) {
  const m = /^no (.+) to be had$/.exec(why);
  if (m) {
    const need = catalog.needs.find((n) => n.name.toLowerCase() === m[1]);
    return t('noneHad', need ? plain(N('need', need.id)) : m[1]);
  }
  return why;
}

function log(text, cls = '') {
  const li = document.createElement('li');
  li.textContent = text;
  if (cls) li.className = cls;
  const l = $('log');
  l.prepend(li);
  while (l.children.length > 9) l.lastChild.remove();
}

function stars(m) {
  const n = Math.max(0, Math.min(5, Math.round(m * 5)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

let toastTimer = null;
function toast(text, ms = 3200) {
  const el = $('toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// What the stories (js/stories.js) use of the page.
const storyCtx = {
  game: () => game, get view() { return view; }, S: () => S, speed: () => speed, setSpeed: (n) => setSpeed(n),
  render: () => render(), toast: (s, ms) => toast(s, ms), portrait: (k, n) => portrait(k, n), save: () => save(),
  send: (c, quiet) => send(c, quiet), serviceName: (id) => plain(N('service', id)),
};

function floater(text, x, y, z = 0, bad = false) {
  const p = cellCenter(x, y, z).add({ x: 0, y: 3, z: 0 }).project(view.camera);
  const r = $('scene').getBoundingClientRect();
  const d = document.createElement('div');
  d.className = `floater${bad ? ' bad' : ''}`;
  d.textContent = text;
  d.style.left = `${((p.x + 1) / 2) * r.width}px`;
  d.style.top = `${((1 - p.y) / 2) * r.height}px`;
  $('floaters').appendChild(d);
  setTimeout(() => d.remove(), 1300);
}

// ---------- the night ----------

function startNight() {
  stopNight();
  if (!S || S.build || S.over || speed === 0) return;
  const n = speed >= 8 ? 3 : 1;
  const ms = (TICK_MS * n) / speed;
  view.tickTime = ms / 1000;
  timer = setInterval(() => {
    if (!S || S.build || S.over) { stopNight(); return; }
    send({ do: 'tick', n });
  }, ms);
}

function stopNight() { clearInterval(timer); timer = null; }

function setSpeed(s) {
  speed = s;
  startNight();
  renderPanel();
}

function clock() {
  const m = (OPEN_AT + (S.phase_tick || 0)) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Frames the shop in the part of the screen the panels leave free. */
function frame() {
  view.focus(S.cells.filter((c) => c.z === view.level));
  const phone = matchMedia('(max-width: 760px)').matches;
  view.cam.dist *= phone ? 1.75 : 0.95;
  view.updateCamera();
  // Move the shop's middle to the middle of the free area (between the guide and the panel).
  const top = document.getElementById('guide').getBoundingClientRect().bottom;
  const bottom = phone ? document.getElementById('layers').getBoundingClientRect().top : innerHeight;
  const left = phone ? 0 : document.getElementById('panel').getBoundingClientRect().right;
  const right = phone ? innerWidth : innerWidth - 310;
  const r = $('scene').getBoundingClientRect();
  const dx = (left + right) / 2 - (r.left + r.width / 2);
  const dy = (top + bottom) / 2 - (r.top + r.height / 2);
  view.pan(dx, dy);
}

/** OpenInn's view floats a gem over furniture whose combo holds; Nagori shows combos in the
 * tooltip and the preview instead (the gems read as stray squares from this angle). */
function hideGems() {
  for (const u of view.units.values()) { u.mark.visible = false; u.combos = []; }
  // Guests a little larger than OpenInn draws them, to stand out above the counter.
  for (const g of view.guests.values()) if (!g.big) { g.body.scale.multiplyScalar(1.45); g.big = true; }
}

// ---------- the forecast (placement preview) ----------

function forecast(command = null) {
  const key = `${version}|${JSON.stringify(command)}`;
  if (fcache.has(key)) return fcache.get(key);
  if (fcache.size > 400) fcache.clear();
  const f = game.forecast(command);
  fcache.set(key, f);
  return f;
}

function baseForecast() {
  const key = `${version}`;
  if (key !== baseKey) {
    base = forecast(null);
    baseKey = key;
  }
  return base;
}

function shopValue(f) {
  return f?.scores?.[0]?.total ?? null;
}

/** The command the current tool would send at the hovered place. */
function toolCommand(at = hover) {
  if (!tool || !at || !S?.build) return null;
  const z = view.level;
  const [x, y, side] = at;
  switch (tool.kind) {
    case 'dig': return { do: 'dig', x, y, z, room: tool.room };
    case 'build': return { do: 'build', x, y, z, unit: tool.unit };
    case 'sell': return { do: 'remove', x, y, z };
    case 'turn': return { do: 'turn', x, y, z };
    case 'move': return tool.from ? { do: 'move', x: tool.from[0], y: tool.from[1], z: tool.from[2], tx: x, ty: y, tz: z } : null;
    case 'wall': case 'door': return side ? { do: 'wall', x, y, z, side, door: tool.kind === 'door' } : null;
    case 'unwall': return side ? { do: 'unwall', x, y, z, side } : null;
    default: return null;
  }
}

function renderPreview() {
  const el = $('preview');
  if (!S.build) { el.hidden = true; return; }
  if (!options.preview) {
    el.hidden = !tool;
    el.innerHTML = tool ? `<h4>${t('previewTitle')}</h4><p class="small">${t('previewOff')}</p>` : '';
    return;
  }
  if (!tool && matchMedia('(max-width: 760px)').matches) { el.hidden = true; return; }
  const b = baseForecast();
  const cmd = toolCommand();
  const after = cmd && !['turn', 'dig'].includes(cmd.do) ? forecast(cmd) : null;
  el.hidden = false;
  const rows = (f, g) => {
    const line = (label, a, bb, fmt, good = 1) => {
      const d = bb === undefined || bb === null ? null : bb - a;
      const cls = d === null || Math.abs(d) < 1e-6 ? '' : (d * good > 0 ? 'up' : 'down');
      return `<span>${label}</span><b>${fmt(bb ?? a)}</b><span class="d ${cls}">${d === null || Math.abs(d) < 0.005 ? '' : sign(d, Math.abs(d) < 1 ? 2 : 1)}</span>`;
    };
    const v0 = shopValue(f);
    return `<div class="kv">
      ${v0 !== null ? line(t('value'), v0, shopValue(g), (v) => num(v, 0)) : ''}
      ${line(t('visitors'), f.visitors, g?.visitors, (v) => num(v, 1))}
      ${line(t('spend'), f.spend, g?.spend, (v) => euro(v))}
      ${line(t('income'), f.income, g?.income, (v) => euro(Math.round(v)))}
      ${line(t('comfort'), f.comfort, g?.comfort, (v) => sign(v * 100, 0))}
    </div>`;
  };
  const curbAt = (f) => {
    const li = f.layers.indexOf('Curb');
    const [ex, ey] = catalog.inn.entrance;
    return li < 0 ? null : (f.cells.find((c) => c.x === ex && c.y === ey && c.z === 0)?.maps[li] ?? 0);
  };
  const extra = (f, g) => {
    const a0 = curbAt(f);
    if (a0 === null) return '';
    const a1 = g ? curbAt(g) : null;
    const d = a1 === null ? 0 : a1 - a0;
    return `<div class="kv"><span>${t('entranceCurb')}</span><b>${num(a1 ?? a0, 1)}</b><span class="d ${d > 0.05 ? 'up' : d < -0.05 ? 'down' : ''}">${Math.abs(d) > 0.05 ? sign(d, 1) : ''}</span></div>`;
  };
  let html = '';
  if (cmd && after && !after.error) {
    html = `<h4>${t('previewThere')}</h4>${rows(b, after)}${extra(b, after)}`;
    const target = cmd.do === 'move' ? [cmd.tx, cmd.ty, cmd.tz] : [cmd.x, cmd.y, cmd.z ?? 0];
    const u = after.units.find((v) => v.x === target[0] && v.y === target[1] && v.z === target[2]);
    if (u && cmd.do !== 'remove') {
      const list = u.combos.map((c) => {
        const def = catalog.combos.find((k) => k.id === c);
        const bad = def && def.mood < 0;
        return `<div class="${bad ? 'combo-bad' : 'combo-on'}">${bad ? '✖' : '✦'} ${rich(N('combo', c))}</div>`;
      }).join('');
      const seat = (catalog.units.find((k) => k.id === u.unit)?.seats || 0) > 0;
      html += `<div style="margin-top:6px"><b>${t('combosHere')}</b>${list || `<div class="small">${seat ? t('noCombos') : t('noCombosDecor')}</div>`}</div>`;
    }
  } else if (cmd && after?.error) {
    html = `<h4>${t('previewThere')}</h4><p class="small down">${esc(localize(plain(after.error)))}</p>${rows(b)}`;
  } else if (cmd && cmd.do === 'dig') {
    const room = catalog.rooms.find((r) => r.id === cmd.room);
    html = `<h4>${rich(N('room', cmd.room))}</h4><p class="small">${rich(textOf('room', cmd.room))}</p><div class="kv"><span>${t('cost')}</span><b>${euro(room.cost)}</b><span></span><span>${t('rentBills')}</span><b>+${euro(catalog.inn.upkeep[1])}</b><span class="small">/${t('day').toLowerCase()}</span></div>`;
  } else {
    html = `<h4>${t('previewNow')}</h4>${rows(b)}<p class="small">${tool ? t('previewHint') : t('estimate')}</p>`;
  }
  el.innerHTML = html;
  if (layer) showLayer();
}

// ---------- layers ----------

function showLayer() {
  if (!layer) { view.setLayer(null); return; }
  // In the afternoon the layers are shown as they would be in full service (a forecast).
  if (S.build) {
    const cmd = options.preview ? toolCommand() : null;
    let f = cmd && !['turn', 'dig'].includes(cmd.do) ? forecast(cmd) : null;
    if (!f || f.error) f = baseForecast();
    view.view = { ...S, cells: f.cells };
  } else {
    view.view = S;
  }
  view.layer = layer;
  view.drawOverlay();
}

// ---------- HUD ----------

function setupHud() {
  $('bHelp').onclick = () => showHelp();
  $('bGlossary').onclick = () => showGlossary();
  $('bMenu').onclick = () => { $('menu').hidden = !$('menu').hidden; renderMenu(); };
  $('guideSkip').onclick = () => skipGuide();
  // On a phone the goal line is cut to one line: a tap on the guide shows it whole.
  $('guide').addEventListener('click', (e) => { if (!e.target.closest('button, .jp')) $('guide').classList.toggle('open'); });
  document.addEventListener('click', (e) => {
    if (!$('menu').hidden && !e.target.closest('#menu') && !e.target.closest('#bMenu')) $('menu').hidden = true;
    const j = e.target.closest('.jp');
    // A glossed word opens the glossary, except inside a button (the button wins).
    if (j && !e.target.closest('#modal, #story, button, label, .tool')) showGlossary(j.dataset.term);
  });
  $('loadFile').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const s = JSON.parse(await f.text());
      localStorage.setItem(`nagori:${s.mode || 'season'}`, JSON.stringify(s));
      location.href = s.mode === 'endless' ? '?mode=endless' : location.pathname;
    } catch { toast('?'); }
  };
  setupInput();
}

function renderStats() {
  const f = S.build ? baseForecast() : null;
  const v = f ? shopValue(f) : null;
  const rep = game.global(catalog.inn.reputation);
  const chips = [
    [t('money'), euro(Math.round(game.money)), game.money < 0 ? 'bad' : '', t('tipMoney')],
    [t('reputation'), `${num(rep, 1)}${MODE === 'season' ? ' / 15' : ''}`, '', t('tipRep')],
    v !== null ? [t('value'), num(v, 0), 'optional', t('tipValue')] : null,
    [t('regulars'), String(Math.floor(game.global('Regulars'))), 'optional', t('tipRegulars')],
    !S.build ? [t('guestsNow'), String(S.guests.length), '', ''] : null,
    !S.build ? [t('clock'), clock(), 'optional', ''] : null,
  ].filter(Boolean);
  $('stats').innerHTML = chips.map(([k, val, c, tip]) => `<div class="stat ${c}" title="${esc(tip)}"><small>${k}</small><b>${val}</b></div>`).join('');
}

function render(before) {
  if (!S) return;
  achievements?.flush();
  $('shopName').textContent = S.name;
  const shop = S.shop;
  const season = t(`seasonName.${shop?.season}`);
  $('dayLabel').textContent = `${t('day')} ${S.day}${MODE === 'endless' ? ' ∞' : `/${catalog.inn.nights}`} · ${season}`;
  $('phaseLabel').textContent = S.build ? t('closed') : `${t('open')} · ${clock()}`;
  document.title = `${S.name} · ${t('subtitle')}`;
  renderStats();
  if (before && before.build !== S.build) {
    setTool(null);
    if (!S.build) { setTab('night'); startNight(); } else { stopNight(); setTab('shop'); }
  }
  if (S.build && pendingReport) {
    pendingReport = false;
    finishReport();
  }
  renderFloors();
  renderTabs();
  renderPanel();
  renderPreview();
  renderGuide();
  showHints();
  renderGuestCard();
}

// ---------- tabs and panels ----------

function setTab(id) {
  tab = id;
  if (id !== 'shop') setTool(null);
  renderTabs();
  renderPanel();
  guideCheck({ do: 'tab', tab: id }, []);
}

function renderTabs() {
  const list = S.build ? ['shop', 'menu', 'supply', 'staff', 'report'] : ['night', 'menu', 'report'];
  // the stories' notebook, after the shop's own tabs (or tonight's)
  if (stories.on()) list.splice(S.build ? 4 : 1, 0, 'notebook');
  if (!list.includes(tab)) tab = list[0];
  const names = { shop: 'tabShop', menu: 'tabMenu', supply: 'tabSupply', staff: 'tabStaff', report: 'tabReport', night: 'tabNight' };
  const label = (id) => (id === 'notebook' ? st('tabNotebook') : t(names[id]));
  const dot = (id) => guideWants(`tab-${id}`) || (id === 'notebook' && stories.notebookDot());
  $('tabs').innerHTML = list.map((id) => `<button data-tab="${id}" class="${id === tab ? 'on' : ''}" id="tab-${id}">${label(id)}${dot(id) ? '<span class="dot"></span>' : ''}</button>`).join('');
  $('tabs').onclick = (e) => { const b = e.target.closest('button[data-tab]'); if (b) setTab(b.dataset.tab); };
}

function renderPanel() {
  const body = $('panelBody');
  const scroll = body.scrollTop;
  ({ shop: panelShop, menu: panelMenu, supply: panelSupply, staff: panelStaff, report: panelReport, night: panelNight, notebook: stories.panel })[tab]?.(body);
  body.scrollTop = scroll;
  const foot = $('panelFoot');
  if (S.build && !S.over) {
    foot.innerHTML = `<button class="primary" id="openDoors">${t('openDoors')}</button><p class="hint" style="margin:6px 0 0">${t('openHint')}</p>`;
    $('openDoors').onclick = () => { setTool(null); if (send({ do: 'next' })) { if (!speed) speed = 1; startNight(); } };
  } else foot.innerHTML = '';
  for (const id of guideTargets()) document.getElementById(id)?.classList.add('pulse');
}

const CATS = [
  ['catSeats', ['counter_seat', 'window_seat', 'standtable', 'table2', 'table4', 'zataku', 'private_table']],
  ['catKitchen', ['grill', 'fryer', 'odenpot', 'kandoko', 'coldboard', 'fridge', 'coldroom', 'sink', 'hood']],
  ['catDecor', ['noren', 'lantern', 'menuboard', 'plant', 'screen', 'andon', 'getabako', 'shelf']],
  ['catService', ['toilet', 'ashtray', 'stairs']],
];

function unitCost(u) { return catalog.units.find((x) => x.id === u)?.cost ?? 0; }

function panelShop(body) {
  const money = game.money;
  const rooms = catalog.rooms.filter((r) => MODE === 'endless' || !['upstairs', 'private'].includes(r.id));
  const roomBtn = (r) => `<button class="tool ${tool?.kind === 'dig' && tool.room === r.id ? 'on' : ''}" id="dig-${r.id}" data-dig="${r.id}" ${r.cost > money ? 'disabled' : ''} title="${esc(plain(textOf('room', r.id)))}">
      <span class="n"><span class="sw" style="background:${r.colour}"></span>${rich(N('room', r.id))}</span><span class="c">${euro(r.cost)} / ${t('cost') === 'costo' ? 'casella' : 'cell'}</span></button>`;
  const unitBtn = (id) => {
    const u = catalog.units.find((x) => x.id === id);
    if (!u || (u.stairs && MODE !== 'endless')) return '';
    const extra = [u.seats ? `${u.seats} ${t('seats')}` : '', u.chills ? t('chills', u.chills) : '', u.blocks ? t('blocks') : ''].filter(Boolean).join(' · ');
    return `<button class="tool ${tool?.kind === 'build' && tool.unit === id ? 'on' : ''}" id="build-${id}" data-build="${id}" ${u.cost > money ? 'disabled' : ''} title="${esc(u.cost > money ? t('tooDear') : plain(textOf('unit', id)))}">
      <span class="n">${rich(N('unit', id))}</span><span class="c">${euro(u.cost)}${extra ? ` · ${extra}` : ''}</span></button>`;
  };
  const mt = tool?.kind === 'move' ? (tool.from ? t('placeIt') : t('pickUp')) : t('toolMove');
  body.innerHTML = `
    <h3>${t('placeTitle')}</h3>
    <div class="row3">
      <button class="tool ${tool?.kind === 'move' ? 'on' : ''}" id="tool-move" data-tool="move"><span class="n">${mt}</span><span class="c">${t('moveCost', catalog.inn.move)}</span></button>
      <button class="tool ${tool?.kind === 'turn' ? 'on' : ''}" id="tool-turn" data-tool="turn"><span class="n">${t('toolTurn')}</span><span class="c">${t('free')} (R)</span></button>
      <button class="tool ${tool?.kind === 'sell' ? 'on' : ''}" id="tool-sell" data-tool="sell"><span class="n">${t('toolSell')}</span><span class="c">${t('sellBack', Math.round(catalog.inn.refund * 100))}</span></button>
    </div>
    ${CATS.map(([k, ids], i) => `<details class="cat" ${i < 3 || tool?.kind === 'build' && ids.includes(tool.unit) ? 'open' : ''}><summary>${t(k)}</summary><div class="tools">${ids.map(unitBtn).join('')}</div></details>`).join('')}
    <h3 style="margin-top:14px">${t('digTitle')}</h3>
    <div class="tools">${rooms.map(roomBtn).join('')}</div>
    <details class="cat"><summary>${t('walls')}</summary><div class="row3">
      <button class="tool ${tool?.kind === 'wall' ? 'on' : ''}" data-tool="wall"><span class="n">${t('wall')}</span><span class="c">${euro(catalog.inn.wall)}</span></button>
      <button class="tool ${tool?.kind === 'door' ? 'on' : ''}" data-tool="door"><span class="n">${t('door')}</span><span class="c">${euro(catalog.inn.door)}</span></button>
      <button class="tool ${tool?.kind === 'unwall' ? 'on' : ''}" data-tool="unwall"><span class="n">${t('unwall')}</span><span class="c">${t('sellBack', 50)}</span></button>
    </div></details>`;
  body.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.dig) setTool(tool?.kind === 'dig' && tool.room === b.dataset.dig ? null : { kind: 'dig', room: b.dataset.dig });
    else if (b.dataset.build) setTool(tool?.kind === 'build' && tool.unit === b.dataset.build ? null : { kind: 'build', unit: b.dataset.build });
    else if (b.dataset.tool) setTool(tool?.kind === b.dataset.tool ? null : { kind: b.dataset.tool, from: null });
  };
}

function servicesOf(kind) {
  const drinksNeed = 'Thirst';
  return catalog.services.filter((s) => s.menu && (kind === 'drinks' ? s.need === drinksNeed : s.need !== drinksNeed));
}

function panelMenu(body) {
  const menu = new Map((S.menu || []).map((m) => [m.service, m]));
  const units = new Set(S.units.map((u) => u.unit));
  const row = (s) => {
    const m = menu.get(s.id);
    const st = DISH_STATION[s.id];
    const needs = DISH_NEEDS[s.id] || [];
    const stock = needs.map((i) => `${plain(N('ingredient', i))} ${num(stockOf(S, i), 0)}`).join(', ');
    const missing = st && !units.has(st) ? `<span class="warn">${t('needsStation', rich(N('unit', st)))}</span>` : '';
    const out = needs.some((i) => stockOf(S, i) < 1) ? '<span class="warn">⚠</span> ' : '';
    const alcohol = s.limited ? '' : (s.need === 'Thirst' ? ` · <span class="ok">${t('alcoholFree')}</span>` : '');
    const seasonal = s.seasonal ? ` · ${t('seasonal')}` : '';
    const cls = m.price > m.base + 1e-9 ? 'dear' : m.price < m.base - 1e-9 ? 'cheap' : '';
    return `<div class="item ${m.on || (st && !units.has(st)) ? '' : 'off'}">
      <span data-icon="${s.id}"></span>
      <div><div class="name">${rich(N('service', s.id))}</div>
        <div class="sub">${st ? `${t('station')}: ${rich(N('unit', st))}` : t('pouredAtSeat')}${alcohol}${seasonal}${missing ? ` · ${missing}` : ''}</div>
        <div class="sub">${out}${t('inStock')}: ${esc(stock)}</div></div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px">
        <input type="checkbox" class="toggle" data-on="${s.id}" ${m.on ? 'checked' : ''} aria-label="on">
        <div class="price"><button class="btn small" data-price="${s.id}" data-d="-0.5">−</button><b class="${cls}" title="${t('suggested')}: ${euro(m.base)}">${euro(m.price)}</b><button class="btn small" data-price="${s.id}" data-d="0.5">+</button></div>
      </div></div>`;
  };
  body.innerHTML = `<h3>${t('menuTitle')}</h3><p class="hint">${t('menuHint')}</p>
    ${row(catalog.services.find((s) => s.id === 'otoshi'))}
    <h3>${t('food')}</h3><p class="hint">${t('menuOffHint')}</p>${servicesOf('food').filter((s) => s.id !== 'otoshi').map(row).join('')}
    <h3>${t('drinks')}</h3><p class="hint">${t('equalMargin')}</p>${servicesOf('drinks').map(row).join('')}`;
  body.querySelectorAll('[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon, 28)));
  body.onclick = (e) => {
    const b = e.target.closest('button[data-price]');
    if (b) {
      const m = menu.get(b.dataset.price);
      send({ do: 'menu', service: b.dataset.price, price: Math.max(0.5, Math.round((m.price + +b.dataset.d) * 2) / 2) });
    }
  };
  body.onchange = (e) => {
    const c = e.target.closest('input[data-on]');
    if (c) send({ do: 'menu', service: c.dataset.on, on: c.checked });
  };
}

function panelSupply(body) {
  const shop = S.shop;
  const markets = catalog.craft.markets;
  const lots = shop.lots.filter((l) => l.kind === 'ingredient');
  const [cap, cold] = shop.chill || [0, 0];
  const warm = lots.filter((l) => l.chilled === false).reduce((s, l) => s + l.qty, 0);
  body.innerHTML = `<h3>${t('supplyTitle')}</h3><p class="hint">${t('supplyHint')}</p>
    <button class="btn" id="shopping" style="width:100%;padding:8px">${t('shopping')}</button><p class="hint">${t('shoppingHint')}</p>
    ${markets.map((m) => {
      const mv = shop.markets.find((x) => x.id === m.id);
      return `<div class="market"><h4>${rich(N('market', m.id))}</h4><div class="hint">${rich(textOf('market', m.id))} ${m.restock === 1 ? t('restock') : t('restockWeek')}</div>
        ${mv.offers.map((o) => `<div class="buyrow"><span data-icon="i/${o.ingredient}"></span>
          <span>${rich(N('ingredient', o.ingredient))}<br><span class="small">${euro(o.price)} · ${num(o.qty, 0)} ${t('offer')} · ${t('inStock')} ${num(stockOf(S, o.ingredient), 0)}</span></span>
          <input type="number" min="1" max="${Math.floor(o.qty)}" value="${Math.min(5, Math.floor(o.qty))}" data-qty="${m.id}/${o.ingredient}" aria-label="qty">
          <button class="btn small" data-buy="${m.id}/${o.ingredient}" ${o.qty < 1 ? 'disabled' : ''}>${t('buy')}</button></div>`).join('')}</div>`;
    }).join('')}
    <h3>${t('stockTitle')}</h3>
    ${shop.chill ? `<div class="hint">${t('fridge')}: ${num(Math.min(cold, cap), 0)} / ${num(cap, 0)}</div><div class="meter ${cold > cap ? 'hot' : ''}"><i style="width:${Math.min(100, (100 * cold) / Math.max(1, cap))}%"></i></div>${warm > 0 ? `<p class="hint down">${t('fridgeFull', num(warm, 0))}</p>` : ''}` : ''}
    ${lots.map((l) => `<div class="lot ${l.spoiled || l.chilled === false ? 'bad' : ''}"><span>${rich(N('ingredient', l.item))} × ${num(l.qty, 1)}</span>
      <span>${l.spoiled ? t('spoiled') : `${l.age}/${l.keeps || '∞'} ${t('age')}${l.chilled === false ? ` · ${t('warm')}` : ''}`}</span>
      <button class="btn small" data-discard="${l.id}">${t('discard')}</button></div>`).join('')}`;
  body.querySelectorAll('[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon, 24)));
  body.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'shopping') {
      for (const c of suggestedShopping(S, Math.max(0, game.money / 2))) send(c, true);
      renderPanel();
    } else if (b.dataset.buy) {
      const [market, item] = b.dataset.buy.split('/');
      const qty = +body.querySelector(`[data-qty="${b.dataset.buy}"]`).value || 1;
      send({ do: 'buy', market, item, qty });
    } else if (b.dataset.discard) send({ do: 'discard', lot: +b.dataset.discard });
  };
}

function portraitKey(m) {
  if (m.staff === 'owner') return 'staff/emi';
  return `staff/${((m.id - 2) % 6) + 1}`;
}

function panelStaff(body) {
  const crew = S.shop.crew || [];
  const kindsOf = catalog.craft.staff;
  const pools = [['Kitchen', 'kitchenWork'], ['Floor', 'floorWork'], ['Wash', 'washWork']];
  const work = (m) => {
    const def = kindsOf.find((k) => k.id === m.staff);
    return (def.crew?.work || []).map(([g, per]) => `${t(pools.find((p) => p[0] === g)?.[1] || g)} ${num(m.skill * per * (1 - m.tired / 200), 2)}`).join(', ');
  };
  body.innerHTML = `<h3>${t('staffTitle')}</h3><p class="hint">${t('staffHint')}</p>
    ${crew.map((m) => {
      const def = kindsOf.find((k) => k.id === m.staff);
      return `<div class="person"><span data-portrait="${portraitKey(m)}" data-label="${esc(m.name)}"></span><div>
        <b>${esc(m.name)}</b> · ${esc(N('staff', m.staff))}${m.fixed && m.staff !== 'owner' ? ` (${t('owner')})` : ''}
        <div class="small">${t('skill')} <span class="pips">${'★'.repeat(m.skill)}${'☆'.repeat(5 - m.skill)}</span> · ${t('wage')} ${euro(def.wage)} ${t('perNight')}</div>
        <div class="small">${t('tired')} ${num(m.tired, 0)}/100</div><div class="meter ${m.tired > 60 ? 'hot' : ''}"><i style="width:${m.tired}%"></i></div>
        <div class="small">${t('work')}: ${work(m)}</div>
        <div class="acts">
          <button class="btn small ${m.on ? 'on' : ''}" data-shift="${m.id}" data-on="${!m.on}">${m.on ? t('onShift') : t('offShift')}</button>
          ${m.train ? `<button class="btn small" data-train="${m.id}" ${m.train > game.money ? 'disabled' : ''}>${t('train')} ${euro(m.train)}</button>` : ''}
          ${m.fixed ? '' : `<button class="btn small" data-dismiss="${m.staff}/${m.id}">${t('dismiss')}</button>`}
        </div></div></div>`;
    }).join('')}
    <h3>${t('hire')}</h3>
    ${kindsOf.filter((k) => k.id !== 'owner').map((k) => {
      const n = crew.filter((m) => m.staff === k.id).length;
      return `<div class="item"><span data-portrait="staff/${kindsOf.indexOf(k)}"></span><div><div class="name">${esc(N('staff', k.id))}</div>
        <div class="sub">${t('wage')} ${euro(k.wage)} ${t('perNight')} · ${n}/${k.max}</div></div>
        <button class="btn" id="hire-${k.id}" data-hire="${k.id}" ${n >= k.max || k.cost > game.money ? 'disabled' : ''}>${t('hire')} ${euro(k.cost)}</button></div>`;
    }).join('')}`;
  body.querySelectorAll('[data-portrait]').forEach((el) => el.replaceWith(portrait(el.dataset.portrait, el.closest('.person') ? 44 : 28, el.dataset.label || '')));
  body.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.shift) send({ do: 'shift', member: +b.dataset.shift, on: b.dataset.on === 'true' });
    else if (b.dataset.train) send({ do: 'train', member: +b.dataset.train });
    else if (b.dataset.hire) send({ do: 'hire', staff: b.dataset.hire });
    else if (b.dataset.dismiss) { const [staff, id] = b.dataset.dismiss.split('/'); send({ do: 'dismiss', staff, member: +id }); }
  };
}

function panelNight(body) {
  const pct = (100 * S.phase_tick) / Math.max(1, S.phase_length);
  body.innerHTML = `<div class="clock">${clock()}</div><div class="progress"><i style="width:${pct}%"></i></div>
    <div class="speeds">
      <button class="btn ${speed === 0 ? 'on' : ''}" data-speed="0" title="${t('speedPause')}">❚❚</button>
      <button class="btn ${speed === 1 ? 'on' : ''}" data-speed="1" title="${t('speedNormal')}">▶</button>
      <button class="btn ${speed === 3 ? 'on' : ''}" data-speed="3" title="${t('speedFast')}">▶▶</button>
      <button class="btn ${speed === 8 ? 'on' : ''}" data-speed="8">▶▶▶</button>
    </div>
    <div class="kv"><span>${t('came')}</span><b>${tally.arrived}</b><span></span><span>${t('takings')}</span><b>${euro(Math.round(tally.takings))}</b><span></span>
    <span>${t('happy')}</span><b class="ok">${tally.happy}</b><span></span><span>${t('unhappy')}</span><b class="ko">${tally.unhappy}</b><span></span></div>
    <h3>${t('guestsNow')} (${S.guests.length})</h3>
    <div id="guestList">${S.guests.map((g) => `<div class="gl ${g.id === selected ? 'sel' : ''}" data-guest="${g.id}"><span data-portrait="guest/${g.kind}"></span>
      <div><b>${rich(N('guest', g.kind))}</b><span class="doing">${doing(g)}</span></div><span class="mood" title="${esc(t('tipStars'))}">${stars(g.mood)}</span></div>`).join('')}</div>
    ${(S.staff || []).length ? `<h3>${t('crewNow')} (${S.staff.length})</h3>
    <div id="crewList">${S.staff.map((m) => `<div class="gl ${m.id === selectedStaff ? 'sel' : ''}" data-staff="${m.id}"><span data-portrait="${portraitKey(m)}"></span>
      <div><b>${esc(m.name)}</b><span class="doing">${staffDoing(m)}</span></div></div>`).join('')}</div>` : ''}`;
  body.querySelectorAll('[data-portrait]').forEach((el) => el.replaceWith(portrait(el.dataset.portrait, 28)));
  body.onclick = (e) => {
    const s = e.target.closest('button[data-speed]');
    if (s) { setSpeed(+s.dataset.speed); return; }
    const g = e.target.closest('[data-guest]');
    if (g) select(+g.dataset.guest);
    const m = e.target.closest('[data-staff]');
    if (m) selectStaff(+m.dataset.staff);
  };
}

// What a crew member is doing now, in words (the snapshot's `staff`: a station, a guest, a seat).
function staffDoing(m) {
  const unit = m.unit ? N('unit', m.unit) : '';
  if (m.task === 'work') return t('crewWork', rich(unit));
  if (m.task === 'serve') {
    const g = S.guests.find((x) => x.id === m.guest);
    return t('crewServe', g ? rich(N('guest', g.kind)) : t('crewAGuest'));
  }
  if (m.task === 'clear') return t('crewClear', rich(unit));
  return t('crewIdle');
}

function selectStaff(id) {
  selectedStaff = selectedStaff === id ? null : id;
  selected = null;
  renderGuestCard();
  renderPanel();
}

function doing(g) {
  if (g.busy) return rich(N('service', g.busy));
  let best = null;
  g.needs.forEach((v, i) => {
    const n = catalog.needs[i];
    if (v >= n.urgent && (!best || v > best.v)) best = { v, n };
  });
  return best ? t('wants', rich(N('need', best.n.id))) : t('looking');
}

function select(id) {
  selected = selected === id ? null : id;
  selectedStaff = null;
  renderGuestCard();
  renderPanel();
}

function renderGuestCard() {
  const card = $('guestCard');
  const m = S.build ? null : (S.staff || []).find((x) => x.id === selectedStaff);
  if (m) {
    card.hidden = false;
    card.innerHTML = `<h4><span data-p></span>${esc(m.name)}</h4><div class="small">${esc(N('staff', m.staff))} · ${t('skill')} <span class="pips">${'★'.repeat(m.skill)}${'☆'.repeat(5 - m.skill)}</span></div>
      <div class="small">${staffDoing(m)}</div>
      <div class="small">${t('tired')} ${num(m.tired, 0)}/100</div><div class="meter ${m.tired > 60 ? 'hot' : ''}"><i style="width:${m.tired}%"></i></div>`;
    card.querySelector('[data-p]').replaceWith(portrait(portraitKey(m), 32));
    return;
  }
  if (selectedStaff !== null && !S.build && !(S.staff || []).length) selectedStaff = null;
  const g = S.build ? null : S.guests.find((x) => x.id === selected);
  if (!g) { card.hidden = true; return; }
  card.hidden = false;
  const needs = g.needs.map((v, i) => {
    const n = catalog.needs[i];
    if (n.urgent > 900 && v <= 0) return '';
    const max = n.urgent > 900 ? 100 : n.max;
    return `<div class="need"><span>${rich(N('need', n.id))}</span><span class="bar"><i class="${v >= n.urgent || (n.id === 'Tipsy' && v >= 50) ? 'urgent' : ''}" style="width:${Math.min(100, (100 * v) / max)}%"></i></span></div>`;
  }).join('');
  card.innerHTML = `<h4><span data-p></span>${rich(N('guest', g.kind))}</h4><div class="mood">${t('guestMood')}: ${stars(g.mood)}</div>
    <div class="small">${doing(g)} · ${t('guestPurse')} ${euro(Math.floor(g.purse))}</div>${needs}
    ${stories.guestExtra(g)}<button class="btn" id="eject" style="margin-top:6px">${t('showDoor')}</button>`;
  card.querySelector('[data-p]').replaceWith(portrait(`guest/${g.kind}`, 32));
  stories.bindCard(card, g);
  $('eject').onclick = () => { send({ do: 'eject', guest: g.id }); selected = null; renderGuestCard(); };
}

// ---------- the report after each night ----------

function finishReport() {
  // Wages: the crew's, paid this morning.
  tally.wages = (S.shop.crew || []).reduce((s, m) => s + (catalog.craft.staff.find((k) => k.id === m.staff)?.wage || 0), 0);
  report = { ...tally };
  turnedNights.push(report.turned);
  tally = newTally();
  showReport(report);
  checkSeasonEnd();
}

function roomHere(x, y, z) {
  return plain(N('room', S.cells.find((c) => c.x === x && c.y === y && c.z === z)?.room || '')).toLowerCase();
}

function placementLines(r) {
  const avg = r.spent.length ? r.spent.reduce((a, b) => a + b, 0) / r.spent.length : 15;
  const lines = Object.entries(r.sad).sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([k, s]) => {
    const [x, y, z] = k.split(',').map(Number);
    const u = S.units.find((v) => v.x === x && v.y === y && v.z === z);
    const where = u ? plain(N('unit', u.unit)) : plain(N('room', S.cells.find((c) => c.x === x && c.y === y && c.z === z)?.room || ''));
    const near = u?.combos?.filter((c) => (catalog.combos.find((d) => d.id === c)?.mood || 0) < 0).map((c) => plain(N('combo', c))) || [];
    const cause = Object.entries(s.causes).sort((a, b) => b[1] - a[1])[0]?.[0];
    const because = [cause ? t(`causes.${cause}`) : null, ...near.map((n) => n.toLowerCase())].filter(Boolean).join(', ');
    const lost = Math.max(0, Math.round(avg * s.n - s.spent));
    // With no cause to name, the line says only how many and what was lost (no "because of —").
    const key = (lost > 0 ? 'seatLine' : 'seatLine0') + (because ? '' : 'N');
    return `<li>${esc(t(key, where, near.length ? near.join(', ') : roomHere(x, y, z), s.n, because, lost))}</li>`;
  });
  const best = Object.entries(r.seats).sort((a, b) => b[1] - a[1])[0];
  let bestLine = '';
  if (best) {
    const [x, y, z] = best[0].split(',').map(Number);
    const u = S.units.find((v) => v.x === x && v.y === y && v.z === z);
    if (u) bestLine = `<p class="small">${esc(t('seatBest', plain(N('unit', u.unit)), roomHere(x, y, z), Math.round(best[1])))}</p>`;
  }
  return (lines.length ? `<ul>${lines.join('')}</ul>` : `<p class="small">${t('placementsNone')}</p>`) + bestLine;
}

function reportHtml(r) {
  const net = r.takings - r.purchases - r.building - r.rent - r.wages - r.fines;
  const top = Object.entries(r.dishes).filter(([s]) => !['sitdown', 'bagno', 'fumare'].includes(s)).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([s, n]) => `${plain(N('service', s))} ×${n}`).join(', ');
  return `<table>
      <tr><td>${t('takings')}</td><td class="ok">${euro(Math.round(r.takings))}</td></tr>
      <tr><td>${t('purchases')}</td><td>−${euro(Math.round(r.purchases))}</td></tr>
      ${r.building > 0.5 ? `<tr><td>${t('placeTitle')}</td><td>−${euro(Math.round(r.building))}</td></tr>` : ''}
      <tr><td>${t('wages')}</td><td>−${euro(Math.round(r.wages))}</td></tr>
      <tr><td>${t('rentBills')}</td><td>−${euro(Math.round(r.rent))}</td></tr>
      ${r.fines ? `<tr><td>${t('fines')}</td><td class="ko">−${euro(Math.round(r.fines))}</td></tr>` : ''}
      <tr><td><b>${t('net')}</b></td><td class="${net >= 0 ? 'ok' : 'ko'}">${net >= 0 ? '+' : '−'}${euro(Math.abs(Math.round(net)))}</td></tr>
    </table>
    <table>
      <tr><td>${t('came')}</td><td>${r.arrived}</td></tr>
      <tr><td>${t('happy')}</td><td class="ok">${r.happy}</td></tr>
      <tr><td>${t('unhappy')}</td><td class="${r.unhappy ? 'ko' : ''}">${r.unhappy}</td></tr>
      ${r.turned ? `<tr><td>${t('turned')}</td><td class="ko">${t('turnedCost', r.turned, num(r.turned * (catalog.inn.turned_away || 0), 2))}</td></tr>` : ''}
      <tr><td>${t('served')}</td><td>${r.served}</td></tr>
      ${r.refused ? `<tr><td>${t('cutOff')}</td><td>${r.refused}</td></tr>` : ''}
      <tr><td>${t('waste')}</td><td>${num(r.waste, 0)}</td></tr>
      ${r.spoiled.length ? `<tr><td>${t('spoiledLots')}</td><td class="ko">${esc(r.spoiled.map((i) => plain(N('ingredient', i))).join(', '))}</td></tr>` : ''}
    </table>
    ${r.purchases > r.takings ? `<p class="small">${(r.night || 1) <= 1 ? t('firstDayNote') : t('stockNote')}</p>` : ''}
    ${top ? `<p class="small"><b>${t('topDishes')}:</b> ${esc(top)}</p>` : ''}
    ${r.inspection ? `<p class="${r.inspection.faults.length ? 'ko' : 'ok'}">${esc(t('inspectionDone', r.inspection.faults.length ? t('inspectionFined', r.inspection.faults.length, Math.round(r.inspection.fine)) : t('inspectionClean', num(r.inspection.reputation, 1))))}${r.inspection.faults.length ? ': ' + esc([...new Set(r.inspection.faults.map((f) => t(`faults.${f.fault}`)))].join(', ')) : ''}</p>` : ''}
    <h3>${t('placements')}</h3>${placementLines(r)}`;
}

function showReport(r) {
  // a story still waiting at closing is told first; the report comes when it is closed
  if (stories.atClosing(() => showReport(r))) return;
  const next = nextAdvice();
  modal(`<h2><span class="kana">お会計</span>${t('reportTitle', r.night || S.day - 1)}</h2>${stories.reportHtml()}${reportHtml(r)}
    <p><b>${t('next')}:</b> ${next}</p>
    <div class="actions"><button class="primary" id="mClose">${t('continue')}</button></div>`);
  $('mClose').onclick = closeModal;
  stories.bindReport($('modalCard'));
}

function panelReport(body) {
  body.innerHTML = report ? `<h3>${t('reportTitle', report.night)}</h3>${stories.reportHtml()}${reportHtml(report)}` : `<p class="hint">${t('goal')}: ${t(MODE === 'endless' ? 'goalEndless' : 'goalSeason')}</p>`;
  stories.bindReport(body);
}

function checkSeasonEnd() { /* the engine's `over` event shows the end */ }

function showOver() {
  stopNight();
  // The week's goal (i18n goalSeason): out of debt, reputation 15 or more, the ASL passed.
  const rep = game.global(catalog.inn.reputation);
  const win = game.money >= 0 && rep >= 15 && aslPassed !== false;
  modal(`<h2><span class="kana">名残</span>${t('overTitle')}</h2>
    <p>${win ? t('overWin') : t('overLose')}</p>
    <table><tr><td>${t('money')}</td><td>${euro(Math.round(game.money))}</td></tr>
    <tr><td>${t('reputation')}</td><td>${num(rep, 1)}</td></tr>
    <tr><td>${t('regulars')}</td><td>${num(game.global('Regulars'), 1)}</td></tr>
    <tr><td>${t('happy')}</td><td>${S.stats.happy}</td></tr><tr><td>${t('unhappy')}</td><td>${S.stats.angry}</td></tr></table>
    <div class="actions"><a class="primary" style="text-align:center;text-decoration:none" href="?mode=endless">${t('overEndless')}</a>
    <button class="btn" id="mAgain">${t('newGame')}</button><button class="btn" id="mLook">${t('overLook')}</button></div>`);
  $('mAgain').onclick = () => { closeModal(); restart(); };
  $('mLook').onclick = closeModal;
}

// ---------- the guide ----------

const GUIDE = ['buy', 'place', 'menu', 'open', 'night'];

function startGuide() {
  guideStep = 'welcome';
  modal(`<h2><span class="kana">いらっしゃいませ</span>Nagori</h2>
    <p>${getLang() === 'en'
      ? 'Emi Zanardi has taken over a narrow shop on Via del Pratello in Bologna and opened <b>Nagori</b>, an [[izakaya]] that stays open after midnight. Eight seats at the counter, a small kitchen behind it. You run it: build and arrange it in the afternoon, choose the menu and prices, buy from the suppliers, hire the crew, and open the doors at 23:30.'
      : 'Emi Zanardi ha preso un locale stretto in via del Pratello a Bologna e ha aperto <b>Nagori</b>, un [[izakaya]] aperto dopo mezzanotte. Otto posti al banco, una piccola cucina dietro. Lo gestisci tu: di pomeriggio costruisci e disponi, scegli menù e prezzi, compri dai fornitori, assumi, e alle 23:30 apri.'}</p>
    <p><b>${t('goal')}:</b> ${t(MODE === 'endless' ? 'goalEndless' : 'goalSeason')}</p>
    <p class="small">${getLang() === 'en' ? 'Where things stand matters: near the kitchen food comes hot, next to the fryer it is too hot, a lantern at the door draws passers-by. While you place something you see what it would change before you confirm.' : 'Dove metti le cose conta: vicino alla cucina il cibo arriva caldo, accanto alla friggitrice fa troppo caldo, una lanterna sulla porta attira i passanti. Mentre metti qualcosa vedi cosa cambierebbe prima di confermare.'}</p>
    <div class="actions"><button class="primary" id="mStart">${t('continue')}</button></div>`.replace(/\[\[(\w+)\]\]/g, (m) => rich(m)));
  $('mStart').onclick = () => { closeModal(); guideStep = 'buy'; render(); };
}

function skipGuide() {
  guideStep = null;
  render();
}

function guideCheck(command, events) {
  if (!guideStep) return;
  const done = {
    buy: () => events.some((e) => e.type === 'bought'),
    place: () => S.units.some((u) => u.unit === 'lantern'),
    menu: () => command.do === 'tab' && command.tab === 'menu',
    open: () => !S.build,
    night: () => S.build,
  }[guideStep];
  if (done?.()) {
    const i = GUIDE.indexOf(guideStep);
    guideStep = GUIDE[i + 1] || null;
    if (guideStep === 'menu' && tab === 'menu') guideStep = 'open';
    renderGuide();
  }
}

function guideTargets() {
  switch (guideStep) {
    case 'buy': return tab === 'supply' ? ['shopping'] : ['tab-supply'];
    case 'place': {
      if (tab !== 'shop') return ['tab-shop'];
      const portico = S.cells.some((c) => c.room === 'portico' && c.x === 3 && c.y === 0);
      if (!portico) return tool?.kind === 'dig' ? [] : ['dig-portico'];
      return tool?.kind === 'build' && tool.unit === 'lantern' ? [] : ['build-lantern'];
    }
    case 'menu': return ['tab-menu'];
    case 'open': return ['openDoors'];
    default: return [];
  }
}

function guideWants(id) { return guideTargets().includes(id); }

const TOUCH = matchMedia('(pointer: coarse)').matches;

function guideText() {
  // during the night, once the guided steps are past the opening, the stories may have something to point at
  // (at night, whatever step the guided afternoon is at: nothing of the afternoon can be done then)
  const story = !S.build || !guideStep ? stories.guideLine() : null;
  if (story) return story;
  const en = getLang() === 'en';
  const tap = (s) => (TOUCH ? s.replace(/hover/g, 'tap').replace(/Click to place it/g, 'Tap again to place it').replace(/click the/g, 'tap the').replace(/passa sopra/g, 'tocca').replace(/Clicca per metterla/g, 'Tocca di nuovo per metterla').replace(/clicca la/g, 'tocca la').replace(/Clicca un ospite/g, 'Tocca un ospite').replace(/Click a guest/g, 'Tap a guest') : s);
  return tap(guideText0(en));
}

function guideText0(en) {
  switch (guideStep) {
    case 'buy': return en ? 'Buy ingredients: open <b>Suppliers</b> and press <b>Suggested shopping</b> (the menu needs chicken, fish, tofu, rice, sake, tea…).' : 'Compra gli ingredienti: apri <b>Fornitori</b> e premi <b>Spesa consigliata</b> (il menù vuole pollo, pesce, tofu, riso, sakè, tè…).';
    case 'place': {
      const portico = S.cells.some((c) => c.room === 'portico' && c.x === 3 && c.y === 0);
      return portico
        ? (en ? 'Draw passers-by: pick <b>Red lantern</b> and hover the free spot under the portico, left of the doorway (outside, under the arcade): the <b>Preview</b> shows more guests a night. Click to place it.' : 'Attira i passanti: scegli <b>Lanterna rossa</b> e passa sopra il posto libero sotto il portico, a sinistra dell\'ingresso (fuori, sotto l\'arcata): l\'<b>Anteprima</b> mostra più ospiti a notte. Clicca per metterla.')
        : (en ? 'Draw passers-by: in <b>Shop</b>, pick <b>Under the portico</b> and click the glowing square left of the door to add a spot outside.' : 'Attira i passanti: in <b>Locale</b> scegli <b>Sotto il portico</b> e clicca la casella illuminata a sinistra della porta per aggiungere un posto fuori.');
    }
    case 'menu': return en ? 'Look at the <b>Menu</b>: every dish, its price and what it needs. (Optional.)' : 'Dai un\'occhiata al <b>Menù</b>: ogni piatto, il prezzo e cosa serve. (Facoltativo.)';
    case 'open': return en ? 'Ready: press <b>Open: hang the noren</b>. The night runs by itself; you watch, and learn.' : 'Pronti: premi <b>Apri: alza il noren</b>. La notte va da sola; tu guardi e impari.';
    case 'night': return en ? 'Open until 3:00. Click a guest to see what they want; ▶▶ goes faster. Unhappy guests show where the shop needs work.' : 'Aperto fino alle 3:00. Clicca un ospite per vedere cosa vuole; ▶▶ va più veloce. Gli scontenti dicono dove il locale va sistemato.';
    default: return nextAdvice();
  }
}

/** What to do next, from the state of the shop (the guide line when no guided step is on). */
function nextAdvice() {
  const en = getLang() === 'en';
  if (!S.build) return en ? 'Service is on: watch the guests, click one to see what they want; nothing can be moved until closing.' : 'Servizio in corso: guarda gli ospiti, cliccane uno per vedere cosa vuole; fino alla chiusura non si sposta niente.';
  const low = Object.entries(DISH_NEEDS).flatMap(([, n]) => n).filter((i, k, a) => a.indexOf(i) === k && stockOf(S, i) < 2);
  if (low.length > 3) return en ? 'The stock is low: open <b>Suppliers</b> and press <b>Suggested shopping</b>.' : 'La dispensa è vuota: apri <b>Fornitori</b> e premi <b>Spesa consigliata</b>.';
  const spoiled = S.shop.lots.filter((l) => l.spoiled).length;
  if (spoiled) return en ? `Throw away the spoiled stock in <b>Suppliers</b> (${spoiled}): the ASL fines it.` : `Butta la merce guasta in <b>Fornitori</b> (${spoiled}): l'ASL la multa.`;
  const tired = (S.shop.crew || []).find((m) => m.tired > 65);
  if (tired) return en ? `${esc(tired.name)} is worn out: hire help or give a night off in <b>Staff</b>.` : `${esc(tired.name)} è stanca morta: assumi qualcuno o dalle una notte libera in <b>Personale</b>.`;
  const seats = S.units.reduce((s, u) => s + (catalog.units.find((k) => k.id === u.unit)?.seats || 0), 0) - 4; // toilet and ashtray
  // A full house night after night: guests turned away at the door.
  const turned = turnedNights.slice(-2);
  if (turned.length === 2 && turned.every((n) => n >= 3)) {
    const n = turned[1];
    return en ? `${n} guests were turned away at the door last night, every seat taken: add seats. In <b>Shop</b>, a <b>Table room</b> with tables, a window counter, or the <b>Zashiki</b>.` : `Ieri sera ${n} ospiti sono stati rimandati alla porta, tutto pieno: servono posti. In <b>Locale</b>, una <b>Sala tavoli</b> con dei tavoli, un banco alla vetrina o lo <b>Zashiki</b>.`;
  }
  if (seats <= 8 && game.money > 900) return en ? 'Grow: in <b>Shop</b>, add a <b>Table room</b> beside the counter and put tables in it; watch the preview.' : 'Cresci: in <b>Locale</b> aggiungi una <b>Sala tavoli</b> accanto al banco e mettici dei tavoli; guarda l\'anteprima.';
  const crew = (S.shop.crew || []).length;
  if (crew < 2 && seats > 8) return en ? 'More seats need more hands: hire a server in <b>Staff</b>.' : 'Più posti vogliono più mani: assumi un cameriere in <b>Personale</b>.';
  return en ? 'Arrange the shop (move things, try the preview), check stock and menu, then <b>Open</b>.' : 'Sistema il locale (sposta, prova l\'anteprima), controlla dispensa e menù, poi <b>Apri</b>.';
}

function renderGuide() {
  $('guideTag').textContent = t('now');
  $('guideText').innerHTML = `${guideText()}<span class="goal">${t(MODE === 'endless' ? 'goalShortEndless' : 'goalShort')}</span>`;
  $('guideSkip').hidden = !guideStep;
  $('guideSkip').textContent = t('tutorialSkip');
  document.querySelectorAll('.pulse').forEach((el) => el.classList.remove('pulse'));
  for (const id of guideTargets()) document.getElementById(id)?.classList.add('pulse');
}

// ---------- tools and the 3D input ----------

function setTool(tl) {
  tool = tl;
  hover = null;
  if (tl?.kind === 'build') {
    // Show the layer the piece is about: the street front for the door's decor, noise for screens…
    const l = { lantern: 'Curb', noren: 'Curb', menuboard: 'Curb', window_seat: 'Curb', standtable: 'Curb', ashtray: 'Smoke', screen: 'Noise', table4: 'Noise', fryer: 'Heat', grill: 'Smoke', hood: 'Smoke', odenpot: 'Heat', plant: 'Appeal', andon: 'Appeal', shelf: 'Appeal', fridge: 'Heat', coldroom: 'Heat' }[tl.unit];
    if (l && options.placement) setLayer(l);
  }
  if (tab === 'shop') renderPanel();
  renderPreview();
  showHints();
}

const WALLS = new Set(['wall', 'door', 'unwall']);

function showHints() {
  if (!view) return;
  if (!tool || !S.build) { view.showHints([]); return; }
  const z = view.level;
  const dug = new Map(S.cells.map((c) => [`${c.x},${c.y},${c.z}`, c]));
  const used = new Set(S.units.map((u) => `${u.x},${u.y},${u.z}`));
  const [w, h] = S.grid;
  const out = [];
  if (WALLS.has(tool.kind)) {
    const walls = new Map(S.walls.map((x) => [`${x.x},${x.y},${x.z},${x.side}`, x]));
    const edges = [];
    for (const c of S.cells) {
      if (c.z !== z) continue;
      for (const [side, dx, dy] of [['e', 1, 0], ['s', 0, 1]]) {
        if (!dug.has(`${c.x + dx},${c.y + dy},${z}`)) continue;
        const x = walls.get(`${c.x},${c.y},${z},${side}`);
        if (tool.kind === 'unwall' ? !!x : !x || x.door !== (tool.kind === 'door')) edges.push([c.x, c.y, side]);
      }
    }
    view.showEdgeHints(edges, tool.kind === 'unwall' ? 0xff8a65 : 0xfff3b0);
    return;
  }
  if (tool.kind === 'dig') {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (dug.has(`${x},${y},${z}`)) continue;
      // Next to a room on this floor, or where stairs from the floor below come out.
      if (view.landings.has(`${x},${y},${z}`) || [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => dug.has(`${x + dx},${y + dy},${z}`))) out.push([x, y]);
    }
  } else if (tool.kind === 'build' || (tool.kind === 'move' && tool.from)) {
    const id = tool.kind === 'build' ? tool.unit : S.units.find((u) => u.x === tool.from[0] && u.y === tool.from[1] && u.z === tool.from[2])?.unit;
    const u = catalog.units.find((k) => k.id === id);
    for (const c of S.cells) {
      if (c.z !== z || used.has(`${c.x},${c.y},${c.z}`)) continue;
      if (!u.rooms.length || u.rooms.includes(c.room)) out.push([c.x, c.y]);
    }
  } else {
    for (const u of S.units) if (u.z === z) out.push([u.x, u.y, tool.kind === 'move' ? 0x8fd3ff : undefined]);
  }
  view.showHints(out, tool.kind === 'sell' ? 0xff8a65 : tool.kind === 'turn' ? 0x8fd3ff : 0xfff3b0);
}

function setLayer(l) {
  layer = l;
  document.querySelectorAll('#layers button[data-layer]').forEach((b) => b.classList.toggle('on', (b.dataset.layer || null) === (layer || null)));
  const lg = document.getElementById('legend');
  if (lg) lg.hidden = !layer;
  showLayer();
}

function renderLayers() {
  const ids = catalog.layers.map((l) => l.id);
  $('layers').innerHTML = `<span>${t('layerHint')}</span><button data-layer="" class="${layer ? '' : 'on'}">${t('layerRooms')}</button>` +
    ids.map((id) => {
      const c = catalog.layers.find((l) => l.id === id)?.colour || '#888';
      return `<button data-layer="${id}" class="${layer === id ? 'on' : ''}"><span class="sw" style="background:${c}"></span>${t(`layers.${id}`)}</button>`;
    }).join('') + `<span id="legend" ${layer ? '' : 'hidden'}>${t('layerLegend')}</span><span id="floors" hidden></span>`;
  $('layers').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.level !== undefined) setLevel(+b.dataset.level); else setLayer(b.dataset.layer || null);
  };
}

// ---------- floors (endless: the floor above) ----------

/** The floor shown, and built on: the ground floor or, in endless, the one above the stairs. */
function setLevel(z) {
  const levels = S?.grid?.[2] || 1;
  z = Math.max(0, Math.min(levels - 1, z));
  if (z !== view.level) {
    view.setLevel(z);
    hover = null;
    view.setHover(null);
  }
  renderFloors();
  showHints();
  renderPreview();
  if (layer) showLayer();
}

function renderFloors() {
  const el = $('floors');
  if (!el || !S) return;
  // Only once there are stairs to go up (endless): before that there is nothing to see above.
  const stairs = S.units.some((u) => catalog.units.find((k) => k.id === u.unit)?.stairs);
  const levels = stairs || view.level > 0 ? S.grid?.[2] || 1 : 1;
  el.hidden = levels <= 1;
  const key = levels <= 1 ? '' : `${levels}|${view.level}|${getLang()}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = levels <= 1 ? '' : [...Array(levels)].map((_, z) => `<button data-level="${z}" id="floor-${z}" class="${view.level === z ? 'on' : ''}">${t(z ? 'floorUp' : 'floorGround')}</button>`).join('');
}

function setupInput() {
  renderLayers();
  const canvas = $('scene');
  const pointers = new Map();
  let drag = null;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY, moved: 0, button: e.button, pinch: null };
    // On touch, a tap also previews (there is no hover).
    if (e.pointerType !== 'mouse') updateHover(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) { updateHover(e); showTip(e); return; }
    $('tip').hidden = true;
    const prev = pointers.get(e.pointerId);
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      if (drag.pinch) { view.zoom(drag.pinch.dist / dist); view.turn(ang - drag.pinch.ang); }
      drag.pinch = { dist, ang };
    } else if (drag.button === 2 || e.shiftKey) view.turn(-dx * 0.006, dy * 0.004);
    else view.pan(dx, dy);
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (drag && pointers.size === 0) {
      if (drag.moved < 8 && drag.button === 0) click(e.clientX, e.clientY, e.pointerType !== 'mouse');
      drag = null;
    }
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { $('tip').hidden = true; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.zoom(e.deltaY > 0 ? 1.1 : 0.9); }, { passive: false });
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === ' ' && !S.build) { e.preventDefault(); setSpeed(speed ? 0 : 1); }
    if (e.key === 'Escape') { setTool(null); $('menu').hidden = true; closeModal(); }
    if ((e.key === 'r' || e.key === 'R') && S.build) setTool(tool?.kind === 'turn' ? null : { kind: 'turn' });
    if (e.key === 'q') view.turn(0.15);
    if (e.key === 'e') view.turn(-0.15);
    if (e.key === 'PageUp') setLevel(view.level + 1);
    if (e.key === 'PageDown') setLevel(view.level - 1);
  });
}

function updateHover(e) {
  if (!tool || !S?.build) { view.setHover(null); return; }
  let at = null;
  if (WALLS.has(tool.kind)) { at = view.pickEdge(e.clientX, e.clientY); view.setHoverEdge(at); } else {
    const c = view.pickCell(e.clientX, e.clientY);
    view.setHover(c);
    at = c;
  }
  const key = JSON.stringify(at);
  if (key !== JSON.stringify(hover)) {
    hover = at;
    renderPreview();
  }
}

let lastTap = null;
function click(x, y, touch) {
  if (!S.build) {
    const who = view.pickPerson(x, y);
    if (who?.staff !== undefined) selectStaff(who.staff);
    else if (who?.guest !== undefined) select(who.guest);
    return;
  }
  if (!tool) return;
  const z = view.level;
  let at;
  if (WALLS.has(tool.kind)) at = view.pickEdge(x, y); else at = view.pickCell(x, y);
  if (!at) return;
  // On touch the first tap previews, a second tap on the same place confirms.
  if (touch && options.preview && JSON.stringify(at) !== JSON.stringify(lastTap) && !(tool.kind === 'move' && !tool.from)) {
    lastTap = at;
    hover = at;
    renderPreview();
    toast(getLang() === 'en' ? 'Tap again to confirm' : 'Tocca di nuovo per confermare');
    return;
  }
  lastTap = null;
  if (tool.kind === 'move' && !tool.from) {
    if (S.units.some((u) => u.x === at[0] && u.y === at[1] && u.z === z)) { tool = { kind: 'move', from: [at[0], at[1], z] }; showHints(); renderPanel(); renderPreview(); }
    return;
  }
  const cmd = toolCommand(at);
  if (!cmd) return;
  if (send(cmd)) {
    if (tool?.kind === 'move') tool = { kind: 'move', from: null };
    hover = null;
    showHints();
    renderPreview();
  }
}

function showTip(e) {
  const tip = $('tip');
  const cell = S && view.pickCell(e.clientX, e.clientY);
  const u = cell && S.units.find((x) => x.x === cell[0] && x.y === cell[1] && x.z === view.level);
  const c = !u && cell && S.cells.find((x) => x.x === cell[0] && x.y === cell[1] && x.z === view.level);
  if (!u && !c) { tip.hidden = true; return; }
  if (u) {
    const combos = (u.combos || []).map((id) => {
      const bad = (catalog.combos.find((k) => k.id === id)?.mood || 0) < 0;
      return `<div class="${bad ? 'bad' : 'on'}">${bad ? '✖' : '✦'} ${rich(N('combo', id))}</div>`;
    }).join('');
    tip.innerHTML = `<b>${rich(N('unit', u.unit))}</b>${combos}`;
  } else {
    const cells = S.build ? baseForecast().cells : S.cells;
    const cc = cells.find((x) => x.x === c.x && x.y === c.y && x.z === c.z) || c;
    const vals = layer ? ` · ${t(`layers.${layer}`)} ${num(cc.maps[S.layers.indexOf(layer)] || 0, 1)}` : '';
    tip.innerHTML = `<b>${rich(N('room', c.room))}</b>${vals}`;
  }
  tip.style.left = `${e.clientX + 14}px`;
  tip.style.top = `${e.clientY + 14}px`;
  tip.hidden = false;
}

// ---------- menu, modals, help, glossary, options, credits ----------

function renderMenu() {
  const other = new URL(location.href);
  other.searchParams.delete('seed');
  if (MODE === 'endless') other.searchParams.delete('mode'); else other.searchParams.set('mode', 'endless');
  $('menu').innerHTML = `
    <button id="mNew">${t('newGame')}</button>
    <button id="mMode">${MODE === 'endless' ? t('season') : t('endless')}</button>
    <button id="mOpts">${t('options')}</button>
    <button id="mVaried">${t(view.varied ? 'variedOn' : 'variedOff')}</button>
    <button id="mCrew">${t(view.showStaff ? 'crewOn' : 'crewOff')}</button>
    <button id="mLang">${t('language')}</button>
    <button id="mGloss">${t('glossary')}</button>
    <button id="mAch" ${achievements ? '' : 'hidden'}>${t('achievements')}</button>
    <button id="mFoundry">${t('foundry')}</button>
    <button id="mSave">${t('saveDownload')}</button>
    <button id="mLoad">${t('saveUpload')}</button>
    <button id="mCred">${t('credits')}</button>`;
  $('mNew').onclick = () => { $('menu').hidden = true; if (confirm(t('confirmNew'))) restart(); };
  $('mMode').onclick = () => { location.href = other.href; };
  $('mOpts').onclick = () => { $('menu').hidden = true; showOptions(); };
  $('mVaried').onclick = () => {
    view.setVariety(!view.varied);
    try { localStorage.setItem(VARIED_KEY, view.varied ? 'on' : 'off'); } catch { /* not kept */ }
    $('mVaried').textContent = t(view.varied ? 'variedOn' : 'variedOff');
  };
  $('mCrew').onclick = () => {
    view.setStaff(!view.showStaff);
    try { localStorage.setItem(CREW_KEY, view.showStaff ? 'on' : 'off'); } catch { /* not kept */ }
    $('mCrew').textContent = t(view.showStaff ? 'crewOn' : 'crewOff');
    if (!view.showStaff) selectedStaff = null;
    renderGuestCard();
  };
  $('mLang').onclick = () => { setLang(getLang() === 'it' ? 'en' : 'it'); location.reload(); };
  $('mGloss').onclick = () => { $('menu').hidden = true; showGlossary(); };
  $('mAch').onclick = () => { $('menu').hidden = true; achievements?.toggle(); };
  $('mSave').onclick = () => {
    $('menu').hidden = true;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ v: 1, options, ...game.save() })], { type: 'application/json' }));
    a.download = `nagori-${MODE}-${game.save().seed}.json`;
    a.click();
  };
  $('mFoundry').onclick = () => { $('menu').hidden = true; showFoundry(view.level || 0); };
  $('mLoad').onclick = () => { $('menu').hidden = true; $('loadFile').click(); };
  $('mCred').onclick = () => { $('menu').hidden = true; showCredits(); };
}

// ---------- Export to Foundry: a floor of the shop as a Foundry VTT scene ----------
// vendor/openinn/foundry.js makes the scene (format ofm-scene/1, for the FantasyMaps Map Canvas
// module); only the models game/look.inn gives an open licence go in its 3d block. Foundry fetches
// them from model-base (the public site), wherever the game is played.

let foundryLook = null;

async function showFoundry(level) {
  if (!foundryLook) {
    try { foundryLook = exportLook(await (await fetch('game/look.inn')).text()); } catch { foundryLook = {}; }
  }
  const floors = [...new Set(S.cells.map((c) => c.z ?? 0))].sort((a, b) => a - b);
  if (!floors.includes(level)) level = floors[0] ?? 0;
  const cat = { ...catalog, look: { ...catalog.look, ...foundryLook } };
  const u = new URL(location.href);
  u.searchParams.set('seed', game.save().seed);
  let scene;
  try {
    scene = toFoundryScene(S, cat, { level, link: u.href, base: foundryLook['model-base'] || new URL('.', location.href).href });
  } catch (e) {
    console.warn('foundry:', e);
    toast(t('foundryNothing'));
    return;
  }
  const n = sceneSummary(scene);
  const pick = floors.length > 1
    ? `<div class="opt"><label for="fLevel">${t('foundryLevel')}</label><select id="fLevel">${floors.map((z) => `<option value="${z}"${z === level ? ' selected' : ''}>${t(z ? 'floorUp' : 'floorGround')}</option>`).join('')}</select></div>`
    : '';
  modal(`<h2>${t('foundryTitle')}</h2><p class="hint">${t('foundryIntro')}</p>${pick}
    <p class="small" id="fSummary">${t('foundrySummary', n.size, n.walls, n.doors, n.lights, scene['3d']?.models.length ?? 0)}</p>
    <textarea id="fCode" rows="3" readonly aria-label="${t('foundryCode')}">…</textarea>
    <div class="actions"><button class="primary" id="fFile">${t('foundryFile')}</button><button class="btn" id="fCopy">${t('foundryCopy')}</button></div>
    <p class="hint">${t('foundryHow')}</p>
    <div class="actions"><button class="btn" id="mClose">${t('close')}</button></div>`);
  $('mClose').onclick = closeModal;
  if ($('fLevel')) $('fLevel').onchange = (e) => showFoundry(+e.target.value);
  $('fFile').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([sceneFile(scene)], { type: 'application/json' }));
    a.download = sceneFileName(scene);
    a.click();
  };
  $('fCopy').onclick = async () => {
    try { await navigator.clipboard.writeText($('fCode').value); toast(t('foundryCopied')); } catch { $('fCode').select(); toast(t('foundrySelect')); }
  };
  $('fCode').value = await sceneCode(scene);
}

function modal(html) {
  $('modalCard').innerHTML = html;
  $('modal').hidden = false;
}

function closeModal() {
  $('modal').hidden = true;
  achievements?.flush();
  if (guideStep === 'welcome') { guideStep = 'buy'; render(); }
}

async function showHelp() {
  let html = '';
  try { html = await (await fetch(`help-${getLang()}.html`)).text(); } catch { html = ''; }
  modal(`${html.replace(/\[\[(\w+)\]\]/g, (m) => rich(m))}<div class="actions"><button class="primary" id="mClose">${t('close')}</button></div>`);
  $('mClose').onclick = closeModal;
}

function showGlossary(focus) {
  const terms = Object.entries(glossary).sort((a, b) => a[1].romaji.localeCompare(b[1].romaji));
  modal(`<h2><span class="kana">語</span>${t('glossary')}</h2><dl class="gloss">${terms.map(([id, g]) => `<dt id="g-${id}">${esc(g.romaji)}<span>${esc(g.kana)}</span> · ${esc(g[getLang()])}</dt><dd>${esc(g.note?.[getLang()] || '')}</dd>`).join('')}</dl>
    <div class="actions"><button class="primary" id="mClose">${t('close')}</button></div>`);
  $('mClose').onclick = closeModal;
  if (focus) document.getElementById(`g-${focus}`)?.scrollIntoView({ block: 'center' });
}

function showOptions() {
  let draft = { ...options };
  let sdraft = stories.options();
  const draw = () => {
    modal(`<h2>${t('optionsTitle')}</h2><p class="hint">${t('optionsHint')}</p>
      <div class="actions" style="margin:0 0 8px">${['normal', 'relaxed', 'sandbox'].map((p) => `<button class="btn" data-preset="${p}">${t(`preset${p[0].toUpperCase()}${p.slice(1)}`)}</button>`).join('')}</div>
      ${Object.keys(OPTIONS).map((k) => `<div class="opt"><label for="o-${k}">${t(`opt.${k}`)}</label><input type="checkbox" class="toggle" id="o-${k}" data-opt="${k}" ${draft[k] ? 'checked' : ''}></div>`).join('')}
      <div class="actions"><button class="primary" id="mApply">${t('apply')}</button><button class="btn" id="mClose">${t('close')}</button></div>
      ${stories.optionsHtml(sdraft)}
      <div class="actions"><button class="primary" id="mStories">${t('apply')}</button></div>`);
    $('modalCard').onchange = (e) => {
      const c = e.target.closest('[data-opt]');
      if (c) draft[c.dataset.opt] = c.checked;
      const s = e.target.closest('[data-sopt]');
      if (s) { sdraft[s.dataset.sopt] = s.checked; draw(); }
    };
    $('modalCard').onclick = (e) => {
      const p = e.target.closest('[data-preset]');
      if (p) { draft = { ...withPreset(p.dataset.preset), guide: draft.guide, preview: draft.preview }; draw(); }
      const sp = e.target.closest('[data-spreset]');
      if (sp) { sdraft = stories.storyPreset(sp.dataset.spreset); draw(); }
    };
    // the stories' settings change at once, without starting over
    $('mStories').onclick = () => { stories.setOptions(sdraft); save(); closeModal(); render(); };
    $('mApply').onclick = () => { closeModal(); restart(draft); };
    $('mClose').onclick = closeModal;
  };
  draw();
}

function showCredits() {
  const packs = artPacks();
  const en = getLang() === 'en';
  modal(`<h2>${t('credits')}</h2>
    <p>${en ? 'Nagori is a management version of <i>Izakaya di mezzanotte</i>, on the <a href="https://github.com/sirmmo/openinn">OpenInn</a> engine (GPL-3.0-or-later) and <a href="https://crates.io/crates/glassbox">GlassBox</a> rules. Code: GPL-3.0-or-later. Characters and places are invented; Via del Pratello, the Mercato delle Erbe and the porticoes are real places of Bologna.' : 'Nagori è la versione gestionale di <i>Izakaya di mezzanotte</i>, sul motore <a href="https://github.com/sirmmo/openinn">OpenInn</a> (GPL-3.0-or-later) e regole <a href="https://crates.io/crates/glassbox">GlassBox</a>. Codice: GPL-3.0-or-later. Personaggi e locale sono inventati; via del Pratello, il Mercato delle Erbe e i portici sono luoghi veri di Bologna.'}</p>
    <p>${en ? 'The stories (Ottavio, Midori, Bruno, Rosaria, their notes and scenes) are the writing of <i>Izakaya di mezzanotte</i>, © Marco Montanari, all rights reserved, run by the story layer of <a href="https://github.com/sirmmo/openizakaya">OpenIzakaya</a> (GPL-3.0-or-later).' : 'Le storie (Ottavio, Midori, Bruno, Rosaria, i loro appunti e le loro scene) sono la scrittura di <i>Izakaya di mezzanotte</i>, © Marco Montanari, tutti i diritti riservati, sul livello delle storie di <a href="https://github.com/sirmmo/openizakaya">OpenIzakaya</a> (GPL-3.0-or-later).'}</p>
    <h3>${en ? '3D models' : 'Modelli 3D'}</h3>
    <ul><li>3D models by vinish.dev (<a href="https://vinish.dev/free-3d-models/">https://vinish.dev/free-3d-models/</a>), CC BY 4.0: counter, stools, grill, fryer, oden pot, cold board, fridge, sink, hood, low table and floor chairs, folding screen, paper lamp, shoe cabinet, kept-bottle shelf, cookware, yakitori.</li>
    <li>Kenney (<a href="https://kenney.nl">kenney.nl</a>), CC0: Furniture Kit (tables, chairs, walls, toilet, plants, stairs, cold room), Food Kit, Mini Characters (the guests).</li>
    <li>${en ? 'Red lantern, noren, menu board, tatami and floors: made for this game, CC0.' : 'Lanterna rossa, noren, lavagna, tatami e pavimenti: fatti per questo gioco, CC0.'}</li></ul>
    <h3>${en ? 'Interface art' : 'Grafica dell\'interfaccia'}</h3>
    <ul>${packs.length ? packs.map((p) => `<li>${esc(p.name)}, ${esc(p.author)} (${en ? 'used under its licence, not redistributable' : 'usato secondo la sua licenza, non ridistribuibile'})</li>`).join('') : `<li>${en ? 'Portraits and icons: stand-ins drawn by the game.' : 'Ritratti e icone: segnaposto disegnati dal gioco.'}</li>`}</ul>
    <h3>${en ? 'Other' : 'Altro'}</h3>
    <ul><li>three.js (MIT); openachievements (MIT/Apache-2.0).</li><li>${en ? 'Fonts' : 'Caratteri'}: Shippori Mincho, Zen Kaku Gothic New (SIL OFL, Google Fonts).</li>
    <li>${en ? 'Japanese words: glossary shared with Izakaya di mezzanotte; to be reviewed by a native speaker.' : 'Parole giapponesi: glossario condiviso con Izakaya di mezzanotte; da far rivedere a un madrelingua.'}</li></ul>
    <div class="actions"><button class="primary" id="mClose">${t('close')}</button></div>`);
  $('mClose').onclick = closeModal;
}

boot().catch((e) => {
  console.error(e);
  $('loadsub').textContent = `Errore: ${e.message}`;
});
