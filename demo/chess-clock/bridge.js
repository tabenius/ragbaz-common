// Message bridge between the clock and external agents. Transport-neutral:
// the host passes channels with postMessage/onmessage (BroadcastChannel,
// a parent window, a worker). Messages are data only and every action goes
// through the clock's own checks; the bridge grants no extra authority.
import { toFEN, toSAN, legalMoves } from '../../src/chess/engine.js';

export const PROTOCOL = 'ragbaz-chess/1';

export function snapshotMessage(clock) {
  const s = clock.snapshot();
  const moves = s.config.record ? legalMoves(s.position) : [];
  return {
    ragbaz: 'chess', protocol: PROTOCOL, type: 'snapshot',
    fen: toFEN(s.position), turn: s.position.turn, running: s.running, started: s.started, paused: s.paused, over: s.over,
    clock: { w: Math.round(s.remaining.w), b: Math.round(s.remaining.b) }, record: s.config.record,
    legal: moves.map((m) => toSAN(s.position, m, moves)), last: s.moves.at(-1)?.san ?? null,
  };
}

/** `controllerOf(side)` returns the side's input source; only 'bridge' sides
 * accept remote moves. Returns a handler `(data, reply) => void`. */
export function createBridgeHandler(clock, { controllerOf }) {
  return function handle(data, reply) {
    if (!data || typeof data !== 'object' || data.ragbaz !== 'chess' || data.type === 'snapshot' || data.type === 'error') return;
    const error = (message) => reply({ ragbaz: 'chess', protocol: PROTOCOL, type: 'error', error: message });
    if (data.type === 'hello') return reply(snapshotMessage(clock));
    const s = clock.snapshot();
    const side = data.side ?? (s.config.record ? s.position.turn : s.running);
    if (side !== 'w' && side !== 'b') return error('side must be w or b');
    if (controllerOf(side) !== 'bridge') return error(`side ${side} is not set to Bridge`);
    let result;
    if (data.type === 'move') {
      if (s.config.record && s.position.turn !== side) return error('not your turn');
      result = clock.move(String(data.move ?? '').slice(0, 16), 'bridge');
    } else if (data.type === 'press') result = clock.press(side, 'bridge');
    else if (data.type === 'resign') result = clock.resign(side);
    else return error('unknown message type');
    reply(result.ok ? snapshotMessage(clock) : { ragbaz: 'chess', protocol: PROTOCOL, type: 'error', error: result.error });
  };
}

/** Connect the handler to transports and broadcast a snapshot after each
 * change. A channel is `{postMessage(message), addEventListener('message', fn),
 * removeEventListener}` — a BroadcastChannel, or an adapter around a parent
 * window that filters `event.source` itself. */
export function connectBridge(clock, { controllerOf, channels = [] }) {
  const handle = createBridgeHandler(clock, { controllerOf });
  const send = (channel, message) => { try { channel.postMessage(message); } catch { /* channel closed */ } };
  const detach = channels.map((channel) => {
    const listener = (event) => handle(event.data, (message) => send(channel, message));
    channel.addEventListener('message', listener);
    return () => channel.removeEventListener('message', listener);
  });
  const unsubscribe = clock.subscribe(() => { const message = snapshotMessage(clock); channels.forEach((c) => send(c, message)); });
  return () => { unsubscribe(); detach.forEach((fn) => fn()); };
}
