// Nagori's stories on the page: the regulars of Izakaya di mezzanotte in the shop OpenInn runs.
// What the story layer (vendor/openizakaya/hosts/) knows becomes what the player sees and does:
// a name over each regular; an "Overheard" bubble over two neighbours who are talking (listening
// costs attention); a 話 over a regular who brought a story tonight (read when it is quiet: pause
// and click them, at closing, or in the morning report); the Notebook tab (notes, joins, the
// regulars' stages and stories); questions and gestures on the guest card (a gesture is a dish on
// the house: an OpenInn `treat`). Every part can be switched off (Options → Stories); with the
// stories off nothing here touches the game.

import { loadStories, storyHost, storyApply, defaultStoryOptions, STORY_OPTIONS, storyPreset, storyPresetOf, storyRules } from './stories-core.js';
import { Runner } from '../vendor/openizakaya/engine/story.js';
import { checkStoryLog } from '../vendor/openizakaya/hosts/layer.js';
import { cellCenter, CELL } from '../vendor/openinn/view.js';
import { st } from './stories-i18n.js';
import { getLang } from './i18n.js';

let ctx = null; // the page's: game(), view, S(), speed(), setSpeed(n), render(), toast(s), portrait(k, n), esc, save(), serviceName(id), select(id), glossary(term)
let C = null; // the module
let UI = {}; // the module's words (stages, outcomes)
let H = null; // the layer on the game
let opts = defaultStoryOptions();
let playing = null; // the scene being read
let resume = 0; // the speed to go back to when the scene is closed
const queue = []; // scenes the layer asked to play (a gesture's) while another was open
let seenOverheard = false;

const $ = (id) => document.getElementById(id);
const lang = () => getLang();
const txt = (o) => (o ? o[lang()] ?? o.it ?? o.en ?? '' : '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Text of the writing: [[word]] and [[word|shown]] glossed from the module's glossary. */
export function richS(s) {
  return esc(s).replace(/\[\[([\w]+)(?:\|([^\]]+))?\]\]/g, (_, id, shown) => {
    const g = C?.glossary?.[id];
    if (!g) return shown || id;
    return `<span class="jp" data-term="${id}" title="${esc(`${g.kana || ''} · ${g[lang()] || ''}`)}">${esc(shown || g.romaji || g.word || id)}</span>`;
  });
}
const uiWord = (key) => txt(UI[key]) || key;
const nameOf = (who) => (who ? txt(C.people[who]?.name) || who : '');
const portraitKey = (who) => {
  if (!who) return null;
  if (who === 'emi') return 'staff/emi';
  if (C.arcs[who]) return `guest/${who}`;
  const kind = Object.entries(C.M.room.walkins).find(([, l]) => l.includes(who))?.[0];
  return kind ? `guest/${kind}` : null;
};

// ---------------------------------------------------------------- start, save

export async function init(pageCtx, { seed, saved = null }) {
  ctx = pageCtx;
  if (!C) {
    const read = async (p) => (await fetch(`stories/${p}`)).json();
    C = await loadStories(read);
    try { UI = await read('data/ui.json'); } catch { UI = {}; }
  }
  opts = { ...defaultStoryOptions(), ...(saved?.settings || {}) };
  let log = null;
  if (saved?.log && saved.log.seed === seed) {
    const ok = checkStoryLog(C, saved.log);
    if (ok.ok) log = saved.log; else console.warn('the stories of this save do not replay:', ok.why, ok.error || '');
  }
  make(seed, log);
  mountDom();
}

function make(seed, log) {
  H = storyHost(C, { seed, look: ctx.game().catalog.look, options: opts, log, turnOf: (s) => ctx.view.units.get(`${s.x},${s.y},${s.z}`)?.obj.rotation.y ?? null });
  queue.length = 0;
  H.layer.feed.length = 0;
}

/** A new game (same settings). */
export function reset(seed) { if (C) make(seed, null); }
export const on = () => !!(C && opts.stories);
export const options = () => ({ ...opts });
export function save() { return C && H ? { settings: opts, log: H.layer.log } : undefined; }
export function setOptions(o) {
  opts = { ...defaultStoryOptions(), ...o };
  H.rules = storyRules(opts);
  if (H.layer.N) H.layer.N.rules = { ...H.layer.N.rules, ...storyRules(opts) };
  if (!opts.stories) { ctx.view.setSeatSlots(null); closeScene(); }
}

// ---------------------------------------------------------------- the game's commands

/** The page's game.apply with the stories: the layer sees every answer and adds what it asks for. */
export function apply(command) {
  const game = ctx.game();
  if (!on()) return game.apply(command);
  const r = storyApply(game, H, command);
  if (r.error) return r;
  if (r.seating) ctx.view.setSeatSlots(r.seating);
  drainFeed();
  return r;
}

function drainFeed() {
  for (const e of H.layer.feed.splice(0)) {
    if (e.type === 'scene') queue.push({ scenes: [e.scene], guest: e.guest, who: e.who, title: nameOf(e.who) });
    if (e.type === 'overheard' && !seenOverheard && opts.overheard && [e.a, e.b].some((g) => C.arcs[H.layer.whoIs(g)])) {
      // the first time ever: what it is (once per browser)
      seenOverheard = true;
      let seen = false;
      try { seen = localStorage.getItem('nagori:overheard-seen') === '1'; localStorage.setItem('nagori:overheard-seen', '1'); } catch { /* private */ }
      if (!seen) ctx.toast(st('firstOverheard'), 9000);
    }
  }
  if (queue.length && !playing) { const q = queue.shift(); playStory(q.scenes, q); }
}

function sendAll(cmds) { for (const c of cmds || []) ctx.send(c, true); }

// ---------------------------------------------------------------- what floats over the shop

function mountDom() {
  if (!$('storyFloat')) {
    const f = document.createElement('div');
    f.id = 'storyFloat';
    document.getElementById('hud').appendChild(f);
    f.addEventListener('click', onFloatClick);
    const m = document.createElement('div');
    m.id = 'story';
    m.className = 'storybox';
    m.hidden = true;
    m.innerHTML = '<div class="card" id="storyCard"></div>';
    document.body.appendChild(m);
    requestAnimationFrame(tickFloat);
  }
}

function headOf(guest) {
  const v = ctx.view.guests.get(guest);
  if (!v) return null;
  const p = v.obj.position.clone();
  p.y += CELL * 0.62;
  return p;
}
function toScreen(p) {
  const q = p.clone().project(ctx.view.camera);
  if (q.z > 1) return null;
  const r = $('scene').getBoundingClientRect();
  return { x: ((q.x + 1) / 2) * r.width + r.left, y: ((1 - q.y) / 2) * r.height + r.top };
}

let floatKey = '';
function tickFloat() {
  requestAnimationFrame(tickFloat);
  const box = $('storyFloat');
  const S = ctx.S();
  if (!box || !S || S.build || !on() || !H.layer.N) { if (box && floatKey) { box.innerHTML = ''; floatKey = ''; } return; }
  const L = H.layer;
  const items = [];
  const busy = new Set();
  if (opts.overheard) {
    for (const o of L.overheard()) {
      const a = headOf(o.a), b = headOf(o.b);
      if (!a || !b) continue;
      busy.add(o.a); busy.add(o.b);
      const s = C.scenes.get(o.conv);
      items.push({ key: `o:${o.conv}`, at: a.add(b).multiplyScalar(0.5).add({ x: 0, y: CELL * 0.18, z: 0 }), html: `<button class="ovh" data-conv="${o.conv}"><b>${st('overheard')}</b><span>${richS(txt(s?.teaser))}</span><small>${esc(nameOf(L.whoIs(o.a)))} · ${esc(nameOf(L.whoIs(o.b)))}${opts.attention ? ` · ${st('attention', L.attention(), C.M.attention)}` : ''}</small><i class="go">${st('listen')} ▸</i></button>` });
    }
  }
  const waiting = new Map(L.stories().filter((s) => s.who).map((s) => [s.who, s]));
  for (const [id, x] of Object.entries(L.N.guests)) {
    if (!x.who || x.left !== null || !C.arcs[x.who] || busy.has(Number(id))) continue;
    const at = headOf(Number(id));
    if (!at) continue;
    const s = waiting.get(x.who);
    items.push({ key: `t:${id}:${s ? s.id : ''}`, at, html: s ? `<button class="stag story" data-story="${s.id}" data-guest="${id}" title="${esc(st('storyRead'))}">${st('storyTag', esc(nameOf(x.who)))} ▸</button>` : `<span class="stag">${esc(nameOf(x.who))}</span>` });
  }
  const key = items.map((i) => i.key).join('|') + lang();
  if (key !== floatKey) {
    box.innerHTML = items.map((i) => `<div class="float" data-k="${i.key}">${i.html}</div>`).join('');
    floatKey = key;
  }
  const els = box.children;
  // kept in the part of the screen the guide line and the panels leave free (on a phone the shop
  // sits right under the guide line)
  const top = ($('guide')?.getBoundingClientRect().bottom || 0) + 4;
  const phone = matchMedia('(max-width: 760px)').matches;
  const bottom = phone ? ($('layers')?.getBoundingClientRect().top || innerHeight) - 4 : innerHeight - 4;
  const placed = []; // boxes already placed this frame: a tag that would overlap one goes above it
  items.forEach((i, k) => {
    const p = toScreen(i.at);
    const el = els[k];
    if (!el) return;
    if (!p) { el.style.display = 'none'; return; }
    el.style.display = '';
    const h = el.offsetHeight || 0, w = el.offsetWidth || 0;
    let y = Math.min(bottom, Math.max(top + h, p.y));
    const x = Math.min(innerWidth - w / 2 - 4, Math.max(w / 2 + 4, p.x));
    for (let n = 0; n < 6; n++) {
      const hit = placed.find((b) => Math.abs(b.x - x) < (b.w + w) / 2 && y > b.y - b.h && y - h < b.y);
      if (!hit) break;
      y = hit.y - hit.h - 2;
    }
    placed.push({ x, y, w, h });
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
  });
}

function onFloatClick(e) {
  const o = e.target.closest('[data-conv]');
  if (o) { listen(o.dataset.conv); return; }
  const s = e.target.closest('[data-story]');
  if (s) openStory(s.dataset.story);
}

// ---------------------------------------------------------------- reading

export function listen(conv) {
  const r = H.act({ type: 'listen', conv });
  if (!r.ok) { ctx.toast(r.why === 'noAttention' ? st('noAttention') : '…'); return; }
  const s = C.scenes.get(conv);
  playStory([r.scene], { overheard: true, title: `${st('overheard')} · ${(s.pair || []).map(nameOf).join(' · ')}` });
  ctx.save();
}

export function openStory(id) {
  const s = H.layer.stories().find((x) => x.id === id);
  if (!s) return;
  const r = H.act({ type: 'open', story: id });
  if (!r.ok) return;
  playStory(r.scenes, { guest: s.guest ?? undefined, who: s.who, title: s.who ? nameOf(s.who) : st('storyIntro') });
}

function ask(join, guest) {
  const r = H.act({ type: 'ask', join });
  if (!r.ok) return;
  const j = C.joins.find((x) => x.id === join);
  playStory([r.scene], { guest, who: j.who, title: nameOf(j.who) });
}

function gesture(join) {
  const r = H.act({ type: 'gesture', join });
  if (!r.ok) return;
  sendAll(r.openinn);
  const j = C.joins.find((x) => x.id === join);
  ctx.toast(st('offered', ctx.serviceName(r.treat.roomItem)));
  ctx.render();
  return j;
}

function joinNotes(join) {
  const r = H.act({ type: 'join', join });
  if (r.ok) { const j = C.joins.find((x) => x.id === join); ctx.toast(st('joined', txt(j.short) || txt(j))); ctx.save(); ctx.render(); }
}

function playStory(scenes, { guest, who, title, overheard = false, closing = false } = {}) {
  if (!scenes.length) return;
  const S = ctx.S();
  if (!playing && !S.build && opts.autoPause && ctx.speed() > 0) { resume = ctx.speed(); ctx.setSpeed(0); }
  playing = { scenes: [...scenes], i: 0, guest, who, title, overheard, closing, notes: [], runner: null, lines: [] };
  startScene();
}

function startScene() {
  const p = playing;
  const scene = C.scenes.get(p.scenes[p.i]);
  const env = H.layer.env();
  p.runner = new Runner(scene, { ...env, flags: { ...env.flags } });
  p.lines = [];
  step();
}

function step() {
  const p = playing;
  const r = p.runner.next();
  if (r.kind === 'end') { endScene(); return; }
  if (r.kind === 'line') { p.lines.push(r.line); draw(null); return; }
  draw(r.options);
}

function endScene() {
  const p = playing;
  const r = p.runner;
  const fin = H.act({ type: 'sceneDone', scene: p.scenes[p.i], notes: r.notes, effects: r.effects, ...(p.guest !== undefined ? { guest: p.guest } : {}), ...(p.who ? { who: p.who } : {}) });
  sendAll(fin.openinn);
  p.notes.push(...r.notes);
  p.i += 1;
  if (p.i < p.scenes.length) { startScene(); return; }
  drawEnd();
  ctx.save();
}

function speaker(l) {
  if (!l.who || l.who === C.M.people.narrator) return '';
  return `<b class="who">${esc(nameOf(l.who))}</b>`;
}

function head() {
  const p = playing;
  const k = portraitKey(p.who);
  const tag = p.closing ? `<span class="kana">${st('atClosing')}</span>` : '';
  const night = !ctx.S().build;
  return `<div class="sh">${k ? '<span data-p></span>' : ''}<div><h3>${tag}${esc(p.title || '')}</h3>${night ? `<small>${opts.autoPause ? st('paused') : st('running')}</small>` : ''}</div></div>`;
}

function draw(choices) {
  const p = playing;
  const lines = p.lines.slice(-4).map((l, i, a) => `<p class="ln ${l.style || ''} ${l.who === C.M.people.narrator ? 'narr' : ''} ${i < a.length - 1 ? 'old' : ''}">${speaker(l)}${richS(txt(l))}</p>`).join('');
  const act = choices
    ? `<div class="choices">${choices.map((o, i) => `<button class="btn" data-choice="${i}">${richS(txt(o))}${o.tag ? `<small>${esc(txt(o.tag))}</small>` : ''}</button>`).join('')}</div>`
    : `<div class="actions"><button class="primary" id="sNext">${st('continue')}</button></div>`;
  card(`${head()}<div class="lines">${lines}</div>${act}`);
  const c = $('storyCard');
  c.onclick = (e) => {
    const b = e.target.closest('[data-choice]');
    if (b && choices) { p.runner.choose(choices[+b.dataset.choice]); step(); return; }
    if (e.target.closest('#sNext')) step();
  };
  $('sNext')?.focus({ preventScroll: true });
}

function drawEnd() {
  const p = playing;
  const notes = [...new Set(p.notes)].map((id) => C.notes.get(id)).filter(Boolean);
  card(`${head()}${notes.length ? `<h4>${st('intoNotebook')}</h4><ul class="notes">${notes.map((n) => `<li>${richS(txt(n))}</li>`).join('')}</ul>` : ''}
    <div class="actions"><button class="primary" id="sDone">${st('done')}</button></div>`);
  $('sDone').onclick = closeScene;
  $('sDone').focus({ preventScroll: true });
}

function card(html) {
  $('story').hidden = false;
  $('storyCard').innerHTML = html;
  const ph = $('storyCard').querySelector('[data-p]');
  if (ph) ph.replaceWith(ctx.portrait(portraitKey(playing.who), 40));
}

/** The report's stories, again (a story read since it was drawn). */
function refreshReports() {
  for (const el of document.querySelectorAll('.storyreport')) {
    const tmp = document.createElement('div');
    tmp.innerHTML = reportHtml();
    const fresh = tmp.firstElementChild;
    if (!fresh) continue;
    el.replaceWith(fresh);
    bindReport(fresh.parentElement);
  }
}

function closeScene() {
  if (!playing) return;
  playing = null;
  $('story').hidden = true;
  refreshReports();
  if (queue.length) { const q = queue.shift(); playStory(q.scenes, q); return; }
  if (afterScene) { const f = afterScene; afterScene = null; f(); }
  if (resume && !ctx.S().build) ctx.setSpeed(resume);
  resume = 0;
  ctx.render();
}
export const reading = () => !!playing;
/** The layer, for the tests (window.__nagori.stories.state()). */
export const state = () => H?.layer;

// ---------------------------------------------------------------- the guest card

export function guestExtra(g) {
  if (!on() || !H.layer.N) return '';
  const L = H.layer;
  const who = L.whoIs(g.id);
  if (!who) return '';
  const p = C.people[who];
  const reg = !!C.arcs[who];
  const parts = [`<div class="storycard"><b>${esc(nameOf(who))}</b> <span class="small">${esc(txt(p.role))}</span>`];
  if (reg) parts.push(`<div class="small">${esc(uiWord(`stage.${L.game.regulars[who]?.stage || C.stages[0]}`))}</div>`);
  const s = L.stories().find((x) => x.who === who);
  if (s) parts.push(`<button class="btn" data-story="${s.id}">話 ${st('storyHear')}</button>`);
  for (const q of L.questions().filter((x) => x.guest === g.id)) {
    const j = C.joins.find((x) => x.id === q.join);
    parts.push(`<button class="btn" data-ask="${q.join}">${st('ask')}: ${richS(txt(j.short) || txt(j))}</button>`);
  }
  for (const k of L.gestures().filter((x) => x.guest === g.id)) {
    parts.push(`<button class="btn" data-gesture="${k.join}">${st('offer', esc(ctx.serviceName(k.roomItem)))}<small>${st('offerHint')}</small></button>`);
  }
  parts.push('</div>');
  return parts.join('');
}

export function bindCard(card, g) {
  card.querySelectorAll('[data-story]').forEach((b) => { b.onclick = () => openStory(b.dataset.story); });
  card.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => ask(b.dataset.ask, g.id); });
  card.querySelectorAll('[data-gesture]').forEach((b) => { b.onclick = () => gesture(b.dataset.gesture); });
}

// ---------------------------------------------------------------- the notebook

export function panel(body) {
  if (!on()) { body.innerHTML = `<p class="hint">${st('storiesOff')}</p>`; return; }
  const L = H.layer;
  const nb = L.notebook();
  const out = [];
  if (L.N && opts.attention) out.push(`<p><b>${st('attention', L.attention(), C.M.attention)}</b><br><span class="hint">${st('attentionTip')}</span></p>`);
  const qs = L.questions(), gs = L.gestures();
  if (qs.length || gs.length) {
    out.push(`<h3>${st('questions')} · ${st('gestures')}</h3>`);
    for (const q of qs) { const j = C.joins.find((x) => x.id === q.join); out.push(`<button class="btn wide" data-ask="${q.join}" data-guest="${q.guest}">${esc(nameOf(q.who))}: ${richS(txt(j.short) || txt(j))}</button>`); }
    for (const k of gs) out.push(`<button class="btn wide" data-gesture="${k.join}">${esc(nameOf(k.who))}: ${st('offer', esc(ctx.serviceName(k.roomItem)))}</button>`);
  }
  const waiting = L.stories();
  if (waiting.length) {
    out.push(`<h3>話 ${st('reportAfter')}</h3>`);
    for (const s of waiting) out.push(`<button class="btn wide" data-story="${s.id}">${esc(s.who ? nameOf(s.who) : st('storyIntro'))} — ${st('storyRead')} ▸</button>`);
  }
  const joinable = L.joinable();
  if (joinable.length) {
    out.push(`<h3>${st('join')}</h3><p class="hint">${st('joinHint')}</p>`);
    for (const j of joinable) out.push(`<div class="joincard"><ul>${j.notes.map((id) => `<li>${richS(txt(C.notes.get(id)))}</li>`).join('')}</ul><button class="primary" data-join="${j.id}">${st('join')}: ${richS(txt(j.short) || txt(j))}</button></div>`);
  }
  out.push(`<h3>${st('notes')}</h3>`);
  if (!nb.notes.length) out.push(`<p class="hint">${st('noNotes')}</p>`);
  const bySubject = new Map();
  for (const id of nb.notes) { const n = C.notes.get(id); if (!n) continue; const k = n.subject || ''; bySubject.set(k, [...(bySubject.get(k) || []), n]); }
  for (const [sub, list] of bySubject) out.push(`<div class="subject"><b>${esc(txt(C.subjects[sub]) || sub)}</b><ul>${list.map((n) => `<li>${richS(txt(n))}</li>`).join('')}</ul></div>`);
  out.push(`<h3>${st('regularsTitle')}</h3>`);
  for (const r of nb.regulars) {
    const met = r.visits > 0 || L.guestOf(r.who) !== null;
    const beats = r.beats.map((id) => C.beats.get(id)).filter(Boolean);
    out.push(`<div class="regular"><span data-portrait="guest/${r.who}"></span><div><b>${esc(nameOf(r.who))}</b>
      <span class="small">${met ? `${esc(uiWord(`stage.${r.stage}`))} · ${st(r.visits === 1 ? 'visit1' : 'visits', r.visits)}${L.guestOf(r.who) !== null ? ` · ${st('here')}` : ''}` : st('notMet')}${r.outcome ? ` · ${st(`outcome.${r.outcome}`)}` : ''}</span>
      ${beats.length ? `<ul>${beats.map((b) => `<li><b>${esc(txt(b.title))}</b> ${richS(txt(b.summary))}</li>`).join('')}</ul>` : ''}</div></div>`);
  }
  body.innerHTML = out.join('');
  body.querySelectorAll('[data-portrait]').forEach((el) => el.replaceWith(ctx.portrait(el.dataset.portrait, 32)));
  body.onclick = (e) => {
    const a = e.target.closest('[data-ask]');
    if (a) { ask(a.dataset.ask, +a.dataset.guest); return; }
    const g = e.target.closest('[data-gesture]');
    if (g) { gesture(g.dataset.gesture); return; }
    const s = e.target.closest('[data-story]');
    if (s) { openStory(s.dataset.story); return; }
    const j = e.target.closest('[data-join]');
    if (j) joinNotes(j.dataset.join);
  };
}

/** The tab's mark: something to do in the notebook. */
export function notebookDot() {
  if (!on()) return false;
  const L = H.layer;
  return L.joinable().length > 0 || (!L.N && L.stories().length > 0);
}

// ---------------------------------------------------------------- the night's close, the report

export function reportHtml() {
  if (!on()) return '';
  const l = H.layer.last;
  if (!l) return '';
  const out = [`<h3>話 ${st('reportTitle')}</h3>`];
  const lines = [];
  for (const id of l.beats) { const b = C.beats.get(id); lines.push(st('reportBeat', esc(nameOf(b.who)), esc(txt(b.title)))); }
  if (l.heard.length) lines.push(st('reportHeard', l.heard.map((id) => (C.scenes.get(id)?.pair || []).map(nameOf).join(' · ')).map(esc).join('; ')));
  // missed: only what a regular was in (the walk-ins' talk is the room's noise)
  const missed = l.missed.filter((id) => (C.scenes.get(id)?.pair || []).some((w) => C.arcs[w]));
  if (missed.length) lines.push(st('reportMissed', missed.map((id) => (C.scenes.get(id)?.pair || []).map(nameOf).join(' · ')).map(esc).join('; ')));
  if (l.notes.length) lines.push(st('reportNotes', l.notes.length));
  for (const [who, s] of Object.entries(l.stages)) if (s.from !== s.to) lines.push(st('reportStage', esc(nameOf(who)), esc(uiWord(`stage.${s.to}`))));
  for (const who of l.bottles) lines.push(st('reportBottle', esc(nameOf(who))));
  for (const who of l.noShelf) lines.push(st('reportNoShelf', esc(nameOf(who))));
  for (const who of l.shelfFull) lines.push(st('reportShelfFull', esc(nameOf(who))));
  out.push(lines.length ? `<ul>${lines.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<p class="small">${st('reportNothing')}</p>`);
  const waiting = H.layer.stories();
  const letter = l.n % (C.M.room.week || 7) === 0 ? C.season?.weeks?.[l.w - 1]?.letter : null;
  if (waiting.length || letter) {
    out.push('<div class="actions">');
    for (const s of waiting) out.push(`<button class="btn" data-story="${s.id}">話 ${esc(s.who ? nameOf(s.who) : st('storyIntro'))}</button>`);
    if (letter && C.scenes.has(letter)) out.push(`<button class="btn" data-letter="${letter}">✉ ${st('letter')}</button>`);
    out.push('</div>');
  }
  return `<div class="storyreport">${out.join('')}</div>`;
}

export function bindReport(root) {
  root.querySelectorAll('.storyreport [data-story]').forEach((b) => { b.onclick = () => openStory(b.dataset.story); });
  root.querySelectorAll('.storyreport [data-letter]').forEach((b) => { b.onclick = () => playStory([b.dataset.letter], { who: C.M.people.letters, title: st('letter') }); });
}

/** At closing, before the report: a story still waiting is told now; then(): the report. Returns
 *  whether it told one (and so will call then when it is closed). */
export function atClosing(then) {
  if (!on() || !opts.closing || playing) return false;
  const s = H.layer.stories().find((x) => x.who);
  if (!s) return false;
  const r = H.act({ type: 'open', story: s.id });
  if (!r.ok) return false;
  playStory(r.scenes, { who: s.who, title: nameOf(s.who), closing: true });
  afterScene = then;
  return true;
}
let afterScene = null;

// ---------------------------------------------------------------- the guide

/** The guide line's story hint (html), or null. */
export function guideLine() {
  if (!on() || !opts.storyGuide) return null;
  const h = H.layer.hint();
  if (!h) return null;
  const att = () => [H.layer.attention(), C.M.attention];
  switch (h.key) {
    case 'listen': return opts.overheard ? st('guideListen', esc(nameOf(h.whoA)), esc(nameOf(h.whoB)), ...att()) : null;
    case 'story': return st('guideStory', esc(nameOf(h.who)));
    case 'ask': { const j = C.joins.find((x) => x.id === h.join); return st('guideAsk', esc(nameOf(h.who)), richS(txt(j.short) || txt(j))); }
    case 'gesture': return st('guideGesture', esc(nameOf(h.who)), esc(ctx.serviceName(h.roomItem)));
    case 'join': return st('guideJoin');
    case 'after': return st('guideAfter');
    default: return null;
  }
}

// ---------------------------------------------------------------- options

export function optionsHtml(draft) {
  const preset = storyPresetOf(draft);
  return `<h3>話 ${st('optTitle')}</h3><p class="hint">${st('optHint')}</p>
    <div class="actions" style="margin:0 0 8px">${['full', 'light', 'off'].map((p) => `<button class="btn ${preset === p ? 'on' : ''}" data-spreset="${p}">${st(`preset${p[0].toUpperCase()}${p.slice(1)}`)}</button>`).join('')}</div>
    ${Object.keys(STORY_OPTIONS).map((k) => `<div class="opt"><label for="so-${k}">${st(`opt.${k}`)}</label><input type="checkbox" class="toggle" id="so-${k}" data-sopt="${k}" ${draft[k] ? 'checked' : ''} ${k !== 'stories' && !draft.stories ? 'disabled' : ''}></div>`).join('')}`;
}
export { storyPreset };
