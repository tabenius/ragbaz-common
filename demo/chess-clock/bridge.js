// Demo message bridge between the clock and external agents. Opt-in and
// unauthenticated: it isolates matches and validates envelopes, but anyone who
// learns a match id on the same origin can send moves for a Bridge side. It is
// not an authenticated agent protocol and must not be reused as one.
// Transport-neutral: the host passes channels (BroadcastChannel, an adapter for
// a configured parent origin, a worker). Every action goes through the clock's
// own checks; the bridge grants no extra authority.
import { toFEN, toSAN, legalMoves } from '../../src/chess/engine.js';

export const PROTOCOL = 'ragbaz-chess/1';
const MATCH = /^[0-9a-f]{32}$/;
const TYPES = new Set(['hello', 'move', 'press', 'resign']);

/** A fresh, unguessable match id (128 bits). */
export function newMatchId() {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Envelope check: exact protocol and match, known type, bounded fields. */
export function validEnvelope(data, match) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (data.ragbaz !== 'chess' || data.protocol !== PROTOCOL || data.match !== match || !TYPES.has(data.type)) return false;
  if (data.side !== undefined && data.side !== 'w' && data.side !== 'b') return false;
  if (data.type === 'move' && (typeof data.move !== 'string' || !data.move || data.move.length > 16)) return false;
  return Object.keys(data).every((k) => ['ragbaz', 'protocol', 'match', 'type', 'side', 'move'].includes(k));
}

export function snapshotMessage(clock, match) {
  const s = clock.snapshot();
  const moves = s.config.record ? legalMoves(s.position) : [];
  return {
    ragbaz: 'chess', protocol: PROTOCOL, match, type: 'snapshot',
    fen: toFEN(s.position), turn: s.position.turn, running: s.running, started: s.started, paused: s.paused, over: s.over,
    clock: { w: Math.round(s.remaining.w), b: Math.round(s.remaining.b) }, record: s.config.record,
    legal: moves.map((m) => toSAN(s.position, m, moves)), last: s.moves.at(-1)?.san ?? null,
  };
}

/** `controllerOf(side)` returns the side's input source; only 'bridge' sides
 * accept remote moves. Messages for other matches, other protocols or with
 * malformed envelopes are ignored without a reply. */
export function createBridgeHandler(clock, { controllerOf, match }) {
  if (!MATCH.test(match || '')) throw new Error('Bridge refused: a 32-hex match id is required');
  return function handle(data, reply) {
    if (!validEnvelope(data, match)) return;
    const error = (message) => reply({ ragbaz: 'chess', protocol: PROTOCOL, match, type: 'error', error: message });
    if (data.type === 'hello') return reply(snapshotMessage(clock, match));
    const s = clock.snapshot();
    const side = data.side ?? (s.config.record ? s.position.turn : s.running);
    if (side !== 'w' && side !== 'b') return error('side must be w or b');
    if (controllerOf(side) !== 'bridge') return error(`side ${side} is not set to Bridge`);
    let result;
    if (data.type === 'move') {
      if (s.config.record && s.position.turn !== side) return error('not your turn');
      result = clock.move(data.move, 'bridge');
    } else if (data.type === 'press') result = clock.press(side, 'bridge');
    else result = clock.resign(side);
    reply(result.ok ? snapshotMessage(clock, match) : { ragbaz: 'chess', protocol: PROTOCOL, match, type: 'error', error: result.error });
  };
}

/** Connect the handler to transports and broadcast a snapshot after each
 * change. A channel is `{postMessage(message), addEventListener('message', fn),
 * removeEventListener}` — a BroadcastChannel, or an adapter around a parent
 * window that filters `event.source` itself. */
export function connectBridge(clock, { controllerOf, match, channels = [] }) {
  const handle = createBridgeHandler(clock, { controllerOf, match });
  const send = (channel, message) => { try { channel.postMessage(message); } catch { /* channel closed */ } };
  const detach = channels.map((channel) => {
    const listener = (event) => handle(event.data, (message) => send(channel, message));
    channel.addEventListener('message', listener);
    return () => channel.removeEventListener('message', listener);
  });
  const unsubscribe = clock.subscribe(() => { const message = snapshotMessage(clock, match); channels.forEach((c) => send(c, message)); });
  return () => { unsubscribe(); detach.forEach((fn) => fn()); };
}
