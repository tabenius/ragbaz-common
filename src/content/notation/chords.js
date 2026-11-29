// Fretted-instrument chord boxes. One chord per line:
//   Am  x02210  x02310        (name, frets low→high, optional fingering)
//   E7#9  0,7,6,7,8,x         (comma form for frets above 9)
// `@strings 4` switches to four-string instruments (ukulele, bass).
import { el, n, fail, caption, lines, boundedNumber, TEXT_FONT } from './tree.js';

const INK = '#1b1612', MUTED = '#6b625a', PAPER = '#ffffff';

function parseFrets(spec, strings, name) {
  const raw = spec.includes(',') ? spec.split(',') : [...spec];
  if (raw.length !== strings) fail(`chord ${name}: expected ${strings} strings, got "${spec}"`);
  return raw.map((v) => {
    const t = v.trim();
    if (/^[xX]$/.test(t)) return -1;
    if (!/^\d{1,2}$/.test(t) || Number(t) > 24) fail(`chord ${name}: fret "${t}" is not 0–24 or x`);
    return Number(t);
  });
}

export function chordTree(name, frets, fingers = [], strings = frets.length) {
  const S = 18, F = 22, X = 22, Y = 40, W = X * 2 + S * (strings - 1);
  const pressed = frets.filter((f) => f > 0), top = Math.max(0, ...pressed);
  const base = top > 4 ? Math.min(...pressed) : 1;
  if (top - base > 4) fail(`chord ${name}: spans more than five frets`);
  const c = [el('title', {}, [`${name} chord: ${frets.map((f) => (f < 0 ? 'x' : f)).join(' ')}`]),
    el('text', { x: n(W / 2), y: '16', 'font-size': '17', 'text-anchor': 'middle', 'font-family': TEXT_FONT, 'font-weight': 'bold', fill: INK, class: 'chord-name' }, [name])];
  for (let i = 0; i < strings; i++) c.push(el('line', { x1: n(X + i * S), y1: n(Y), x2: n(X + i * S), y2: n(Y + 5 * F), stroke: INK, 'stroke-width': '1.2' }));
  for (let j = 0; j <= 5; j++) c.push(el('line', { x1: n(X), y1: n(Y + j * F), x2: n(X + (strings - 1) * S), y2: n(Y + j * F), stroke: INK, 'stroke-width': j === 0 && base === 1 ? '5' : '1.2' }));
  if (base > 1) c.push(el('text', { x: n(X + (strings - 1) * S + 6), y: n(Y + F / 2 + 4), 'font-size': '11', 'font-family': TEXT_FONT, fill: MUTED }, [`${base}fr`]));
  frets.forEach((f, i) => {
    const x = X + i * S;
    if (f < 0) c.push(el('text', { x: n(x), y: n(Y - 6), 'font-size': '15', 'text-anchor': 'middle', 'font-family': TEXT_FONT, fill: INK }, ['×']));
    else if (f === 0) c.push(el('circle', { cx: n(x), cy: n(Y - 11), r: '4', fill: 'none', stroke: INK, 'stroke-width': '1.4' }));
    else {
      const y = Y + (f - base + 0.5) * F;
      c.push(el('circle', { cx: n(x), cy: n(y), r: '7', fill: INK }));
      const finger = fingers[i];
      if (finger && /^[1-4T]$/.test(finger)) c.push(el('text', { x: n(x), y: n(y + 3.5), 'font-size': '10', 'text-anchor': 'middle', 'font-family': TEXT_FONT, fill: PAPER, class: 'finger' }, [finger]));
    }
  });
  return el('svg', { viewBox: `0 0 ${Math.round(W + 18)} ${Y + 5 * F + 12}`, width: String(Math.round(W + 18)), height: String(Y + 5 * F + 12), role: 'img', class: 'chord-box' }, c);
}

export const plugin = Object.freeze({
  id: 'chords',
  version: '1',
  formats: ['chords'],
  attributes: { chords: ['strings', 'caption'] },
  render(format, body, attrs) {
    const strings = boundedNumber(attrs.strings, 6, 3, 8, 'strings');
    const rows = lines(body, 64);
    if (!rows.length) fail('empty chord block');
    const boxes = rows.map((row) => {
      const [name, frets, fingering] = row.split(/\s+/);
      if (!frets || name.length > 16) fail(`chord line needs "name frets [fingers]": "${row}"`);
      const fingers = fingering ? (fingering.includes(',') ? fingering.split(',') : [...fingering]) : [];
      return chordTree(name, parseFrets(frets, strings, name), fingers, strings);
    });
    return el('figure', {}, [el('div', { class: 'chord-row' }, boxes), caption(attrs.caption)]);
  },
});
export default plugin;
