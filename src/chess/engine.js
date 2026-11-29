// Library-free chess rules: FEN, legal move generation, SAN in and out.
// Pure functions over plain data; no DOM, I/O or timers. Positions are
// immutable — `play` returns a new position.

export const FILES = 'abcdefgh';
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const squareName = (square) => FILES[square & 7] + ((square >> 3) + 1);
export const squareIndex = (name) => (name.charCodeAt(0) - 97) + (name.charCodeAt(1) - 49) * 8;
export const isWhite = (piece) => !!piece && piece === piece.toUpperCase();
export const colorOf = (piece) => (piece ? (isWhite(piece) ? 'w' : 'b') : null);

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const at = (file, rank) => (file >= 0 && file < 8 && rank >= 0 && rank < 8 ? rank * 8 + file : -1);
const CORNER_RIGHTS = { 0: 'Q', 7: 'K', 56: 'q', 63: 'k' };

/** Parse FEN. Refuses malformed boards rather than guessing. */
export function fromFEN(fen = START_FEN) {
  if (typeof fen !== 'string' || fen.length > 120) throw new Error('FEN refused: expected a bounded string');
  const [placement, turn = 'w', castle = '-', ep = '-', half = '0', full = '1'] = fen.trim().split(/\s+/);
  const ranks = (placement || '').split('/');
  if (ranks.length !== 8) throw new Error('FEN refused: eight ranks required');
  const board = Array(64).fill(null);
  ranks.forEach((row, index) => {
    const rank = 7 - index;
    let file = 0;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) file += Number(ch);
      else if (/[pnbrqkPNBRQK]/.test(ch) && file < 8) board[rank * 8 + file++] = ch;
      else throw new Error(`FEN refused: unexpected "${ch}"`);
    }
    if (file !== 8) throw new Error('FEN refused: each rank must cover eight files');
  });
  if (board.filter((p) => p === 'K').length !== 1 || board.filter((p) => p === 'k').length !== 1) throw new Error('FEN refused: exactly one king per side');
  if (!/^[wb]$/.test(turn) || !/^(-|K?Q?k?q?)$/.test(castle) || !/^(-|[a-h][36])$/.test(ep) || !/^\d{1,4}$/.test(half) || !/^\d{1,4}$/.test(full)) throw new Error('FEN refused: invalid side, castling, en passant or counters');
  return { board, turn, castle: castle === '-' ? '' : castle, ep: ep === '-' ? -1 : squareIndex(ep), half: Number(half), full: Math.max(1, Number(full)) };
}

export function toFEN(pos) {
  let out = '';
  for (let rank = 7; rank >= 0; rank--) {
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const p = pos.board[rank * 8 + file];
      if (!p) empty++;
      else { if (empty) { out += empty; empty = 0; } out += p; }
    }
    if (empty) out += empty;
    if (rank) out += '/';
  }
  return `${out} ${pos.turn} ${pos.castle || '-'} ${pos.ep < 0 ? '-' : squareName(pos.ep)} ${pos.half} ${pos.full}`;
}

/** Repetition key (FIDE 9.2.3): placement, side to move, castling rights and
 * en passant — the en passant square counts only when a legal en passant
 * capture actually exists, so a double pawn step that cannot be captured does
 * not make an otherwise identical position different. */
export function positionKey(pos) {
  const [placement, turn, castle] = toFEN(pos).split(' ');
  const ep = pos.ep >= 0 && legalMoves(pos).some((m) => m.enPassant) ? squareName(pos.ep) : '-';
  return `${placement} ${turn} ${castle} ${ep}`;
}

export function isAttacked(pos, square, by) {
  const f = square & 7, r = square >> 3, white = by === 'w', b = pos.board;
  const dir = white ? -1 : 1;
  for (const df of [-1, 1]) { const t = at(f + df, r + dir); if (t >= 0 && b[t] === (white ? 'P' : 'p')) return true; }
  for (const [x, y] of KNIGHT) { const t = at(f + x, r + y); if (t >= 0 && b[t] === (white ? 'N' : 'n')) return true; }
  for (const [x, y] of KING) { const t = at(f + x, r + y); if (t >= 0 && b[t] === (white ? 'K' : 'k')) return true; }
  const slides = (dirs, set) => dirs.some(([x, y]) => {
    for (let nf = f + x, nr = r + y; ; nf += x, nr += y) {
      const t = at(nf, nr);
      if (t < 0) return false;
      if (b[t]) return colorOf(b[t]) === by && set.includes(b[t].toUpperCase());
    }
  });
  return slides(DIAGONAL, 'BQ') || slides(ORTHOGONAL, 'RQ');
}

function pseudoMoves(pos) {
  const moves = [], me = pos.turn, them = me === 'w' ? 'b' : 'w', b = pos.board;
  for (let from = 0; from < 64; from++) {
    const piece = b[from];
    if (!piece || colorOf(piece) !== me) continue;
    const f = from & 7, r = from >> 3, P = piece.toUpperCase();
    const add = (to, extra) => moves.push({ from, to, piece: P, capture: b[to], ...extra });
    if (P === 'P') {
      const d = me === 'w' ? 1 : -1, home = me === 'w' ? 1 : 6, last = me === 'w' ? 7 : 0;
      const push = (to, extra) => { if (to >> 3 === last) for (const q of 'QRBN') add(to, { ...extra, promotion: q }); else add(to, extra); };
      const one = at(f, r + d);
      if (one >= 0 && !b[one]) {
        push(one);
        const two = at(f, r + 2 * d);
        if (r === home && !b[two]) add(two, { double: true });
      }
      for (const df of [-1, 1]) {
        const t = at(f + df, r + d);
        if (t < 0) continue;
        if (b[t] && colorOf(b[t]) === them) push(t);
        else if (t === pos.ep) add(t, { enPassant: true, capture: me === 'w' ? 'p' : 'P' });
      }
    } else if (P === 'N' || P === 'K') {
      for (const [x, y] of P === 'N' ? KNIGHT : KING) { const t = at(f + x, r + y); if (t >= 0 && colorOf(b[t]) !== me) add(t); }
      if (P === 'K') {
        const rank = me === 'w' ? 0 : 7, rook = me === 'w' ? 'R' : 'r', base = rank * 8;
        if (from === base + 4 && !isAttacked(pos, from, them)) {
          if (pos.castle.includes(me === 'w' ? 'K' : 'k') && !b[base + 5] && !b[base + 6] && !isAttacked(pos, base + 5, them) && b[base + 7] === rook) add(base + 6, { castle: 'K' });
          if (pos.castle.includes(me === 'w' ? 'Q' : 'q') && !b[base + 3] && !b[base + 2] && !b[base + 1] && !isAttacked(pos, base + 3, them) && b[base] === rook) add(base + 2, { castle: 'Q' });
        }
      }
    } else {
      for (const [x, y] of P === 'B' ? DIAGONAL : P === 'R' ? ORTHOGONAL : [...DIAGONAL, ...ORTHOGONAL]) {
        for (let nf = f + x, nr = r + y; ; nf += x, nr += y) {
          const t = at(nf, nr);
          if (t < 0) break;
          if (b[t]) { if (colorOf(b[t]) === them) add(t); break; }
          add(t);
        }
      }
    }
  }
  return moves;
}

/** Apply a move from `legalMoves` and return the next position. */
export function play(pos, move) {
  const board = pos.board.slice(), me = pos.turn;
  let piece = board[move.from];
  board[move.from] = null;
  if (move.enPassant) board[move.to + (me === 'w' ? -8 : 8)] = null;
  if (move.promotion) piece = me === 'w' ? move.promotion : move.promotion.toLowerCase();
  board[move.to] = piece;
  if (move.castle) {
    const base = me === 'w' ? 0 : 56;
    if (move.castle === 'K') { board[base + 5] = board[base + 7]; board[base + 7] = null; }
    else { board[base + 3] = board[base]; board[base] = null; }
  }
  let castle = pos.castle;
  if (move.piece === 'K') castle = castle.replace(me === 'w' ? /[KQ]/g : /[kq]/g, '');
  for (const square of [move.from, move.to]) if (CORNER_RIGHTS[square]) castle = castle.replace(CORNER_RIGHTS[square], '');
  return {
    board, castle,
    turn: me === 'w' ? 'b' : 'w',
    ep: move.double ? (move.from + move.to) / 2 : -1,
    half: move.piece === 'P' || move.capture ? 0 : pos.half + 1,
    full: pos.full + (me === 'b' ? 1 : 0),
  };
}

export const kingSquare = (pos, side) => pos.board.indexOf(side === 'w' ? 'K' : 'k');
export const inCheck = (pos, side = pos.turn) => isAttacked(pos, kingSquare(pos, side), side === 'w' ? 'b' : 'w');
export const legalMoves = (pos) => pseudoMoves(pos).filter((m) => !inCheck(play(pos, m), pos.turn));

/** Standard Algebraic Notation with minimal disambiguation and check marks. */
export function toSAN(pos, move, all = legalMoves(pos)) {
  let san;
  if (move.castle) san = move.castle === 'K' ? 'O-O' : 'O-O-O';
  else if (move.piece === 'P') san = (move.capture ? FILES[move.from & 7] + 'x' : '') + squareName(move.to) + (move.promotion ? '=' + move.promotion : '');
  else {
    const rivals = all.filter((o) => o.piece === move.piece && o.to === move.to && o.from !== move.from);
    let hint = '';
    if (rivals.length) {
      const sameFile = rivals.some((o) => (o.from & 7) === (move.from & 7));
      const sameRank = rivals.some((o) => o.from >> 3 === move.from >> 3);
      hint = !sameFile ? FILES[move.from & 7] : !sameRank ? String((move.from >> 3) + 1) : squareName(move.from);
    }
    san = move.piece + hint + (move.capture ? 'x' : '') + squareName(move.to);
  }
  const next = play(pos, move);
  if (inCheck(next)) san += legalMoves(next).length ? '+' : '#';
  return san;
}

const FIGURINE_IN = { '♔': 'K', '♚': 'K', '♕': 'Q', '♛': 'Q', '♖': 'R', '♜': 'R', '♗': 'B', '♝': 'B', '♘': 'N', '♞': 'N', '♙': '', '♟': '' };

/** Accepts SAN (strict or lenient), long algebraic, UCI and figurine input.
 * Returns the legal move or null; never guesses between ambiguous moves. */
export function parseMove(pos, input) {
  const all = legalMoves(pos);
  let text = String(input ?? '').trim().replace(/[︎️]/g, '');
  if (!text || text.length > 16) return null;
  const uci = /^([a-h][1-8])-?([a-h][1-8])([qrbn])?$/i.exec(text);
  if (uci) {
    const from = squareIndex(uci[1].toLowerCase()), to = squareIndex(uci[2].toLowerCase()), promo = (uci[3] || 'q').toUpperCase();
    return all.find((m) => m.from === from && m.to === to && (!m.promotion || m.promotion === promo)) || null;
  }
  text = text.replace(/[♔♚♕♛♖♜♗♝♘♞♙♟]/g, (c) => FIGURINE_IN[c])
    .replace(/[+#!?]+$/, '').replace(/0/g, 'O').replace(/e\.?p\.?$/, '').replace(/=?([QRBN])$/, '=$1').replace(/:/g, 'x');
  const exact = all.find((m) => toSAN(pos, m, all).replace(/[+#]/g, '') === text);
  if (exact) return exact;
  const loose = /^([KQRBN])?([a-h])?([1-8])?x?([a-h][1-8])(?:=([QRBN]))?$/.exec(text);
  if (!loose) return null;
  const piece = loose[1] || 'P', to = squareIndex(loose[4]);
  const candidates = all.filter((m) => m.piece === piece && m.to === to
    && (!loose[2] || FILES[m.from & 7] === loose[2]) && (!loose[3] || (m.from >> 3) + 1 === Number(loose[3]))
    && (!m.promotion || m.promotion === (loose[5] || 'Q')));
  return candidates.length === 1 ? candidates[0] : null;
}

/** Game-ending state of a single position (repetition needs history; see clock). */
export function positionOutcome(pos) {
  if (legalMoves(pos).length) return pos.half >= 100 ? { reason: '50-move rule', result: '1/2-1/2' } : null;
  if (inCheck(pos)) return { reason: 'checkmate', result: pos.turn === 'w' ? '0-1' : '1-0' };
  return { reason: 'stalemate', result: '1/2-1/2' };
}

/** Move-generation node count, for correctness tests. */
export function perft(pos, depth) {
  if (!depth) return 1;
  let nodes = 0;
  for (const move of legalMoves(pos)) nodes += perft(play(pos, move), depth - 1);
  return nodes;
}
