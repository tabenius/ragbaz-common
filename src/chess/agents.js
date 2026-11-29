// Reference agents for exercising the clock. Deliberately weak: they exist to
// produce legal, varied games, not to play well. `random` is injectable so
// tests and replays are deterministic.
import { legalMoves, play, inCheck, isAttacked, toSAN } from './engine.js';

const VALUE = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

export function randomAgent({ random = Math.random } = {}) {
  return {
    id: 'random',
    choose(pos) {
      const moves = legalMoves(pos);
      return moves.length ? toSAN(pos, moves[Math.floor(random() * moves.length)], moves) : null;
    },
  };
}

/** One-ply material greed: mate > promotion > capture, avoids hanging the mover. */
export function greedyAgent({ random = Math.random } = {}) {
  return {
    id: 'greedy',
    choose(pos) {
      const moves = legalMoves(pos);
      let best = null, bestScore = -Infinity;
      for (const m of moves) {
        const next = play(pos, m);
        let score = (m.capture ? VALUE[m.capture.toUpperCase()] * 10 : 0) + (m.promotion ? 80 : 0) + random() * 3;
        if (inCheck(next)) score += legalMoves(next).length ? 4 : 1e6;
        if (isAttacked(next, m.to, next.turn)) score -= VALUE[m.promotion || m.piece] * 10;
        if (score > bestScore) { bestScore = score; best = m; }
      }
      return best ? toSAN(pos, best, moves) : null;
    },
  };
}

/** Replays a fixed move list, one move per turn regardless of side. */
export function feedAgent(moves = []) {
  const queue = [...moves];
  return { id: 'feed', choose: () => queue.shift() ?? null, remaining: () => queue.length };
}

export const AGENTS = Object.freeze({ random: randomAgent, greedy: greedyAgent });
