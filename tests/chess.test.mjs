import test from 'node:test';
import assert from 'node:assert/strict';
import { fromFEN, toFEN, perft, parseMove, toSAN, play, legalMoves, positionOutcome, positionKey, START_FEN } from '../src/chess/engine.js';
import { parsePGN, replayPGN, exportPGN, tokenizePGN } from '../src/chess/pgn.js';
import { createChessClock } from '../src/chess/clock.js';
import { randomAgent, greedyAgent, feedAgent } from '../src/chess/agents.js';
import { createBridgeHandler, PROTOCOL } from '../demo/chess-clock/bridge.js';

test('move generation matches published perft counts', () => {
  assert.equal(perft(fromFEN(START_FEN), 3), 8902);
  // "Kiwipete": castling, promotions, en passant and pins.
  assert.equal(perft(fromFEN('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1'), 3), 97862);
  assert.equal(perft(fromFEN('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1'), 4), 43238);
});

test('FEN round-trips and malformed FEN is refused', () => {
  assert.equal(toFEN(fromFEN(START_FEN)), START_FEN);
  for (const bad of ['8/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'x'.repeat(200), 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR z KQkq - 0 1']) {
    assert.throws(() => fromFEN(bad), /FEN refused/);
  }
});

test('SAN, UCI and figurine input parse; ambiguity is never guessed', () => {
  const start = fromFEN();
  for (const text of ['Nf3', 'g1f3', 'Ng1f3', '♘f3', 'Nf3!?']) assert.equal(squareOf(parseMove(start, text)), 'g1-f3', text);
  assert.equal(parseMove(start, 'Ke2'), null);
  // Two knights can reach d2: the bare "Nd2" is ambiguous and refused.
  const twoKnights = fromFEN('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1');
  assert.equal(parseMove(twoKnights, 'Nd2'), null);
  assert.equal(squareOf(parseMove(twoKnights, 'Nbd2')), 'b1-d2');
  assert.equal(toSAN(twoKnights, parseMove(twoKnights, 'Nfd2')), 'Nfd2');
});

test('castling, en passant, promotion and outcomes', () => {
  let pos = fromFEN('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  assert.equal(toSAN(pos, parseMove(pos, 'O-O-O')), 'O-O-O');
  pos = fromFEN('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
  assert.equal(toSAN(pos, parseMove(pos, 'exd6')), 'exd6');
  assert.equal(play(pos, parseMove(pos, 'exd6')).board[35], null, 'captured pawn removed');
  pos = fromFEN('8/4P1k1/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(toSAN(pos, parseMove(pos, 'e8=N')), 'e8=N+');
  assert.deepEqual(positionOutcome(fromFEN('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')), { reason: 'checkmate', result: '1-0' });
  assert.deepEqual(positionOutcome(fromFEN('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), { reason: 'stalemate', result: '1/2-1/2' });
});

test('PGN replay stops at the first illegal move and export round-trips', () => {
  const game = replayPGN(parsePGN('[White "A"]\n1. e4 e5 2. Ke3 {never} Nc6'));
  assert.equal(game.plies.length, 2);
  assert.deepEqual({ number: game.error.number, text: game.error.text }, { number: 2, text: 'Ke3' });
  const pgn = exportPGN({ tags: { White: 'Quote "me"' }, moves: [{ side: 'w', number: 1, san: 'e4', clockMs: 61_500, elapsedMs: 1_000, source: 'agent:random' }, { side: 'b', number: 1, san: 'c5', source: 'bad source with spaces' }], result: '*' });
  assert.match(pgn, /\[White "Quote \\"me\\""\]/);
  assert.match(pgn, /e4 \{\[%clk 0:01:01\.5\] \[%emt 0:00:01\.0\] \[%src agent:random\]\} c5 \*/);
  const again = replayPGN(parsePGN(pgn));
  assert.deepEqual(again.plies.map((p) => p.san), ['e4', 'c5']);
  assert.equal(again.plies[0].clock, '0:01:01.5');
  assert.equal(again.tags.White, 'Quote "me"');
  assert.throws(() => tokenizePGN('x'.repeat(200_001)), /200 KB/);
});

function fakeClock(options) {
  let t = 0;
  const clock = createChessClock({ now: () => t, ...options });
  return { clock, advance: (ms) => { t += ms; } };
}

test('clock: increments, flag fall, rule checks and sources', () => {
  const { clock, advance } = fakeClock({ base: 60_000, increment: 2_000 });
  assert.equal(clock.move('e4').error, 'not started');
  clock.start();
  advance(5_000);
  assert.equal(clock.move('e5').ok, false, 'black cannot move first');
  assert.deepEqual(clock.move('e4', 'keyboard'), { ok: true, san: 'e4' });
  let s = clock.snapshot();
  assert.equal(s.remaining.w, 57_000);
  assert.deepEqual(s.moves[0], { side: 'w', number: 1, san: 'e4', from: 12, to: 28, elapsedMs: 5_000, clockMs: 57_000, source: 'keyboard' });
  advance(70_000);
  s = clock.tick();
  assert.deepEqual(s.over, { reason: 'Black ran out of time', result: '1-0' });
  assert.equal(clock.move('e5').error, 'game over');
});

test('clock: bronstein refunds only time used; plain clock presses', () => {
  const { clock, advance } = fakeClock({ base: 60_000, increment: 5_000, mode: 'bronstein', record: false });
  assert.equal(clock.press('b').ok, true, 'black starts white\'s clock');
  advance(2_000);
  clock.press('w');
  assert.equal(clock.snapshot().remaining.w, 60_000);
  advance(9_000);
  clock.press('b');
  assert.equal(clock.snapshot().remaining.b, 56_000);
  assert.equal(clock.move('e4').error, 'move log is off');
});

test('clock: rituals — handshake, claims, take-back and seal', async () => {
  const { clock } = fakeClock({ rituals: { handshake: true } });
  assert.match(clock.start().error, /handshake/);
  clock.ready('w'); clock.ready('b');
  assert.equal(clock.start().ok, true);
  for (const m of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1']) clock.move(m);
  assert.equal(clock.snapshot().over, null);
  clock.move('Ng8');
  assert.equal(clock.snapshot().over.reason, 'threefold repetition');
  assert.equal(clock.takeBack().ok, true);
  assert.equal(clock.snapshot().over, null);
  assert.equal(clock.snapshot().paused, true);
  clock.pause(false);
  clock.move('Ng8');
  const seal = await clock.seal();
  assert.match(seal, /^[0-9a-f]{64}$/);
  const pgn = clock.pgn();
  assert.match(pgn, /\[Ritual "handshake seal arbiter-claims"\]/);
  assert.match(pgn, new RegExp(`\\[Seal "sha256:${seal}"\\]`));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clock.pgn({ includeSeal: false })));
  assert.equal(Buffer.from(digest).toString('hex'), seal, 'seal covers the PGN without its Seal tag');
  assert.throws(() => fakeClock({ base: 10 }), /invalid time control/);
});

test('reference agents only play legal moves and finish games', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const { clock } = fakeClock({ base: 600_000 });
  clock.start();
  const agents = { w: randomAgent({ random }), b: greedyAgent({ random }) };
  for (let i = 0; i < 400 && !clock.snapshot().over; i++) {
    const s = clock.snapshot();
    const san = agents[s.position.turn].choose(s.position);
    assert.equal(clock.move(san, 'agent').ok, true, san);
  }
  const s = clock.snapshot();
  assert.ok(s.moves.length > 10);
  const replay = replayPGN(parsePGN(clock.pgn()));
  assert.equal(replay.error, null);
  assert.equal(replay.plies.length, s.moves.length);
  const feed = feedAgent(['e4', 'e5']);
  assert.deepEqual([feed.choose(), feed.choose(), feed.choose()], ['e4', 'e5', null]);
  assert.ok(legalMoves(fromFEN()).length === 20);
});

test('bridge isolates matches, validates envelopes and only serves Bridge sides', () => {
  const { clock } = fakeClock();
  const match = 'a'.repeat(32), other = 'b'.repeat(32);
  const sides = { w: 'human', b: 'bridge' };
  assert.throws(() => createBridgeHandler(clock, { controllerOf: () => 'bridge' }), /match id is required/);
  const handle = createBridgeHandler(clock, { controllerOf: (s) => sides[s], match });
  const replies = [];
  const send = (extra) => handle({ ragbaz: 'chess', protocol: PROTOCOL, match, ...extra }, (m) => replies.push(m));
  send({ type: 'hello' });
  assert.equal(replies.at(-1).type, 'snapshot');
  assert.equal(replies.at(-1).match, match);
  assert.equal(replies.at(-1).legal.length, 20);
  clock.start();
  send({ type: 'move', side: 'w', move: 'e4' });
  assert.match(replies.at(-1).error, /not set to Bridge/);
  clock.move('e4');
  send({ type: 'move', side: 'b', move: 'Ke7' });
  assert.match(replies.at(-1).error, /illegal/, 'the clock still checks the rules');
  send({ type: 'move', side: 'b', move: 'e5' });
  assert.equal(replies.at(-1).type, 'snapshot');
  send({ type: 'move', side: 'b', move: 'e6' });
  assert.match(replies.at(-1).error, /not your turn/);
  const count = replies.length;
  // Ignored without a reply: other matches, other protocols, snapshots, malformed envelopes.
  handle({ ragbaz: 'chess', protocol: PROTOCOL, match: other, type: 'move', side: 'b', move: 'Nc6' }, (m) => replies.push(m));
  handle({ ragbaz: 'chess', protocol: 'ragbaz-chess/0', match, type: 'hello' }, (m) => replies.push(m));
  for (const extra of [{ type: 'snapshot' }, { type: 'move', side: 'b', move: 7 }, { type: 'move', side: 'x', move: 'Nc6' }, { type: 'move', side: 'b', move: 'N'.repeat(17) }, { type: 'hello', admin: true }, { type: 'eval' }]) send(extra);
  handle(null, (m) => replies.push(m));
  assert.equal(replies.length, count);
  assert.equal(clock.snapshot().moves.at(-1).source, 'bridge');
});

function squareOf(move) {
  const name = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
  return move ? `${name(move.from)}-${name(move.to)}` : null;
}

test('review: snapshots are frozen copies; consumers cannot change the game', () => {
  const { clock } = fakeClock();
  clock.start(); clock.move('e4');
  const s = clock.snapshot();
  assert.ok(Object.isFrozen(s) && Object.isFrozen(s.position.board) && Object.isFrozen(s.moves[0]));
  assert.throws(() => { s.position.board[12] = 'P'; }, TypeError);
  assert.throws(() => { s.remaining.w = 1; }, TypeError);
  clock.resign('b');
  const over = clock.snapshot();
  assert.throws(() => { over.over.result = '0-1'; }, TypeError);
  assert.equal(clock.snapshot().over.result, '1-0');
  assert.equal(clock.snapshot().position.board[12], null, 'e2 is empty because the pawn moved, not because a snapshot was edited');
  assert.equal(clock.snapshot().position.board[28], 'P');
  assert.throws(() => { clock.legal()[0].to = 0; }, TypeError);
});

test('review: a seal never attaches to a different game', async () => {
  const finished = (moves) => { const { clock } = fakeClock(); clock.start(); for (const m of moves) clock.move(m); return clock; };
  const fools = ['f3', 'e5', 'g4', 'Qh4#'];
  // Reset while the digest is pending.
  let clock = finished(fools);
  let pending = clock.seal(); clock.reset();
  assert.equal(await pending, null); assert.equal(clock.snapshot().seal, null);
  // Take back while pending.
  clock = finished(fools);
  pending = clock.seal(); clock.takeBack();
  assert.equal(await pending, null); assert.equal(clock.snapshot().seal, null);
  // Same-length replacement: reset and finish a different game of four plies.
  clock = finished(fools);
  pending = clock.seal(); clock.reset(); clock.start();
  for (const m of ['f4', 'e5', 'g4', 'Qh4#']) clock.move(m);
  assert.equal(await pending, null, 'the old digest is discarded');
  assert.equal(clock.snapshot().seal, null);
  const fresh = await clock.seal();
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(clock.pgn({ includeSeal: false })))).toString('hex');
  assert.equal(fresh, digest);
});

test('review: repetition ignores an en passant square with no legal capture', () => {
  const { clock } = fakeClock();
  clock.start();
  // 1.e4 leaves e3 as the en passant square, but no black pawn can capture.
  for (const m of ['e4', 'Nf6', 'Nf3', 'Ng8', 'Ng1', 'Nf6', 'Nf3', 'Ng8']) clock.move(m);
  assert.equal(clock.snapshot().over, null);
  clock.move('Ng1');
  assert.equal(clock.snapshot().over?.reason, 'threefold repetition', 'third occurrence of the position after 1.e4');
  // A capturable en passant square still distinguishes positions.
  const a = fromFEN('4k3/8/8/8/3p4/8/4P3/4K3 w - - 0 1');
  const afterDouble = play(a, parseMove(a, 'e4'));
  assert.match(positionKey(afterDouble), / e3$/);
  assert.match(positionKey(fromFEN('4k3/8/8/8/3pP3/8/8/4K3 b - - 0 1')), / -$/);
});

test('review: a flag falling against a bare king is a draw', () => {
  let t = 0;
  const clock = createChessClock({ now: () => t, base: 1_000, increment: 0, fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1' });
  clock.start(); t += 2_000;
  assert.deepEqual(clock.tick().over, { reason: 'White ran out of time; Black has a bare king', result: '1/2-1/2' });
  const other = createChessClock({ now: () => t, base: 1_000, increment: 0, fen: '4k3/8/8/8/8/8/8/R3K3 w - - 0 1' });
  other.start(); other.move('Ra2'); t += 2_000;
  assert.equal(other.tick().over.result, '1-0', 'black flags while white still has a rook');
});
