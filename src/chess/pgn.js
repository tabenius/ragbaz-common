// PGN in and out. Tokenizer, tag parsing, validated replay and export with
// standard [%clk]/[%emt] command annotations. Pure; no DOM or I/O.
import { fromFEN, toFEN, parseMove, toSAN, play, START_FEN } from './engine.js';

export const RESULTS = Object.freeze(['1-0', '0-1', '1/2-1/2', '*']);
export const NAG_SYMBOLS = Object.freeze({ $1: '!', $2: '?', $3: '‼', $4: '⁇', $5: '⁉', $6: '⁈', $10: '=', $14: '⩲', $15: '⩱', $16: '±', $17: '∓', $18: '+−', $19: '−+' });
const LIMIT = 200_000;

/** Movetext tokens: m(ove) c(omment) v(ariation, kept verbatim) n(ag) r(esult). */
export function tokenizePGN(text) {
  const t = String(text ?? '');
  if (t.length > LIMIT) throw new Error('PGN refused: 200 KB limit');
  const out = [];
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') { const j = t.indexOf('}', i); out.push({ kind: 'comment', value: t.slice(i + 1, j < 0 ? t.length : j) }); i = j < 0 ? t.length : j + 1; continue; }
    if (c === '(') {
      let depth = 1, j = i + 1;
      while (j < t.length && depth) { if (t[j] === '(') depth++; else if (t[j] === ')') depth--; j++; }
      out.push({ kind: 'variation', value: t.slice(i + 1, j - 1) }); i = j; continue;
    }
    if (c === ';') { const j = t.indexOf('\n', i); i = j < 0 ? t.length : j; continue; }
    const word = /^[^\s{(]+/.exec(t.slice(i))[0];
    i += word.length;
    if (/^\d+\.+$/.test(word)) continue;
    if (/^(1-0|0-1|1\/2-1\/2|½-½|\*)$/.test(word)) { out.push({ kind: 'result', value: word === '½-½' ? '1/2-1/2' : word }); continue; }
    const numbered = /^\d+\.+(.+)$/.exec(word);
    if (numbered) { out.push({ kind: 'move', value: numbered[1] }); continue; }
    if (/^\$\d{1,3}$/.test(word) || /^[!?]{1,2}$/.test(word)) { out.push({ kind: 'nag', value: word }); continue; }
    out.push({ kind: 'move', value: word });
  }
  return out;
}

/** Split `[Tag "value"]` header lines from movetext. */
export function parsePGN(text) {
  const tags = {};
  const movetext = String(text ?? '').split('\n').filter((line) => {
    const m = /^\s*\[([A-Za-z][\w]{0,40})\s+"((?:[^"\\]|\\.){0,500})"\]\s*$/.exec(line);
    if (m) { tags[m[1]] = m[2].replace(/\\(.)/g, '$1'); return false; }
    return true;
  }).join('\n');
  return { tags, tokens: tokenizePGN(movetext) };
}

const commandValue = (comment, name) => new RegExp(`\\[%${name}\\s+([^\\]]{1,40})\\]`).exec(comment)?.[1]?.trim();

/** Replay tokens from the starting position. Stops at the first illegal move
 * and reports it; earlier plies stay valid. */
export function replayPGN({ tags = {}, tokens = [] }, { fen } = {}) {
  let pos = fromFEN(tags.FEN || fen || START_FEN);
  const start = pos, plies = [], events = [];
  let error = null, result = tags.Result && RESULTS.includes(tags.Result) ? tags.Result : '*';
  for (const token of tokens) {
    if (error) break;
    if (token.kind === 'move') {
      const move = parseMove(pos, token.value);
      if (!move) { error = { ply: plies.length, number: pos.full, side: pos.turn, text: token.value }; break; }
      const ply = { number: pos.full, side: pos.turn, san: toSAN(pos, move), move, before: pos, nags: [], comments: [] };
      pos = play(pos, move);
      ply.after = pos;
      plies.push(ply);
      events.push({ kind: 'ply', ply });
    } else if (token.kind === 'comment') {
      const text = token.value.replace(/\[%[^\]]*\]/g, '').trim();
      const clock = commandValue(token.value, 'clk'), elapsed = commandValue(token.value, 'emt'), source = commandValue(token.value, 'src');
      const last = plies.at(-1);
      if (last) Object.assign(last, clock ? { clock } : {}, elapsed ? { elapsed } : {}, source ? { source } : {});
      if (text) { last?.comments.push(text); events.push({ kind: text === '#' ? 'diagram' : 'comment', text, position: pos, lastMove: last?.move }); }
    } else if (token.kind === 'nag') {
      plies.at(-1)?.nags.push(NAG_SYMBOLS[token.value] || token.value);
      events.push({ kind: 'nag', text: NAG_SYMBOLS[token.value] || token.value });
    } else if (token.kind === 'variation') events.push({ kind: 'variation', text: token.value });
    else if (token.kind === 'result') { result = token.value; events.push({ kind: 'result', text: token.value }); }
  }
  return { tags, start, final: pos, plies, events, result, error };
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
/** h:mm:ss.s, the common extension of the PGN %clk command. */
export function clockText(ms) {
  const s = Math.max(0, ms) / 1000;
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}

const tagValue = (v) => String(v).replace(/[\\"]/g, (c) => '\\' + c).replace(/[\r\n]/g, ' ').slice(0, 500);

/** Export records `{side, number, san, clockMs?, elapsedMs?, source?}`. */
export function exportPGN({ tags = {}, moves = [], result = '*', width = 80 } = {}) {
  const header = { Event: '?', Site: '?', Date: '????.??.??', Round: '-', White: '?', Black: '?', ...tags, Result: RESULTS.includes(result) ? result : '*' };
  const words = [];
  moves.forEach((m, i) => {
    if (m.side === 'w') words.push(`${m.number}.`);
    else if (i === 0) words.push(`${m.number}...`);
    words.push(m.san);
    const commands = [];
    if (Number.isFinite(m.clockMs)) commands.push(`[%clk ${clockText(m.clockMs)}]`);
    if (Number.isFinite(m.elapsedMs)) commands.push(`[%emt ${clockText(m.elapsedMs)}]`);
    if (m.source && /^[\w:.-]{1,40}$/.test(m.source)) commands.push(`[%src ${m.source}]`);
    if (commands.length) words.push(`{${commands.join(' ')}}`);
  });
  words.push(header.Result);
  let body = '', line = '';
  for (const w of words) {
    if (line && line.length + w.length + 1 > width) { body += line + '\n'; line = w; } else line = line ? `${line} ${w}` : w;
  }
  body += line;
  return Object.entries(header).map(([k, v]) => `[${k} "${tagValue(v)}"]`).join('\n') + '\n\n' + body;
}

export { toFEN };
