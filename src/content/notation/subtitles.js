// SRT and WebVTT cue lists, rendered as a timed table with simple quality
// checks (overlap, reading speed). Cue text is plain text; <i>/<b>/<u> become
// em/strong/em, every other tag is dropped. A host adapter may add a scrub
// player for these formats.
import { el, fail, caption, boundedNumber } from './tree.js';

const TIME = /((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
export const seconds = (s) => {
  const p = s.replace(',', '.').split(':').map(Number);
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
};
export const timecode = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export function parseCues(body) {
  const blocks = String(body).replace(/\r\n?/g, '\n').replace(/^WEBVTT[^\n]*\n/, '').split(/\n[ \t]*\n/);
  const cues = [];
  for (const block of blocks) {
    const rows = block.split('\n').filter((l) => l.trim());
    const at = rows.findIndex((l) => TIME.test(l));
    if (at < 0) continue;
    const m = TIME.exec(rows[at]);
    const start = seconds(m[1]), end = seconds(m[2]);
    if (!(end > start)) fail(`cue ending at ${m[2]} does not end after it starts`);
    const text = rows.slice(at + 1).join('\n');
    if (text.length > 1000) fail('cue text exceeds 1000 characters');
    cues.push({ start, end, text });
  }
  if (!cues.length) fail('no cues found (expected 00:00:01,000 --> 00:00:02,000)');
  if (cues.length > 2000) fail('more than 2000 cues');
  return cues;
}

/** Cue text to children: only i/b/u survive, as em/strong. */
export function cueChildren(text) {
  const out = [];
  const stack = [{ children: out }];
  for (const part of String(text).split(/(<\/?[a-z][^>]*>|\n)/i)) {
    if (!part) continue;
    const tag = /^<(\/?)([a-z]+)[^>]*>$/i.exec(part);
    if (part === '\n') stack.at(-1).children.push(el('br'));
    else if (tag) {
      const name = { i: 'em', u: 'em', b: 'strong' }[tag[2].toLowerCase()];
      if (!name) continue;
      if (tag[1]) { if (stack.length > 1) stack.pop(); }
      else { const node = el(name, {}, []); stack.at(-1).children.push(node); stack.push(node); }
    } else stack.at(-1).children.push(part);
  }
  return out;
}

export const plugin = Object.freeze({
  id: 'subtitles',
  version: '1',
  formats: ['srt', 'vtt', 'subtitles'],
  attributes: { srt: ['caption', 'max-cps'], vtt: ['caption', 'max-cps'], subtitles: ['caption', 'max-cps'] },
  capabilities: [{ capability: 'interaction', level: 'degrade', scope: 'screen', reason: 'Timed playback and scrubbing need a host player.', fallback: 'The cue table is the complete reading.' }],
  render(format, body, attrs, { diagnose = () => {} } = {}) {
    const limit = boundedNumber(attrs['max-cps'], 21, 5, 60, 'max-cps');
    const cues = parseCues(body);
    const rows = cues.map((c, i) => {
      const overlap = i > 0 && c.start < cues[i - 1].end;
      const cps = c.text.replace(/<[^>]*>|\s+/g, '').length / (c.end - c.start);
      const notes = [overlap ? 'overlaps previous' : '', cps > limit ? 'fast' : ''].filter(Boolean);
      if (overlap) diagnose(`Subtitles: cue ${i + 1} overlaps the previous cue`);
      return el('tr', {}, [
        el('td', { class: 'num' }, [String(i + 1)]),
        el('td', { class: 'num' }, [timecode(c.start)]),
        el('td', { class: 'num' }, [timecode(c.end)]),
        el('td', {}, cueChildren(c.text)),
        el('td', { class: 'num' }, [cps.toFixed(0), ...(notes.length ? [' ', el('strong', { class: 'warning' }, [notes.join(', ')])] : [])]),
      ]);
    });
    const total = Math.max(...cues.map((c) => c.end));
    return el('figure', {}, [
      el('p', { class: 'subtitle-meta' }, [`${format.toUpperCase()} · ${cues.length} cues · ${timecode(total)} · reading-speed limit ${limit} characters per second`]),
      el('div', { class: 'subtitle-table' }, [el('table', {}, [
        el('thead', {}, [el('tr', {}, ['#', 'In', 'Out', 'Text', 'Chars/s'].map((h) => el('th', {}, [h])))]),
        el('tbody', {}, rows),
      ])]),
      caption(attrs.caption),
    ]);
  },
});
export default plugin;
