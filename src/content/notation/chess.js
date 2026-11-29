// Chess typesetting: board diagrams and validated game scores in figurine
// algebraic notation. Every move is replayed through the rules engine; an
// illegal move stops validation visibly instead of printing a wrong game.
import { fromFEN, toFEN, parseMove, play, toSAN, squareIndex, squareName, isWhite, FILES, START_FEN } from '../../chess/engine.js';
import { parsePGN, replayPGN, exportPGN } from '../../chess/pgn.js';
import { el, n, fail, flag, caption, SYMBOL_FONT, TEXT_FONT } from './tree.js';

const GLYPH = { K: '♚︎', Q: '♛︎', R: '♜︎', B: '♝︎', N: '♞︎', P: '♟︎' };
const FIGURINE = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };
// Work bounds per block, before the generic output budget.
export const CHESS_LIMITS = Object.freeze({ plies: 600, diagrams: 16 });
const COLORS = { light: '#ecdcc2', dark: '#ae865c', mark: '#e7c55a', frame: '#3a2418', ink: '#1b1612', paper: '#ffffff', muted: '#6b625a' };

/** Static SVG board. 40-unit squares, coordinates outside the frame. */
export function boardTree(pos, { flip = false, marks = [], label } = {}) {
  const Z = 40, M = 16, children = [el('title', {}, [label || `Chess position ${toFEN(pos)}`])];
  for (let i = 0; i < 64; i++) {
    const row = i >> 3, col = i & 7, rank = flip ? row : 7 - row, file = flip ? 7 - col : col, sq = rank * 8 + file;
    const x = M + col * Z, y = row * Z, light = (rank + file) % 2 === 1, marked = marks.includes(sq);
    children.push(el('rect', { x: n(x), y: n(y), width: n(Z), height: n(Z), fill: marked ? COLORS.mark : light ? COLORS.light : COLORS.dark, class: `square ${marked ? 'marked' : light ? 'light' : 'dark'}` }));
    const p = pos.board[sq];
    if (p) {
      const white = isWhite(p);
      children.push(el('text', { x: n(x + Z / 2), y: n(y + Z * 0.78), 'font-size': '32', 'text-anchor': 'middle', 'font-family': SYMBOL_FONT, fill: white ? COLORS.paper : COLORS.ink, ...(white ? { stroke: COLORS.ink, 'stroke-width': '1.4', 'paint-order': 'stroke' } : {}), class: `piece ${white ? 'white' : 'black'}` }, [GLYPH[p.toUpperCase()]]));
    }
  }
  for (let k = 0; k < 8; k++) {
    children.push(el('text', { x: n(M / 2), y: n(k * Z + Z / 2 + 4), 'font-size': '10', 'text-anchor': 'middle', 'font-family': TEXT_FONT, fill: COLORS.muted, class: 'coordinate' }, [String(flip ? k + 1 : 8 - k)]));
    children.push(el('text', { x: n(M + k * Z + Z / 2), y: n(8 * Z + 12), 'font-size': '10', 'text-anchor': 'middle', 'font-family': TEXT_FONT, fill: COLORS.muted, class: 'coordinate' }, [FILES[flip ? 7 - k : k]]));
  }
  children.push(el('rect', { x: n(M), y: '0', width: n(8 * Z), height: n(8 * Z), fill: 'none', stroke: COLORS.frame, 'stroke-width': '3', class: 'frame' }));
  // Side-to-move marker beside the mover's edge.
  const bottom = (pos.turn === 'w') !== flip;
  children.push(el('circle', { cx: n(M + 8 * Z + 7), cy: n(bottom ? 8 * Z - 7 : 7), r: '4.5', fill: pos.turn === 'w' ? COLORS.paper : COLORS.ink, stroke: COLORS.ink, 'stroke-width': '1', class: 'turn' }));
  return el('svg', { viewBox: `0 0 ${M + 8 * Z + 14} ${8 * Z + 16}`, width: String(M + 8 * Z + 14), height: String(8 * Z + 16), role: 'img', class: 'chess-board' }, children);
}

/** Figurine SAN: piece letters become glyphs, the rest stays text. */
export function figurineTree(san) {
  const parts = [];
  const m = /^([KQRBN])?(.*?)(?:=([QRBN]))?([+#]?)$/.exec(san) || [null, null, san, null, ''];
  if (m[1]) parts.push(el('span', { class: 'figurine' }, [FIGURINE[m[1]]]));
  parts.push(m[2]);
  if (m[3]) parts.push('=', el('span', { class: 'figurine' }, [FIGURINE[m[3]]]));
  if (m[4]) parts.push(m[4]);
  return el('span', { class: 'move' }, parts);
}

// ---- Semantic model: ragbaz.notation.chess/1 -------------------------------
// Plain JSON: positions as FEN, squares as names. Parsing replays every move
// through the rules engine; rendering works from the model alone, so a host
// can inspect, validate, export or attest a model without rendering it.
export const MODEL_SCHEMA = 'ragbaz.notation.chess/1';
export const VALIDATION_SCOPE = Object.freeze({
  chess: 'Each move is legal from the stated start position (default: the initial position). Nothing about who played, when, or the result is checked.',
  pgn: 'Each move is legal from the stated start position, up to the first illegal or unreadable move. Tags, clock times, comments, results and variations are recorded as written, not verified.',
});
const SQ = (square) => squareName(square);

function parseDiagram(attrs, body) {
  const start = fromFEN(attrs.fen || START_FEN);
  let pos = start, last = null, error = null;
  const tokens = body.trim() ? body.trim().split(/\s+/) : [];
  if (tokens.length > CHESS_LIMITS.plies * 2) fail(`more than ${CHESS_LIMITS.plies} moves in a diagram`);
  const moves = [];
  for (const token of tokens) {
    if (/^\d+\.+$/.test(token) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) continue;
    const text = token.replace(/^\d+\.+/, '');
    const move = parseMove(pos, text);
    if (!move) { error = { number: pos.full, side: pos.turn, text: text.slice(0, 16) }; break; }
    moves.push({ san: toSAN(pos, move), from: SQ(move.from), to: SQ(move.to) });
    last = move; pos = play(pos, move);
  }
  const highlight = attrs.highlight
    ? attrs.highlight.split(/[\s,]+/).map((sq) => { if (!/^[a-h][1-8]$/.test(sq)) fail(`@highlight expects squares like e4, got "${sq}"`); return sq; })
    : null;
  return {
    schema: MODEL_SCHEMA, kind: 'diagram', start: toFEN(start), moves, final: toFEN(pos), error,
    marks: highlight || (last ? [SQ(last.from), SQ(last.to)] : []), flip: flag(attrs.flip), caption: attrs.caption || null,
  };
}

function parseGame(attrs, body) {
  const parsed = parsePGN(body);
  const plies = parsed.tokens.filter((t) => t.kind === 'move').length;
  const diagrams = parsed.tokens.filter((t) => t.kind === 'comment' && t.value.replace(/\[%[^\]]*\]/g, '').trim() === '#').length;
  if (plies > CHESS_LIMITS.plies) fail(`a game score may have at most ${CHESS_LIMITS.plies} half-moves (found ${plies})`);
  if (diagrams > CHESS_LIMITS.diagrams) fail(`a game score may place at most ${CHESS_LIMITS.diagrams} diagrams (found ${diagrams})`);
  const game = replayPGN(parsed, { fen: attrs.fen });
  const events = game.events.map((event) => {
    if (event.kind === 'ply') {
      const p = event.ply;
      return { kind: 'ply', number: p.number, side: p.side, san: p.san, from: SQ(p.move.from), to: SQ(p.move.to), fen: toFEN(p.after), ...(p.clock ? { clock: p.clock } : {}), ...(p.elapsed ? { elapsed: p.elapsed } : {}), ...(p.source ? { source: p.source } : {}) };
    }
    if (event.kind === 'diagram') return { kind: 'diagram', fen: toFEN(event.position), lastMove: event.lastMove ? [SQ(event.lastMove.from), SQ(event.lastMove.to)] : null };
    return { kind: event.kind, text: event.text };
  });
  return {
    schema: MODEL_SCHEMA, kind: 'game', tags: { ...parsed.tags }, start: toFEN(game.start), events, final: toFEN(game.final),
    plies: game.plies.length, result: game.result, error: game.error ? { number: game.error.number, side: game.error.side, text: String(game.error.text).slice(0, 16) } : null,
    showFinal: attrs.final !== 'false', caption: attrs.caption || null,
  };
}

function validateModel(model) {
  if (!model.error) return [];
  const where = `${model.error.number}${model.error.side === 'w' ? '.' : '…'}`;
  // A diagram with an illegal move is refused; a game score renders up to it.
  return [model.kind === 'diagram'
    ? { code: 'chess.illegal-move', severity: 'error', message: `illegal move "${model.error.text}" at ${where}` }
    : { code: 'chess.illegal-move', severity: 'warning', message: `Chess: illegal or unreadable move "${model.error.text}" at ${where}`, location: { ply: model.plies + 1 } }];
}

function describeModel(model) {
  if (model.kind === 'diagram') return { title: 'Chess diagram', summary: `Position after ${model.moves.length} half-moves${model.error ? ' (stopped at an illegal move)' : ''}`, counts: { plies: model.moves.length } };
  const t = model.tags;
  return {
    title: `${t.White || 'White'} – ${t.Black || 'Black'}`,
    summary: `${model.plies} half-moves, result ${model.result}${model.error ? '; validation stopped at an illegal move' : ''}`,
    counts: { plies: model.plies, diagrams: model.events.filter((e) => e.kind === 'diagram').length, comments: model.events.filter((e) => e.kind === 'comment').length },
  };
}

function exportModel(model) {
  const sans = model.kind === 'diagram' ? model.moves.map((m) => m.san) : model.events.filter((e) => e.kind === 'ply').map((e) => e.san);
  const positions = model.kind === 'diagram' ? [] : model.events.filter((e) => e.kind === 'ply').map((e) => e.fen);
  const startPos = fromFEN(model.start);
  let side = startPos.turn, number = startPos.full;
  const moves = sans.map((san) => { const m = { side, number, san }; if (side === 'b') number++; side = side === 'w' ? 'b' : 'w'; return m; });
  const tags = { ...(model.tags || {}), ...(model.start !== START_FEN ? { SetUp: '1', FEN: model.start } : {}) };
  return { schema: 'ragbaz.notation.chess.export/1', start: model.start, final: model.final, moves: sans, positions, pgn: exportPGN({ tags, moves, result: model.result || '*' }), complete: !model.error };
}

const marksOf = (squares) => (squares || []).map(squareIndex);

function renderDiagram(model) {
  if (model.error) fail(validateModel(model)[0].message);
  return el('figure', {}, [boardTree(fromFEN(model.final), { flip: model.flip, marks: marksOf(model.marks) }), caption(model.caption)]);
}

function renderGame(model) {
  const { tags } = model;
  const moves = [];
  let needNumber = true;
  for (const event of model.events) {
    if (event.kind === 'ply') {
      if (event.side === 'w') moves.push(el('strong', { class: 'move-number' }, [`${event.number}.`]));
      else if (needNumber) moves.push(el('strong', { class: 'move-number' }, [`${event.number}…`]));
      moves.push(figurineTree(event.san));
      if (event.clock) moves.push(el('span', { class: 'move-clock' }, [event.clock.replace(/^0:0?/, '')]));
      moves.push(' ');
      needNumber = false;
    } else if (event.kind === 'nag') moves.splice(moves.length - 1, 0, el('span', { class: 'annotation' }, [event.text]));
    else if (event.kind === 'comment') { moves.push(el('em', { class: 'move-comment' }, [event.text]), ' '); needNumber = true; }
    else if (event.kind === 'variation') { moves.push(el('span', { class: 'move-variation' }, [`(${event.text.trim()})`]), ' '); needNumber = true; }
    else if (event.kind === 'diagram') {
      moves.push(el('span', { class: 'inline-diagram' }, [boardTree(fromFEN(event.fen), { marks: marksOf(event.lastMove) })]));
      needNumber = true;
    } else if (event.kind === 'result') moves.push(el('strong', { class: 'result' }, [event.text]));
  }
  if (model.error) {
    const where = `${model.error.number}${model.error.side === 'w' ? '.' : '…'}`;
    moves.push(el('span', { class: 'illegal' }, [model.error.text]), el('strong', { class: 'refusal-note' }, [` Validation stopped at ${where} — "${model.error.text}" is not a legal move.`]));
  }
  const players = el('p', { class: 'chess-players' }, [
    el('span', { class: 'player white' }, [tags.White || 'White']), ' ', el('strong', { class: 'result' }, [model.result]), ' ', el('span', { class: 'player black' }, [tags.Black || 'Black']),
  ]);
  const meta = [tags.Event, tags.Site, tags.Date, tags.TimeControl && `time control ${tags.TimeControl}`].filter((x) => x && x !== '?' && x !== '????.??.??');
  const last = [...model.events].reverse().find((e) => e.kind === 'ply');
  const final = !model.showFinal || !last ? null
    : boardTree(fromFEN(model.final), { marks: marksOf([last.from, last.to]), label: `Final position after ${model.plies} half-moves` });
  return el('figure', {}, [
    el('div', { class: 'chess-game' }, [
      players,
      meta.length ? el('p', { class: 'chess-meta' }, [meta.join(' · ')]) : null,
      el('p', { class: 'chess-moves' }, moves),
      final,
      tags.Seal ? el('p', { class: 'chess-seal' }, [`Sealed ${tags.Seal}`]) : null,
    ]),
    caption(model.caption || (final ? `Final position after ${model.plies} half-moves${tags.Termination ? ` — ${tags.Termination}` : ''}.` : '')),
  ]);
}

export const plugin = Object.freeze({
  id: 'chess',
  version: '1',
  formats: ['chess', 'pgn'],
  attributes: { chess: ['fen', 'flip', 'highlight', 'caption'], pgn: ['fen', 'final', 'caption'] },
  model: { schema: MODEL_SCHEMA, scope: VALIDATION_SCOPE },
  capabilities: [],
  parse: (format, body, attrs) => (format === 'pgn' ? parseGame(attrs, body) : parseDiagram(attrs, body)),
  validate: validateModel,
  describe: describeModel,
  renderStatic: (model) => (model.kind === 'game' ? renderGame(model) : renderDiagram(model)),
  exportData: exportModel,
  /** Compatibility path: parse → validate → renderStatic. */
  render(format, body, attrs, { diagnose = () => {} } = {}) {
    const model = plugin.parse(format, body, attrs);
    for (const d of validateModel(model)) if (d.severity === 'warning') diagnose(d.message);
    return plugin.renderStatic(model);
  },
  renderInline(prefix, text) {
    if (!/^(?:[KQRBN♔♕♖♗♘]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?[!?]{0,2}$/.test(text.trim())) fail(`"${text}" is not a SAN move`);
    return figurineTree(text.trim().replace(/[♔♕♖♗♘]/, (c) => ({ '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N' })[c]));
  },
});
export default plugin;
