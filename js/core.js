// Nagori's side of the engine, shared by the page (js/main.js), the Node tests and the bot: which
// files make the ruleset for a set of options, how a game starts, and a thin game wrapper.

export const CORE_FILES = ['guests.inn', 'izakaya.inn', 'kitchen.gbx', 'look.inn', 'menu.inn', 'supply.inn', 'units.inn'];
export const OPTIONAL_FILES = {
  placement: ['opt-placement.inn', 'opt-placement.gbx'],
  inspection: ['opt-inspection.inn'],
  occasions: ['opt-occasions.inn'],
};

// Every feature can be switched off. Some leave files out; others change lines of the ruleset as it
// is read (so a save records its options and replays the same game).
export const OPTIONS = {
  placement: { def: true },   // positional effects: combos, decor, street front, the shop's value
  preview: { def: true },     // the effect preview while placing (the page only)
  inspection: { def: true },  // the ASL
  occasions: { def: true },   // match and concert nights, rain, street parties
  spoilage: { def: true },    // ingredients age, spoil and need the cold
  tiredness: { def: true },   // the crew tires
  pricing: { def: true },     // guests feel the prices you set
  rent: { def: true },        // rent and bills every morning
  smokers: { def: true },     // some guests step out to smoke
  guide: { def: true },       // the guided first day (the page only)
};

export const PRESETS = {
  normal: {},
  relaxed: { spoilage: false, tiredness: false, rent: false, inspection: false },
  sandbox: { spoilage: false, tiredness: false, rent: false, inspection: false, occasions: false, pricing: false },
};

export function defaultOptions() {
  return Object.fromEntries(Object.entries(OPTIONS).map(([k, v]) => [k, v.def]));
}

export function withPreset(name) {
  return { ...defaultOptions(), ...(PRESETS[name] || {}) };
}

/** Which files to read, in name order (the engine reads OpenInn declarations from all first). */
export function fileNames(options) {
  const o = { ...defaultOptions(), ...options };
  const names = [...CORE_FILES];
  for (const [k, files] of Object.entries(OPTIONAL_FILES)) if (o[k]) names.push(...files);
  return names.sort();
}

/** A file's text as these options read it. */
export function transform(name, text, options) {
  const o = { ...defaultOptions(), ...options };
  let t = text;
  if (!o.spoilage && name === 'supply.inn') t = t.replace(/^\s*(keeps|cold)\b.*$/gm, '');
  if (!o.tiredness && name === 'supply.inn') t = t.replace(/^(\s*)tire\s+\S+/gm, '$1tire 0');
  if (!o.pricing && name === 'izakaya.inn') t = t.replace(/^(\s*)pricing\b.*$/gm, '$1pricing 0');
  if (!o.rent && name === 'izakaya.inn') t = t.replace(/^(\s*)upkeep\b.*$/gm, '$1upkeep 0 0');
  if (!o.smokers && name === 'guests.inn') t = t.replace(/^\s*need Smoke\b.*$/gm, '');
  return t;
}

/** The ruleset's [name, text] pairs for these options, from a reader (fetch or fs). */
export async function rulesetFiles(read, options) {
  const names = fileNames(options);
  return Promise.all(names.map(async (n) => [n, transform(n, await read(n), options)]));
}

/**
 * The look's lines for Export to Foundry (licence-<folder>/<model> and model-base), read from
 * game/look.inn's own text. The engine's reader ends a line at `//` (as a comment), which cuts
 * their URLs short in catalog.look; here only `#` starts a comment.
 */
export function exportLook(text) {
  const out = {};
  let inLook = false;
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (/^look\s/.test(line)) { inLook = true; continue; }
    if (line === 'end') { inLook = false; continue; }
    const m = inLook && /^(licence-\S+|model-base)\s+(.+)$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/\s+/g, ' ');
  }
  return out;
}

/** The opening commands, from game/start.json: the plan, then the furniture. */
export function startCommands(start) {
  return [start.plan, ...start.build];
}

/** The engine, from the WebAssembly's bytes (Node and browser alike). */
export async function engineFrom(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const w = instance.exports;
  return {
    call(request) {
      const b = new TextEncoder().encode(JSON.stringify(request));
      const ptr = w.inn_alloc(b.length);
      new Uint8Array(w.memory.buffer, ptr, b.length).set(b);
      const out = w.inn_call(ptr, b.length);
      return JSON.parse(new TextDecoder().decode(new Uint8Array(w.memory.buffer, out, w.inn_out_len())));
    },
  };
}

/** A running game. */
export class Game {
  constructor(engine, files, start, { seed, mode = 'season', commands = null }) {
    this.engine = engine;
    const r = engine.call({ op: 'start', files, seed, mode, commands: commands || startCommands(start) });
    if (r.error) throw new Error(r.error);
    this.catalog = r.catalog;
    this.view = r.view;
    this.events = r.events;
  }

  /** opts.seating: also who holds which seat (the stories ask; without them the request is as it was). */
  apply(command, opts = null) {
    const r = this.engine.call(opts?.seating ? { op: 'apply', command, seating: true } : { op: 'apply', command });
    if (r.error) return { error: r.error, events: [] };
    this.view = r.view;
    return opts?.seating ? { events: r.events, seating: r.seating } : { events: r.events };
  }

  seating() { return this.engine.call({ op: 'seating' }).seating; }

  forecast(command = null) {
    const r = this.engine.call({ op: 'forecast', command });
    return r.error ? { error: r.error } : r.forecast;
  }

  save() { return this.engine.call({ op: 'save' }); }
  fingerprint() { return this.engine.call({ op: 'fingerprint' }).fingerprint; }

  global(id) { return this.view.globals.find(([k]) => k === id)?.[1] ?? 0; }
  get money() { return this.global(this.catalog.inn.money); }
  get shop() { return this.view.shop; }
}

// ---------- helpers on the view ----------

/** Sound stock of an ingredient, in portions. */
export function stockOf(view, item) {
  return (view.shop?.lots || []).filter((l) => l.item === item && !l.spoiled).reduce((s, l) => s + l.qty, 0);
}

/** What the bot (and the page's "suggested shopping") keeps in stock, by ingredient. */
export const STOCK = {
  chicken: ['erbe', 14], negi: ['erbe', 8], eggs: ['erbe', 10], tofu: ['erbe', 6], greens: ['erbe', 10], daikon: ['erbe', 5],
  mackerel: ['pescheria', 5], rawfish: ['pescheria', 3],
  rice: ['grossista', 48], dashi: ['grossista', 32], edamame: ['grossista', 20], tea: ['grossista', 60], beer: ['grossista', 100],
  sake: ['grossista', 48], umeshu: ['grossista', 16], yuzu: ['grossista', 20], amazake: ['grossista', 8],
};

/** Ingredients each dish (service) needs: from the kitchen's rules, as the menu shows them. */
export const DISH_NEEDS = {
  yakitori: ['chicken', 'negi'], tsukune: ['chicken', 'negi'], saba: ['mackerel'], onigiri: ['rice'],
  karaage: ['chicken'], agedashi: ['tofu', 'dashi'], tamagoyaki: ['eggs', 'dashi'], oden: ['daikon', 'eggs', 'dashi'],
  ochazuke: ['rice', 'tea', 'mackerel'], edamame: ['edamame'], hiyayakko: ['tofu', 'negi'], sashimi: ['rawfish'],
  otoshi: ['greens'], beer: ['beer'], oolong: ['tea'], hojicha: ['tea'], mugicha: ['tea'], atsukan: ['sake'],
  nurukan: ['sake'], hiya: ['sake'], umeshu: ['umeshu'], yuzu: ['yuzu'], amazake: ['amazake'],
};

/** The station each dish is cooked at (null: poured at the seat). */
export const DISH_STATION = {
  yakitori: 'grill', tsukune: 'grill', saba: 'grill', onigiri: 'grill', karaage: 'fryer', agedashi: 'fryer',
  tamagoyaki: 'fryer', oden: 'odenpot', ochazuke: 'odenpot', edamame: 'coldboard', hiyayakko: 'coldboard',
  sashimi: 'coldboard', otoshi: 'coldboard', atsukan: 'kandoko', nurukan: 'kandoko',
};

/** Purchases that bring stock up to the suggested levels, within a budget. */
export function suggestedShopping(view, budget) {
  const out = [];
  let left = budget;
  for (const [item, [market, target]] of Object.entries(STOCK)) {
    const want = Math.floor(target - stockOf(view, item));
    if (want < 1) continue;
    const offer = view.shop.markets.find((m) => m.id === market)?.offers.find((o) => o.ingredient === item);
    if (!offer) continue;
    const qty = Math.min(want, Math.floor(offer.qty), Math.floor(left / offer.price));
    if (qty < 1) continue;
    left -= qty * offer.price;
    out.push({ do: 'buy', market, item, qty });
  }
  return out;
}
