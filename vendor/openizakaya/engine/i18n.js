// OpenIzakaya: text by keys. The rules never hold a sentence: they emit keys (the "Now:" line's
// guide.*, tips, ledger kinds) and ids (scenes, lines, barks, notes, items). A module writes its
// words beside their ids, one field per language ({ "it": "…", "en": "…" }); this file gives each
// of them a stable key, so a host with its own translation system (Foundry VTT's i18n, for one) can
// ship one flat language file per language:
//
//   langFiles(raw, defaultsUi) → { en: { "ui.guide.greet": "…", "scene.intro.l1": "…", … }, it: {…} }
//   makeT(tables, lang)        → t(key, params) for keys of the interface
//
// Keys: ui.<key> · scene.<scene>.<line> · scene.<scene>.<choice> · scene.<scene>.<choice>.tag ·
// scene.<scene>.teaser · person.<id>.<field> · bark.<id> · note.<id> · join.<id> · gloss.<id> ·
// gloss.<id>.note · item.<id>.name|sub · station.<id>.name|sub · beat.<id>.title|summary ·
// postcard.<who>.<outcome> · keepsake.<who> · upgrade.<id>.name|effect · event.<id>.title|summary ·
// season.<id> · week.<n>.label · subject.<id> · cover.<id>

/** A field's text in a language, else in the first language that has it. */
export function textOf(o, lang, langs = []) {
  if (!o) return '';
  if (typeof o === 'string') return o;
  if (o[lang] !== undefined) return o[lang];
  for (const l of langs) if (o[l] !== undefined) return o[l];
  const v = Object.values(o).find((x) => typeof x === 'string');
  return v ?? '';
}

/** t(key, params) over interface tables (the module's ui first, then the engine's defaults). */
export function makeT(tables, lang, langs = [], fmt = (k, p) => (p[k] === undefined || p[k] === null ? '' : String(p[k]))) {
  return (key, p = {}) => {
    let e = null;
    for (const tb of tables) if (tb && tb[key]) { e = tb[key]; break; }
    const s = e ? textOf(e, lang, langs) : key;
    return s.replace(/\{(\w+)\}/g, (_, k) => fmt(k, p));
  };
}

/** Every piece of a module's writing under its key, one flat table per language. */
export function langFiles(raw, defaultsUi = {}) {
  const langs = raw.module?.languages || ['en'];
  const out = Object.fromEntries(langs.map((l) => [l, {}]));
  const put = (key, o) => { if (!o || typeof o !== 'object') return; for (const l of langs) if (typeof o[l] === 'string') out[l][key] = o[l]; };
  for (const [k, v] of Object.entries({ ...defaultsUi, ...(raw.ui || {}) })) if (k !== '_about') put(`ui.${k}`, v);
  for (const s of Object.values(raw.scenes || {})) {
    for (const l of s.lines || []) {
      if (l.id && (l.it || l.en || langs.some((x) => l[x]))) put(`scene.${s.id}.${l.id}`, l);
      for (const o of l.choice || []) { put(`scene.${s.id}.${o.id}`, o); put(`scene.${s.id}.${o.id}.tag`, o.tag); }
    }
    put(`scene.${s.id}.teaser`, s.teaser); put(`scene.${s.id}.title`, s.title);
  }
  const personText = (id, p) => {
    for (const f of ['name', 'full', 'role', 'ref', 'refTo', 'refFrom', 'likesText', 'dislikesText']) put(`person.${id}.${f}`, p[f]);
    for (const list of Object.values(p.barks || {})) for (const b of list) put(`bark.${b.id}`, b);
  };
  for (const [id, p] of Object.entries(raw.cast?.people || {})) personText(id, p);
  const notes = [...(raw.notes?.notes || [])], joins = [...(raw.notes?.joins || [])];
  const gloss = { ...(raw.glossary?.terms || {}), ...(raw.menu?.glossary || {}), ...(raw.events?.glossary || {}) };
  const subjects = { ...(raw.notes?.subjects || {}) };
  for (const f of Object.values(raw.people || {})) {
    personText(f.id, f.person);
    if (f.partner) personText(f.partner.id, f.partner.person);
    notes.push(...(f.notes || [])); joins.push(...(f.joins || []));
    Object.assign(gloss, f.glossary || {}); Object.assign(subjects, f.subjects || {});
    for (const b of f.arc?.beats || []) { put(`beat.${b.id}.title`, b.title); put(`beat.${b.id}.summary`, b.summary); }
    for (const [k, v] of Object.entries(f.postcards || {})) put(`postcard.${f.id}.${k}`, v);
    if (f.bottle?.label) put(`keepsake.${f.id}`, f.bottle.label);
  }
  for (const n of notes) put(`note.${n.id}`, n);
  for (const j of joins) { put(`join.${j.id}`, j); if (j.short) put(`join.${j.id}.short`, j.short); }
  for (const [k, v] of Object.entries(subjects)) put(`subject.${k}`, v);
  for (const [k, g] of Object.entries(gloss)) { put(`gloss.${k}`, g); put(`gloss.${k}.note`, g.note); }
  for (const it of raw.menu?.items || []) { put(`item.${it.id}.name`, it.name); put(`item.${it.id}.sub`, it.sub); }
  for (const st of raw.menu?.stations || []) { put(`station.${st.id}.name`, st.name); put(`station.${st.id}.sub`, st.sub); }
  for (const o of raw.menu?.covers || raw.menu?.otoshis || []) put(`cover.${o.id}`, o.name);
  for (const u of raw.upgrades?.upgrades || []) { put(`upgrade.${u.id}.name`, u.name); put(`upgrade.${u.id}.effect`, u.effect); }
  for (const [k, e] of Object.entries(raw.events?.events || {})) { put(`event.${k}.title`, e.title); put(`event.${k}.summary`, e.summary); }
  for (const [k, v] of Object.entries(raw.season?.seasons || {})) put(`season.${k}`, v);
  (raw.season?.weeks || []).forEach((w, i) => put(`week.${i + 1}.label`, w.label));
  return out;
}
