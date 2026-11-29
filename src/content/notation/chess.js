// Chess typesetting: board diagrams and validated game scores in figurine
// algebraic notation. Every move is replayed through the rules engine; an
// illegal move stops validation visibly instead of printing a wrong game.
import { fromFEN, toFEN, parseMove, play, squareIndex, isWhite, FILES, START_FEN } from '../../chess/engine.js';
import { parsePGN, replayPGN } from '../../chess/pgn.js';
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

function diagram(attrs, body) {
  let pos = fromFEN(attrs.fen || START_FEN), last = null;
  const tokens = body.trim() ? body.trim().split(/\s+/) : [];
  if (tokens.length > CHESS_LIMITS.plies * 2) fail(`more than ${CHESS_LIMITS.plies} moves in a diagram`);
  for (const token of tokens) {
    if (/^\d+\.+$/.test(token) || /^(1-0|0-1|1\/2-1\/2|\*)$/.test(token)) continue;
    const text = token.replace(/^\d+\.+/, '');
    const move = parseMove(pos, text);
    if (!move) fail(`illegal move "${text}" at ${pos.full}${pos.turn === 'w' ? '.' : '…'}`);
    last = move; pos = play(pos, move);
  }
  const marks = attrs.highlight
    ? attrs.highlight.split(/[\s,]+/).map((sq) => { if (!/^[a-h][1-8]$/.test(sq)) fail(`@highlight expects squares like e4, got "${sq}"`); return squareIndex(sq); })
    : last ? [last.from, last.to] : [];
  return el('figure', {}, [boardTree(pos, { flip: flag(attrs.flip), marks }), caption(attrs.caption)]);
}

function game(attrs, body, diagnose) {
  const parsed = parsePGN(body);
  const plies = parsed.tokens.filter((t) => t.kind === 'move').length;
  const diagrams = parsed.tokens.filter((t) => t.kind === 'comment' && t.value.replace(/\[%[^\]]*\]/g, '').trim() === '#').length;
  if (plies > CHESS_LIMITS.plies) fail(`a game score may have at most ${CHESS_LIMITS.plies} half-moves (found ${plies})`);
  if (diagrams > CHESS_LIMITS.diagrams) fail(`a game score may place at most ${CHESS_LIMITS.diagrams} diagrams (found ${diagrams})`);
  const game = replayPGN(parsed, { fen: attrs.fen });
  const { tags } = parsed;
  const moves = [];
  let needNumber = true;
  for (const event of game.events) {
    if (event.kind === 'ply') {
      const p = event.ply;
      if (p.side === 'w') moves.push(el('strong', { class: 'move-number' }, [`${p.number}.`]));
      else if (needNumber) moves.push(el('strong', { class: 'move-number' }, [`${p.number}…`]));
      moves.push(figurineTree(p.san));
      if (p.clock) moves.push(el('span', { class: 'move-clock' }, [p.clock.replace(/^0:0?/, '')]));
      moves.push(' ');
      needNumber = false;
    } else if (event.kind === 'nag') moves.splice(moves.length - 1, 0, el('span', { class: 'annotation' }, [event.text]));
    else if (event.kind === 'comment') { moves.push(el('em', { class: 'move-comment' }, [event.text]), ' '); needNumber = true; }
    else if (event.kind === 'variation') { moves.push(el('span', { class: 'move-variation' }, [`(${event.text.trim()})`]), ' '); needNumber = true; }
    else if (event.kind === 'diagram') {
      moves.push(el('span', { class: 'inline-diagram' }, [boardTree(event.position, { marks: event.lastMove ? [event.lastMove.from, event.lastMove.to] : [] })]));
      needNumber = true;
    } else if (event.kind === 'result') moves.push(el('strong', { class: 'result' }, [event.text]));
  }
  if (game.error) {
    const where = `${game.error.number}${game.error.side === 'w' ? '.' : '…'}`;
    diagnose(`Chess: illegal or unreadable move "${game.error.text}" at ${where}`);
    moves.push(el('span', { class: 'illegal' }, [game.error.text]), el('strong', { class: 'refusal-note' }, [` Validation stopped at ${where} — "${game.error.text}" is not a legal move.`]));
  }
  const players = el('p', { class: 'chess-players' }, [
    el('span', { class: 'player white' }, [tags.White || 'White']), ' ', el('strong', { class: 'result' }, [game.result]), ' ', el('span', { class: 'player black' }, [tags.Black || 'Black']),
  ]);
  const meta = [tags.Event, tags.Site, tags.Date, tags.TimeControl && `time control ${tags.TimeControl}`].filter((x) => x && x !== '?' && x !== '????.??.??');
  const last = game.plies.at(-1);
  const final = attrs.final === 'false' || !last ? null
    : boardTree(game.final, { marks: [last.move.from, last.move.to], label: `Final position after ${game.plies.length} half-moves` });
  return el('figure', {}, [
    el('div', { class: 'chess-game' }, [
      players,
      meta.length ? el('p', { class: 'chess-meta' }, [meta.join(' · ')]) : null,
      el('p', { class: 'chess-moves' }, moves),
      final,
      tags.Seal ? el('p', { class: 'chess-seal' }, [`Sealed ${tags.Seal}`]) : null,
    ]),
    caption(attrs.caption || (final ? `Final position after ${game.plies.length} half-moves${tags.Termination ? ` — ${tags.Termination}` : ''}.` : '')),
  ]);
}

export const plugin = Object.freeze({
  id: 'chess',
  version: '1',
  formats: ['chess', 'pgn'],
  attributes: { chess: ['fen', 'flip', 'highlight', 'caption'], pgn: ['fen', 'final', 'caption'] },
  render(format, body, attrs, { diagnose = () => {} } = {}) {
    return format === 'pgn' ? game(attrs, body, diagnose) : diagram(attrs, body);
  },
  renderInline(prefix, text) {
    if (!/^(?:[KQRBN♔♕♖♗♘]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?[!?]{0,2}$/.test(text.trim())) fail(`"${text}" is not a SAN move`);
    return figurineTree(text.trim().replace(/[♔♕♖♗♘]/, (c) => ({ '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N' })[c]));
  },
});
export default plugin;
