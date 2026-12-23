// OpenIzakaya: saves. Versioned JSON: an autosave written at the end of every night, three slots,
// and export/import as a file. A save carries its format version (v) and the module's content
// version; rules.js checkSave migrates what it can and refuses the rest with a reason.
// No storage of its own: the host passes one with getItem/setItem/removeItem (localStorage in a
// browser, a Map in the tests, a Foundry setting or a journal flag elsewhere).

import { checkSave } from './rules.js';

export const SLOTS = ['auto', '1', '2', '3'];

/** The save functions of one module (its storage key and the name its files carry). */
export function savesFor(content) {
  const M = content.M;
  const KEY = `${M.storage}.saves`;
  const readAll = (storage) => {
    let raw = null;
    try { raw = JSON.parse(storage.getItem(KEY) || 'null'); } catch { raw = null; }
    const out = {};
    for (const s of SLOTS) out[s] = raw && raw[s] ? raw[s] : null;
    return out;
  };
  const writeAll = (storage, all) => { try { storage.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; } };
  return {
    SAVES_KEY: KEY, SLOTS, readAll,
    put(storage, slot, game) { const all = readAll(storage); all[slot] = game; return writeAll(storage, all); },
    remove(storage, slot) { const all = readAll(storage); all[slot] = null; return writeAll(storage, all); },
    /** A save from storage, checked: { ok, game } or { ok: false, why }. */
    load(storage, slot) { const g = readAll(storage)[slot]; if (!g) return { ok: false, why: 'empty' }; return checkSave(g, content); },
    exportText: (game) => exportText(game, M.id),
    importText: (text) => importText(text, content),
  };
}

export function exportText(game, id) { return JSON.stringify({ game: id, save: game }, null, 1); }

/** Reads an exported file's text: { ok, game } or { ok: false, why }. */
export function importText(text, content) {
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, why: 'notASave' }; }
  if (!o || o.game !== content.M.id) return { ok: false, why: 'notASave' };
  return checkSave(o.save, content);
}
