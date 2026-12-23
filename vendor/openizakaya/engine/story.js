// OpenIzakaya: plays a scene file (scenes/*.json) line by line. No DOM: the host shows what next() returns.
//
// A scene is a list of lines. A line has an id, a speaker (who), Italian and English text, and may
// have: "if" (shown only when true), "note" (the line goes into the notebook), "style" (thought,
// memory). Other entries: { label }, { goto: label | "end" }, { choice: [options] } where an
// option has its text, a "tag" saying its effect, "set" (effects handed to the rules) and "goto".

export const COND_KINDS = ['flag', 'note', 'join', 'heard', 'present', 'night', 'beat', 'stage', 'week', 'season', 'outcome',
  'upgrade', 'event', 'weather', 'cold', 'lease', 'choice', 'used'];

/** Compares a number with "5", ">=5", "<=5", ">5", "<5". */
function cmpNum(have, spec) {
  const m = String(spec).match(/^(>=|<=|>|<|=)?\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) throw new Error(`bad number ${spec}`);
  const x = Number(m[2]);
  return { '>=': have >= x, '<=': have <= x, '>': have > x, '<': have < x, '=': have === x, undefined: have === x }[m[1]];
}

/** Evaluates a condition; "!" negates; a list means all of them.
 *  flag:x · flag:x=v · note:id · join:id · used:join (asked/made) · heard:scene · present:who · night:n · night:>=n
 *  beat:id (that story beat has happened) · stage:who=regular · stage:who>=regular (the module's stage
 *  ids, in env.stageOrder) · week:>=5 · season:winter · outcome:who=resolved|open|drifted · upgrade:id
 *  event:id (tonight) · weather:snow · cold (a cold night) · lease:kept|lost (the year's verdict)
 *  choice:x (the module's ending choice flag). */
export function cond(expr, env) {
  if (!expr) return true;
  if (Array.isArray(expr)) return expr.every((e) => cond(e, env));
  let neg = false, e = expr.trim();
  if (e.startsWith('!')) { neg = true; e = e.slice(1); }
  const i = e.indexOf(':');
  const [kind, rest = ''] = i < 0 ? [e, ''] : [e.slice(0, i), e.slice(i + 1)];
  let v = false;
  if (kind === 'flag') {
    const [k, want] = rest.split('=');
    const have = env.flags?.[k];
    v = want === undefined ? !!have : String(have) === want;
  } else if (kind === 'note') v = (env.notes || []).includes(rest);
  else if (kind === 'join') v = (env.joins || []).includes(rest);
  else if (kind === 'used') v = (env.used || []).includes(rest);
  else if (kind === 'heard') v = (env.heard || []).includes(rest);
  else if (kind === 'present') v = !!(env.present && env.present(rest));
  else if (kind === 'night') v = cmpNum(Number(env.night), rest);
  else if (kind === 'week') v = cmpNum(Number(env.week || 1), rest);
  else if (kind === 'beat') v = !!(env.beats && env.beats[rest] !== undefined);
  else if (kind === 'stage') {
    const m = rest.match(/^(\w+)(>=|=)(\w+)$/);
    if (!m) throw new Error(`bad stage condition ${expr}`);
    const order = env.stageOrder || [];
    const have = order.indexOf(env.stage ? env.stage(m[1]) : order[0]), want = order.indexOf(m[3]);
    if (want < 0) throw new Error(`unknown stage ${m[3]}`);
    v = m[2] === '=' ? have === want : have >= want;
  } else if (kind === 'season') v = env.season === rest;
  else if (kind === 'outcome') { const [who, want] = rest.split('='); v = !!env.outcome && env.outcome(who) === want; }
  else if (kind === 'upgrade') v = (env.upgrades || []).includes(rest);
  else if (kind === 'event') v = env.event === rest;
  else if (kind === 'weather') v = env.weather === rest;
  else if (kind === 'cold') v = !!env.cold;
  else if (kind === 'lease') v = env.lease === rest;
  else if (kind === 'choice') v = env.choice === rest;
  else throw new Error(`unknown condition ${expr}`);
  return neg ? !v : v;
}

export class Runner {
  constructor(scene, env) {
    this.scene = scene; this.env = env; this.i = 0;
    this.effects = []; this.notes = []; this.shown = []; this.done = false;
    this.labels = {};
    scene.lines.forEach((l, i) => { if (l.label) this.labels[l.label] = i; });
  }
  /** The next thing to show: { kind: 'line', line } | { kind: 'choice', options } | { kind: 'end' }. */
  next() {
    const L = this.scene.lines;
    while (this.i < L.length) {
      const l = L[this.i];
      if (l.label) { this.i++; continue; }
      if (l.goto) { this.jump(l.goto); continue; }
      if (l.if && !cond(l.if, this.env)) { this.i++; continue; }
      if (l.choice) {
        const options = l.choice.filter((o) => !o.if || cond(o.if, this.env));
        this.pending = options;
        return { kind: 'choice', options, id: l.id };
      }
      this.i++;
      this.shown.push(l.id);
      if (l.note && !this.notes.includes(l.note)) this.notes.push(l.note);
      return { kind: 'line', line: l };
    }
    this.done = true;
    return { kind: 'end' };
  }
  choose(option) {
    if (!this.pending || !this.pending.includes(option)) throw new Error('not a choice now');
    this.pending = null;
    this.chosen = (this.chosen || []).concat(option.id);
    if (option.set) {
      this.effects.push(option.set);
      if (option.set.flag) Object.assign(this.env.flags, option.set.flag);
    }
    if (option.goto) this.jump(option.goto); else this.i++;
  }
  jump(label) {
    if (label === 'end') { this.i = this.scene.lines.length; return; }
    if (!(label in this.labels)) throw new Error(`no label ${label} in ${this.scene.id}`);
    this.i = this.labels[label] + 1;
  }
}

/** Every path through a scene (for the tests and the read-aloud check): lists of line ids. */
export function paths(scene, env, limit = 64) {
  const out = [];
  const walk = (runner, picks) => {
    if (out.length >= limit) return;
    for (;;) {
      const s = runner.next();
      if (s.kind === 'end') { out.push({ lines: runner.shown, picks, notes: runner.notes, effects: runner.effects }); return; }
      if (s.kind === 'choice') {
        s.options.forEach((o) => {
          const r = new Runner(scene, { ...env, flags: { ...env.flags } });
          // replay to the same point
          r.i = runner.i; r.shown = [...runner.shown]; r.notes = [...runner.notes]; r.effects = [...runner.effects]; r.pending = s.options;
          r.choose(o);
          walk(r, picks.concat(o.id));
        });
        return;
      }
    }
  };
  walk(new Runner(scene, { ...env, flags: { ...env.flags } }), []);
  return out;
}
