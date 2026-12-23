// OpenIzakaya: settings. The house rule is that every feature can be switched off, so each rule of
// the night has its own switch here, and two presets set them together: "Normal" and "Relaxed" (no
// patience, no cold plates, listening costs no time or attention, fresh food keeps over the week).
// No storage of its own: the host passes one. Reading never throws.

/** Each setting: its default and either 'bool' or a list of choices. group = heading. */
export const BASE_SETTINGS = [
  { key: 'lang', group: 'general', choices: ['en'], def: 'en' },
  { key: 'textSize', group: 'general', choices: ['normal', 'large'], def: 'normal' },
  { key: 'textSpeed', group: 'general', choices: ['instant', 'fast', 'normal'], def: 'fast' },
  { key: 'reducedMotion', group: 'general', type: 'bool', def: false },
  { key: 'sound', group: 'general', type: 'bool', def: true },
  { key: 'music', group: 'general', type: 'bool', def: true },
  { key: 'rain', group: 'general', type: 'bool', def: true },
  { key: 'musicLayers', group: 'general', type: 'bool', def: true },
  { key: 'clockSpeed', group: 'play', choices: ['slow', 'normal', 'fast'], def: 'normal' },
  { key: 'quickNights', group: 'play', type: 'bool', def: true },
  { key: 'sunday', group: 'play', choices: ['full', 'quick'], def: 'full' },
  { key: 'spoilage', group: 'rules', type: 'bool', def: true },
  { key: 'patience', group: 'rules', type: 'bool', def: true },
  { key: 'dishesCool', group: 'rules', type: 'bool', def: true },
  { key: 'listeningTime', group: 'rules', type: 'bool', def: true },
  { key: 'attentionLimit', group: 'rules', type: 'bool', def: true },
  { key: 'clashes', group: 'rules', type: 'bool', def: true },
  { key: 'draught', group: 'rules', type: 'bool', def: true },
  { key: 'careNudge', group: 'rules', type: 'bool', def: true },
  { key: 'autoNotes', group: 'rules', type: 'bool', def: true },
  { key: 'guideLine', group: 'help', type: 'bool', def: true },
  { key: 'tips', group: 'help', type: 'bool', def: true },
  { key: 'highlight', group: 'help', type: 'bool', def: true },
  { key: 'glossInline', group: 'help', type: 'bool', def: true },
  { key: 'seatHints', group: 'help', type: 'bool', def: true },
  { key: 'autoPan', group: 'help', type: 'bool', def: true },
  { key: 'waitButton', group: 'help', type: 'bool', def: true },
];

export const PRESETS = {
  normal: { patience: true, dishesCool: true, listeningTime: true, attentionLimit: true, draught: true, spoilage: true, clockSpeed: 'normal' },
  relaxed: { patience: false, dishesCool: false, listeningTime: false, attentionLimit: false, draught: false, spoilage: false, clockSpeed: 'slow' },
};

export const RULE_KEYS = ['patience', 'dishesCool', 'listeningTime', 'attentionLimit', 'clashes', 'draught', 'careNudge', 'autoNotes'];

/** Which preset the settings match, or 'custom'. */
export function presetOf(s) {
  for (const [name, p] of Object.entries(PRESETS)) if (Object.entries(p).every(([k, v]) => s[k] === v)) return name;
  return 'custom';
}
export function applyPreset(s, name) { return { ...s, ...PRESETS[name] }; }
export function rulesOf(s) { return Object.fromEntries(RULE_KEYS.map((k) => [k, !!s[k]])); }
/** Real seconds per game minute. */
export function secondsPerMinute(s) { return { slow: 2.2, normal: 1.4, fast: 0.8 }[s.clockSpeed] || 1.4; }

/** The settings of one module: its languages (the first is the default; a browser in another
 *  language gets the second, or the first) and its storage key. */
export function settingsFor(content) {
  const M = content.M;
  const langs = M.languages;
  const SETTINGS = BASE_SETTINGS.map((s) => (s.key === 'lang' ? { ...s, choices: [...langs], def: langs[0] } : s));
  const KEY = `${M.storage}.settings`;
  const defaults = (env = {}) => {
    const d = Object.fromEntries(SETTINGS.map((s) => [s.key, s.def]));
    if (env.lang) {
      const l = String(env.lang).toLowerCase();
      d.lang = langs.find((x) => l.startsWith(x)) || langs[1] || langs[0];
    }
    if (env.reducedMotion) d.reducedMotion = true;
    return d;
  };
  const parseSettings = (text, env = {}) => {
    const s = defaults(env);
    let raw;
    try { raw = JSON.parse(text); } catch { return s; }
    if (!raw || typeof raw !== 'object') return s;
    for (const def of SETTINGS) {
      const v = raw[def.key];
      if (def.type === 'bool') { if (typeof v === 'boolean') s[def.key] = v; }
      else if (def.choices.includes(v)) s[def.key] = v;
    }
    return s;
  };
  return {
    SETTINGS, SETTINGS_KEY: KEY, PRESETS, RULE_KEYS, defaults, parseSettings, presetOf, applyPreset, rulesOf, secondsPerMinute,
    loadSettings(storage, env) { let text = null; try { text = storage.getItem(KEY); } catch { /* blocked */ } return parseSettings(text, env); },
    saveSettings(storage, s) { try { storage.setItem(KEY, JSON.stringify(s)); } catch { /* full or blocked */ } },
  };
}
