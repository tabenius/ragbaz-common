// Two-sided chess clock with an opt-in, rule-checked move log. A pure state
// machine: the host supplies `now()` and calls `tick()` from its own frame
// loop; no timers, DOM or network live here. Rituals are recorded in the PGN.
import { fromFEN, START_FEN, parseMove, toSAN, play, positionKey, positionOutcome, legalMoves } from './engine.js';
import { exportPGN } from './pgn.js';

export const TIME_CONTROLS = Object.freeze({
  'bullet-1+0': { base: 60_000, increment: 0 },
  'blitz-3+2': { base: 180_000, increment: 2_000 },
  'blitz-5+3': { base: 300_000, increment: 3_000 },
  'rapid-10+5': { base: 600_000, increment: 5_000 },
  'rapid-15+10': { base: 900_000, increment: 10_000 },
  'classical-90+30': { base: 5_400_000, increment: 30_000 },
});
export const INCREMENT_MODES = Object.freeze(['fischer', 'bronstein', 'none']);
export const RITUALS = Object.freeze({ handshake: 'handshake', touchMove: 'touch-move', seal: 'seal', claims: 'arbiter-claims' });
const other = (side) => (side === 'w' ? 'b' : 'w');
const SOURCE = /^[\w:.-]{1,40}$/;

export function createChessClock(options = {}) {
  const now = options.now || (() => globalThis.performance?.now?.() ?? Date.now());
  const listeners = new Set();
  let config, s;

  function configure(next = {}) {
    if (s?.started && !s.over) throw new Error('Clock refused: cannot reconfigure a running game');
    const base = Number(next.base ?? config?.base ?? 300_000), increment = Number(next.increment ?? config?.increment ?? 3_000);
    const mode = next.mode ?? config?.mode ?? 'fischer';
    if (!(base >= 1_000 && base <= 36_000_000) || !(increment >= 0 && increment <= 600_000) || !INCREMENT_MODES.includes(mode)) throw new Error('Clock refused: invalid time control');
    const rituals = { handshake: false, touchMove: false, seal: true, claims: true, ...config?.rituals, ...next.rituals };
    config = { base, increment, mode, record: next.record ?? config?.record ?? true, rituals, fen: next.fen ?? config?.fen ?? START_FEN, players: { w: 'White', b: 'Black', ...config?.players, ...next.players } };
    reset();
  }

  function reset() {
    const position = fromFEN(config.fen);
    s = { started: false, paused: false, over: null, running: null, last: 0, spent: 0, remaining: { w: config.base, b: config.base }, ready: { w: false, b: false }, position, history: [], moves: [], presses: [], keys: { [positionKey(position)]: 1 }, seal: null, date: null };
    emit();
  }

  const emit = () => { const snap = snapshot(); for (const fn of listeners) fn(snap); };
  const fail = (error) => ({ ok: false, error });

  function tick() {
    if (!s.started || s.paused || s.over || !s.running) return snapshot();
    const t = now(), dt = Math.max(0, t - s.last);
    s.last = t;
    s.remaining[s.running] -= dt;
    s.spent += dt;
    if (s.remaining[s.running] <= 0) {
      s.remaining[s.running] = 0;
      finish(`${config.players[s.running]} ran out of time`, s.running === 'w' ? '0-1' : '1-0');
    }
    return snapshot();
  }

  function credit(side) {
    const used = s.spent;
    if (config.mode === 'fischer') s.remaining[side] += config.increment;
    else if (config.mode === 'bronstein') s.remaining[side] += Math.min(config.increment, used);
    s.spent = 0;
    s.last = now();
    return used;
  }

  function finish(reason, result) {
    s.over = { reason, result };
    s.running = null;
    emit();
  }

  function start() {
    if (s.started) return fail('already started');
    if (config.rituals.handshake && !(s.ready.w && s.ready.b)) return fail('handshake: both sides must be ready');
    s.started = true; s.paused = false; s.running = s.position.turn; s.last = now(); s.spent = 0;
    s.date = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
    emit();
    return { ok: true };
  }

  function ready(side, value = !s.ready[side]) {
    if (s.started || !['w', 'b'].includes(side)) return fail('ready refused');
    s.ready[side] = !!value; emit(); return { ok: true };
  }

  function pause(value = !s.paused) {
    if (!s.started || s.over) return fail('not running');
    tick();
    s.paused = !!value; s.last = now(); emit(); return { ok: true };
  }

  /** Plain-clock press (move log off). */
  function press(side, source = 'human') {
    if (config.record) return fail('move log is on: submit a move instead');
    if (!s.started && side === 'b') return start();
    const gate = gateCheck(side); if (gate) return gate;
    tick(); if (s.over) return fail('flag fell');
    const elapsedMs = credit(side);
    s.presses.push({ side, elapsedMs, clockMs: s.remaining[side], source: SOURCE.test(source) ? source : 'unknown' });
    s.running = other(side); emit();
    return { ok: true };
  }

  function gateCheck(side) {
    if (s.over) return fail('game over');
    if (!s.started) return fail('not started');
    if (s.paused) return fail('paused');
    if (side && side !== s.running) return fail('not your clock');
    return null;
  }

  /** Rule-checked move (move log on). Pressing the clock is implied. */
  function move(text, source = 'human') {
    if (!config.record) return fail('move log is off');
    const gate = gateCheck(); if (gate) return gate;
    const pos = s.position, m = parseMove(pos, text);
    if (!m) return fail(`illegal or unreadable move: ${String(text).slice(0, 16)}`);
    tick(); if (s.over) return fail('flag fell');
    const side = pos.turn, san = toSAN(pos, m), before = { ...s.remaining };
    s.history.push(pos);
    s.position = play(pos, m);
    const elapsedMs = credit(side);
    s.moves.push({ side, number: pos.full, san, from: m.from, to: m.to, elapsedMs, clockMs: s.remaining[side], source: SOURCE.test(source) ? source : 'unknown', before });
    const key = positionKey(s.position);
    s.keys[key] = (s.keys[key] || 0) + 1;
    s.running = s.position.turn;
    const outcome = positionOutcome(s.position);
    if (outcome && (outcome.reason !== '50-move rule' || config.rituals.claims)) {
      finish(outcome.reason === 'checkmate' ? `checkmate — ${config.players[side]} wins` : outcome.reason, outcome.result);
    } else if (config.rituals.claims && s.keys[key] >= 3) finish('threefold repetition', '1/2-1/2');
    else emit();
    return { ok: true, san };
  }

  function takeBack() {
    if (!config.record || !s.history.length) return fail('nothing to take back');
    if (s.started && !s.paused && !s.over) return fail('pause first');
    const last = s.moves.pop(), key = positionKey(s.position);
    s.keys[key] -= 1;
    s.position = s.history.pop();
    s.remaining = { ...last.before };
    s.running = s.position.turn; s.over = null; s.seal = null; s.spent = 0;
    if (s.started) s.paused = true;
    emit();
    return { ok: true, san: last.san };
  }

  function resign(side) {
    if (!s.started || s.over || !['w', 'b'].includes(side)) return fail('resign refused');
    finish(`${config.players[side]} resigned`, side === 'w' ? '0-1' : '1-0'); return { ok: true };
  }

  function agreeDraw() {
    if (!s.started || s.over) return fail('draw refused');
    finish('draw agreed', '1/2-1/2'); return { ok: true };
  }

  function pgn({ includeSeal = true, tags = {} } = {}) {
    const rituals = Object.entries(RITUALS).filter(([k]) => config.rituals[k]).map(([, v]) => v).join(' ');
    const header = {
      Event: 'Agent match', Site: 'RAGBAZ chess clock', Date: s.date || '????.??.??', Round: '-',
      White: config.players.w, Black: config.players.b,
      TimeControl: `${config.base / 1000}+${config.increment / 1000}`,
      ...(config.mode !== 'fischer' ? { ClockMode: config.mode } : {}),
      ...(rituals ? { Ritual: rituals } : {}),
      ...(config.fen !== START_FEN ? { SetUp: '1', FEN: config.fen } : {}),
      ...(s.over ? { Termination: s.over.reason } : {}),
      ...tags,
      ...(includeSeal && s.seal ? { Seal: `sha256:${s.seal}` } : {}),
    };
    return exportPGN({ tags: header, moves: s.moves, result: s.over?.result || '*' });
  }

  /** SHA-256 over the PGN without its Seal tag. */
  async function seal() {
    if (!s.over || !config.rituals.seal) return null;
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(pgn({ includeSeal: false })));
    s.seal = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    emit();
    return s.seal;
  }

  function snapshot() {
    return {
      started: s.started, paused: s.paused, over: s.over, running: s.running,
      remaining: { ...s.remaining }, ready: { ...s.ready }, position: s.position,
      moves: s.moves.map(({ before, ...m }) => m), presses: [...s.presses], seal: s.seal,
      config: { ...config, rituals: { ...config.rituals }, players: { ...config.players } },
    };
  }

  configure(options);
  return {
    configure, reset, tick, start, ready, pause, press, move, takeBack, resign, agreeDraw, pgn, seal, snapshot,
    legal: () => legalMoves(s.position),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
