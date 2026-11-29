// Scrub player for rendered SRT/WebVTT notation figures. Builds DOM nodes
// directly (no innerHTML): cue text keeps only <i>/<b>/<u> as em/strong.
import { parseCues, cueChildren, timecode } from '../../../src/content/notation/subtitles.js';
import { splitHeader } from '../../../src/content/notation/tree.js';
import { plugin } from '../../../src/content/notation/subtitles.js';

function build(node) {
  if (typeof node === 'string') return document.createTextNode(node);
  const element = document.createElement(node.name === 'br' ? 'br' : node.name === 'strong' ? 'strong' : 'em');
  for (const child of node.children || []) element.append(build(child));
  return element;
}

export function mount(marker, { format, source }) {
  const { body } = splitHeader(source, plugin.attributes[format] || []);
  const cues = parseCues(body);
  const end = Math.max(...cues.map((c) => c.end));
  const screen = document.createElement('div');
  screen.className = 'subtitle-screen';
  const line = document.createElement('div');
  line.className = 'subtitle-line';
  line.setAttribute('aria-live', 'polite');
  screen.append(line);
  const controls = document.createElement('div');
  controls.className = 'notation-controls';
  const play = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Play' });
  const range = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: String(end), step: '0.1', value: '0' });
  range.setAttribute('aria-label', 'Subtitle time');
  const clock = document.createElement('span');
  clock.className = 'num';
  controls.append(play, range, clock);
  marker.append(screen, controls);

  const show = (t) => {
    line.replaceChildren();
    cues.filter((c) => t >= c.start && t < c.end).forEach((c, i) => {
      if (i) line.append(document.createElement('br'));
      for (const child of cueChildren(c.text)) line.append(build(child));
    });
    clock.textContent = `${timecode(t)} / ${timecode(end)}`;
  };
  let frame = 0, last = 0;
  const stop = () => { cancelAnimationFrame(frame); frame = 0; play.textContent = 'Play'; };
  const loop = (now) => {
    const value = Math.min(end, Number(range.value) + (now - last) / 1000);
    last = now; range.value = String(value); show(value);
    if (value >= end) stop(); else frame = requestAnimationFrame(loop);
  };
  play.addEventListener('click', () => {
    if (frame) return stop();
    if (Number(range.value) >= end) range.value = '0';
    play.textContent = 'Pause'; last = performance.now(); frame = requestAnimationFrame(loop);
  });
  range.addEventListener('input', () => show(Number(range.value)));
  show(0);
  return () => { stop(); screen.remove(); controls.remove(); };
}
