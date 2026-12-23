// OpenIzakaya: a session is the game as { seed, commands }. Every change to the state goes through
// a command, so the same log replayed on the same module gives the same game, byte for byte. A host
// that shares a table (a game master's Foundry world sending the log to players over sockets, a
// party log that records each evening) keeps the log; the state is always rebuilt from it.
//
//   const S = createSession(content, { seed: 12345 });
//   S.dispatch({ c: 'startNight' });  S.dispatch({ c: 'tick', dt: 5 });  S.dispatch({ c: 'act', a: { type: 'greet', id } });
//   const again = replay(content, S.log);   // again.game deep-equals S.game
//
// Commands (all plain JSON):
//   { c: 'startNight', rules? }          the next night (hand-written or planned), with these rule switches
//   { c: 'tick', dt }                    minutes pass
//   { c: 'wait' }                        skip quiet time (rules.waitAhead)
//   { c: 'act', a }                      any rules action, a scene's end included ({ type: 'sceneDone', … })
//   { c: 'closeNight', now? }            the ledger; the game moves on
//   { c: 'autoNight', rules?, now? }     a game master advances an evening nobody plays: the simulated host plays it
//   { c: 'market', plan?, now? }         the market day (plan omitted: what the host would do)
//   { c: 'ending' }                      fixes the outcomes and the year's verdict
import { newGame, startNight, tick, act, waitAhead, closeNight, DEFAULT_RULES } from './rules.js';
import { nightFor, applyMarketDay, autoMarketDay, outcomeOf, leaseOutcome } from './season.js';
import { playNight } from './autoplay.js';

export function createSession(content, opts = {}) {
  const log = { module: content.M.id, version: content.M.version, seed: opts.seed ?? 7, listeners: opts.listeners || null, commands: [] };
  const S = {
    content, log, game: newGame(content, log.seed, log.listeners ? { listeners: log.listeners } : {}), N: null, last: null,
    dispatch(cmd) { const r = apply(S, cmd); log.commands.push(JSON.parse(JSON.stringify(cmd))); return r; },
    /** Functions with the rules' signatures that record what they do (for autoplay's opts.ops). */
    ops: {
      act: (N, C, a) => S.dispatch({ c: 'act', a }),
      tick: (N, C, dt) => S.dispatch({ c: 'tick', dt }),
      waitAhead: () => S.dispatch({ c: 'wait' }),
    },
  };
  return S;
}

function apply(S, cmd) {
  const C = S.content;
  switch (cmd.c) {
    case 'startNight': {
      if (S.game.phase !== 'night') throw new Error(`no night now (phase ${S.game.phase})`);
      S.N = startNight(C, S.game, { ...DEFAULT_RULES, ...(cmd.rules || {}) }, nightFor(C, S.game));
      return S.N;
    }
    case 'tick': need(S); tick(S.N, C, cmd.dt); return null;
    case 'wait': need(S); return waitAhead(S.N, C);
    case 'act': need(S); return act(S.N, C, cmd.a);
    case 'closeNight': {
      need(S);
      const r = closeNight(S.N, C, cmd.now || 0);
      S.game = r.game; S.last = r.ledger; S.N = null;
      return r.ledger;
    }
    case 'autoNight': {
      if (!S.N) S.N = startNight(C, S.game, { ...DEFAULT_RULES, ...(cmd.rules || {}) }, nightFor(C, S.game));
      S.N.quietRun = true;
      const r = playNight(C, S.N.game, S.N.rules, { N: S.N, keepOpen: true, pick: () => 0 });
      const out = closeNight(r.N, C, cmd.now || 0);
      S.game = out.game; S.last = out.ledger; S.N = null;
      return out.ledger;
    }
    case 'market': {
      if (S.game.phase !== 'sunday') throw new Error('not a market day');
      const r = applyMarketDay(C, S.game, cmd.plan || autoMarketDay(C, S.game), cmd.now || 0);
      S.game = r.game;
      return r.account;
    }
    case 'ending': {
      const g = S.game;
      for (const who of Object.keys(C.arcs)) if (!g.outcomes?.[who]) g.outcomes = { ...(g.outcomes || {}), [who]: outcomeOf(C, g, who) };
      g.lease = g.lease || leaseOutcome(C, g);
      return { outcomes: g.outcomes, lease: g.lease };
    }
    default: throw new Error(`unknown command ${cmd.c}`);
  }
}
function need(S) { if (!S.N) throw new Error('no night is open'); }

/** Rebuilds a session from its log. */
export function replay(content, log) {
  const S = createSession(content, { seed: log.seed, listeners: log.listeners });
  for (const cmd of log.commands) S.dispatch(cmd);
  return S;
}
