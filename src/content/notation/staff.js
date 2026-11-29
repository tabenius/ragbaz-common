// A single-staff melody line: note names with octave and duration.
//   C4 D4 E4:8 F#4:8 | G4:2. r:4 | Bb3:1 ||
// :1 whole :2 half :4 quarter (default) :8 eighth :16 sixteenth, trailing "."
// dots it, r is a rest, | and || are bar lines. Not an engraver: no beams,
// ties, chords, key signatures or line breaking.
import { el, n, fail, caption, MUSIC_FONT, SYMBOL_FONT } from './tree.js';

const INK = '#1b1612';
const CLEFS = { treble: { glyph: '𝄞', bottom: 2, size: 58, dy: 11 }, bass: { glyph: '𝄢', bottom: -10, size: 40, dy: -4 } };
const ADVANCE = { 1: 64, 2: 46, 4: 34, 8: 28, 16: 24 };
const REST = { 1: '𝄻', 2: '𝄼', 4: '𝄽', 8: '𝄾', 16: '𝄿' };
const step = (letter, octave) => 'CDEFGAB'.indexOf(letter.toUpperCase()) + 7 * (octave - 4);

export const plugin = Object.freeze({
  id: 'staff',
  version: '1',
  formats: ['staff'],
  attributes: { staff: ['clef', 'time', 'caption'] },
  render(format, body, attrs) {
    const clef = CLEFS[attrs.clef || 'treble'];
    if (!clef) fail('@clef must be treble or bass');
    const time = (attrs.time || '4/4').split('/');
    if (time.length !== 2 || !time.every((t) => /^\d{1,2}$/.test(t))) fail('@time must look like 3/4');
    const tokens = body.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) fail('empty staff');
    if (tokens.length > 400) fail('more than 400 staff tokens');
    const sp = 10, top = 50, bot = top + 4 * sp, mid = clef.bottom + 4;
    const yOf = (s) => bot - (s - clef.bottom) * sp / 2;
    const g = [];
    const line = (x1, y1, x2, y2, w = '1') => el('line', { x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2), stroke: INK, 'stroke-width': w });
    g.push(el('text', { x: '66', y: n(top + 19), 'font-size': '19', 'text-anchor': 'middle', 'font-weight': 'bold', 'font-family': 'Georgia,serif', fill: INK }, [time[0]]));
    g.push(el('text', { x: '66', y: n(bot - 1), 'font-size': '19', 'text-anchor': 'middle', 'font-weight': 'bold', 'font-family': 'Georgia,serif', fill: INK }, [time[1]]));
    let x = 96;
    const notes = [];
    for (const token of tokens) {
      if (token === '|' || token === '||') {
        g.push(line(x, top, x, bot, '1.4'));
        if (token === '||') g.push(line(x + 4, top, x + 4, bot, '3'));
        x += 18; continue;
      }
      const rest = /^r(?::(1|2|4|8|16))?(\.)?$/.exec(token);
      if (rest) {
        const d = Number(rest[1] || 4);
        g.push(el('text', { x: n(x), y: n(top + 26), 'font-size': '30', 'text-anchor': 'middle', 'font-family': MUSIC_FONT, fill: INK }, [REST[d]]));
        notes.push({ rest: true, duration: d });
        x += ADVANCE[d]; continue;
      }
      const m = /^([A-Ga-g])(#|b|n)?([0-8])(?::(1|2|4|8|16))?(\.)?$/.exec(token);
      if (!m) fail(`cannot read note "${token}" (expected e.g. C4, F#5:8, Bb3:2., r:4, |)`);
      const s = step(m[1], Number(m[3])), y = yOf(s), d = Number(m[4] || 4);
      for (let l = clef.bottom - 2; l >= s; l -= 2) g.push(line(x - 10, yOf(l), x + 10, yOf(l)));
      for (let l = clef.bottom + 10; l <= s; l += 2) g.push(line(x - 10, yOf(l), x + 10, yOf(l)));
      if (m[2]) g.push(el('text', { x: n(x - 15), y: n(y + 5), 'font-size': '17', 'text-anchor': 'middle', 'font-family': SYMBOL_FONT, fill: INK }, [{ '#': '♯', b: '♭', n: '♮' }[m[2]]]));
      // Tilted notehead drawn as two elliptical arcs; no transforms needed.
      g.push(el('path', { d: `M ${n(x - 6)} ${n(y)} a 6.4 4.4 -20 1 0 12 0 a 6.4 4.4 -20 1 0 -12 0 Z`, fill: d >= 4 ? INK : 'none', stroke: INK, 'stroke-width': d >= 4 ? '1' : '1.6' }));
      if (m[5]) g.push(el('circle', { cx: n(x + 11), cy: n((s - clef.bottom) % 2 ? y : y - 4), r: '1.7', fill: INK }));
      if (d >= 2) {
        const up = s < mid, sx = up ? x + 5.8 : x - 5.8, ey = up ? y - 34 : y + 34;
        g.push(line(sx, y, sx, ey));
        for (let k = 0; k < (d >= 16 ? 2 : d >= 8 ? 1 : 0); k++) {
          const fy = ey + (up ? k * 7 : -k * 7);
          g.push(el('path', { d: `M ${n(sx)} ${n(fy)} q 10 ${up ? 10 : -10} 8 ${up ? 22 : -22}`, fill: 'none', stroke: INK, 'stroke-width': '2' }));
        }
      }
      notes.push({ letter: m[1].toUpperCase(), accidental: m[2] || '', octave: Number(m[3]), duration: d, dotted: !!m[5] });
      x += ADVANCE[d] * (m[5] ? 1.25 : 1);
    }
    g.push(line(x, top, x, bot, '1.4'));
    const staffLines = [0, 1, 2, 3, 4].map((k) => line(8, top + k * sp, x, top + k * sp));
    const width = Math.ceil(x + 8);
    const summary = notes.map((v) => (v.rest ? `rest 1/${v.duration}` : `${v.letter}${v.accidental}${v.octave} 1/${v.duration}${v.dotted ? ' dotted' : ''}`)).join(', ');
    const svg = el('svg', { viewBox: `0 0 ${width} ${bot + 50}`, width: String(width), height: String(bot + 50), role: 'img', class: 'staff' }, [
      el('title', {}, [`Staff, ${attrs.clef || 'treble'} clef, ${time.join('/')}: ${summary}`.slice(0, 500)]),
      el('text', { x: '10', y: n(bot + clef.dy), 'font-size': String(clef.size), 'font-family': MUSIC_FONT, fill: INK }, [clef.glyph]),
      ...staffLines, ...g,
    ]);
    return el('figure', {}, [el('div', { class: 'staff-scroll' }, [svg]), caption(attrs.caption)]);
  },
});
export default plugin;
