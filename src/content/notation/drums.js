// Drum tablature as a step grid. One instrument per line:
//   HH | x-x-x-x-x-x-o-x- |
// x hit · X accent · g ghost · o open (hi-hat) · f flam · - rest. Bars (|) and
// spaces are visual only. The static grid is the full reading; a host adapter
// may add playback for the `drums` format.
import { el, fail, caption, lines, boundedNumber } from './tree.js';

export const INSTRUMENTS = Object.freeze({
  HH: 'Hi-hat', OH: 'Open hi-hat', PH: 'Pedal hi-hat', SD: 'Snare', SN: 'Snare', RS: 'Rim shot', BD: 'Kick', KD: 'Kick',
  T1: 'High tom', T2: 'Mid tom', T3: 'Floor tom', FT: 'Floor tom', CR: 'Crash', CY: 'Crash', RD: 'Ride', RB: 'Ride bell', CB: 'Cowbell', CP: 'Clap',
});
const STROKES = { x: 'hit', X: 'accent', g: 'ghost', o: 'open', f: 'flam', '-': 'rest', '.': 'rest' };
const SYMBOL = { x: '●', X: '◆', g: '·', o: '○', f: '≈', '-': '', '.': '' };

/** Parse to `{rows:[{key,name,steps:[stroke]}], steps, resolution, bpm, signature}`. */
export function parseDrums(body, attrs = {}) {
  const resolution = boundedNumber(attrs.resolution, 4, 1, 12, 'resolution');
  const bpm = boundedNumber(attrs.bpm, 100, 20, 320, 'bpm');
  const signature = attrs.signature || '4/4';
  if (!/^\d{1,2}\/(1|2|4|8|16)$/.test(signature)) fail('@signature must look like 4/4 or 7/8');
  const rows = lines(body, 24).map((line) => {
    const m = /^([A-Za-z][A-Za-z0-9]{0,3})\s*\|?\s*([^#]*)$/.exec(line);
    if (!m) fail(`drum line needs "KEY | pattern |": "${line}"`);
    const key = m[1].toUpperCase();
    const pattern = m[2].replace(/[\s|]/g, '');
    if (!pattern) fail(`drum line ${key} has no steps`);
    if (pattern.length > 256) fail(`drum line ${key} exceeds 256 steps`);
    const steps = [...pattern].map((c) => { if (!(c in STROKES)) fail(`drum line ${key}: unknown stroke "${c}" (use x X g o f -)`); return c; });
    return { key, name: INSTRUMENTS[key] || key, steps };
  });
  if (!rows.length) fail('empty drum block');
  const steps = Math.max(...rows.map((r) => r.steps.length));
  for (const r of rows) while (r.steps.length < steps) r.steps.push('-');
  return { rows, steps, resolution, bpm, signature };
}

export const plugin = Object.freeze({
  id: 'drums',
  version: '1',
  formats: ['drums'],
  attributes: { drums: ['bpm', 'resolution', 'signature', 'caption'] },
  capabilities: [{ capability: 'interaction', level: 'degrade', scope: 'screen', reason: 'Playback needs a click and Web Audio.', fallback: 'The step grid is the complete reading.' }],
  render(format, body, attrs) {
    const d = parseDrums(body, attrs);
    const head = el('p', { class: 'drum-meta' }, [`${d.signature} · ${d.bpm} bpm · ${d.resolution} steps per beat · ${d.steps} steps`]);
    const grid = el('div', { class: 'drum-grid' }, d.rows.map((row) => el('div', { class: 'drum-row' }, [
      el('span', { class: 'drum-key' }, [row.key]),
      el('span', { class: 'drum-steps' }, row.steps.map((c, i) => el('span', { class: `step ${STROKES[c]}${i % d.resolution === 0 ? ' beat' : ''}` }, [SYMBOL[c]]))),
      el('span', { class: 'drum-name' }, [row.name]),
    ])));
    return el('figure', {}, [head, grid, caption(attrs.caption)]);
  },
});
export default plugin;
