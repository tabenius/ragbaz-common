// Drum playback for a rendered `drums` notation figure. Re-parses the inert
// template source with the same plugin parser, then synthesises sounds with
// WebAudio. Audio starts only from a user click.
import { parseDrums } from '../../../src/content/notation/drums.js';
import { splitHeader } from '../../../src/content/notation/tree.js';
import { plugin } from '../../../src/content/notation/drums.js';

let context = null, noise = null;
function audio() {
  if (!context) {
    const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Ctx) throw new Error('Web Audio is not available');
    context = new Ctx();
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return context;
}

function hit(key, time, gain) {
  const a = context, g = a.createGain();
  g.connect(a.destination);
  const env = (decay) => { g.gain.setValueAtTime(gain, time); g.gain.exponentialRampToValueAtTime(0.001, time + decay); };
  const hiss = (type, frequency, decay) => {
    const s = a.createBufferSource(), f = a.createBiquadFilter();
    s.buffer = noise; f.type = type; f.frequency.value = frequency; s.connect(f); f.connect(g); env(decay); s.start(time); s.stop(time + decay + 0.05);
  };
  const tone = (from, to, decay) => {
    const o = a.createOscillator();
    o.frequency.setValueAtTime(from, time); o.frequency.exponentialRampToValueAtTime(to, time + decay); o.connect(g); env(decay); o.start(time); o.stop(time + decay + 0.05);
  };
  const voices = {
    BD: () => tone(150, 45, 0.35), KD: () => tone(150, 45, 0.35),
    SD: () => { hiss('bandpass', 1900, 0.17); tone(190, 150, 0.08); }, SN: () => hiss('bandpass', 1900, 0.17), RS: () => hiss('bandpass', 3200, 0.06), CP: () => hiss('bandpass', 1400, 0.12),
    HH: () => hiss('highpass', 7500, 0.05), PH: () => hiss('highpass', 7000, 0.03), OH: () => hiss('highpass', 6500, 0.32),
    CR: () => hiss('highpass', 4200, 1), CY: () => hiss('highpass', 4200, 1), RD: () => hiss('bandpass', 5200, 0.4), RB: () => tone(1800, 1700, 0.35),
    T1: () => tone(260, 180, 0.3), T2: () => tone(200, 140, 0.3), T3: () => tone(140, 90, 0.4), FT: () => tone(140, 90, 0.4), CB: () => tone(800, 780, 0.15),
  };
  (voices[key] || (() => tone(420, 320, 0.1)))();
}

const GAIN = { X: 1, x: 0.6, o: 0.6, f: 0.7, g: 0.22 };

export function mount(marker, { source }) {
  const { attributes, body } = splitHeader(source, plugin.attributes.drums);
  const pattern = parseDrums(body, attributes);
  const figure = marker.closest('figure');
  const rows = [...figure.querySelectorAll('.drum-steps')];
  const controls = document.createElement('div');
  controls.className = 'notation-controls';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Play twice';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  controls.append(button, status);
  marker.append(controls);
  let timers = [];
  const clear = () => { timers.forEach(clearTimeout); timers = []; rows.forEach((r) => r.querySelectorAll('.now').forEach((c) => c.classList.remove('now'))); };
  button.addEventListener('click', () => {
    clear();
    let a;
    try { a = audio(); a.resume(); } catch (error) { status.textContent = error.message; return; }
    const step = 60 / pattern.bpm / pattern.resolution, start = a.currentTime + 0.08;
    for (let loop = 0; loop < 2; loop++) {
      for (let s = 0; s < pattern.steps; s++) {
        const t = start + (loop * pattern.steps + s) * step;
        for (const row of pattern.rows) {
          const c = row.steps[s];
          if (!GAIN[c]) continue;
          hit(c === 'o' && row.key === 'HH' ? 'OH' : row.key, t, GAIN[c]);
          if (c === 'f') hit(row.key, t + 0.025, 0.5);
        }
        timers.push(setTimeout(() => rows.forEach((r) => { r.querySelectorAll('.now').forEach((x) => x.classList.remove('now')); r.children[s]?.classList.add('now'); }), (t - a.currentTime) * 1000));
      }
    }
    timers.push(setTimeout(clear, (start + 2 * pattern.steps * step - a.currentTime) * 1000 + 60));
  });
  return () => { clear(); controls.remove(); };
}
