// A strict G-code reader and machine simulator for plasma programs.
//
//   checkGcode(text, machine) -> { ok, errors, warnings, ...stats }
//
// It reads any program, not only ours: G-code drafted by a person, an AI or
// another CAM system goes through the same checks before anyone trusts it.
// The accepted vocabulary is small and fixed (absolute XY(Z) motion, lines,
// full and partial arcs in the XY plane, dwell, torch on/off, program end).
// Everything else (relative mode, offsets, homing, macros, variables,
// expressions, subroutines, other M codes) is refused rather than guessed at.
//
// The simulation tracks position, units, feed and torch state; checks every
// move, arcs included, against the machine envelope; refuses a rapid with the
// torch lit and a program that ends lit; and estimates time with a
// constant-acceleration planner (junction-deviation cornering, forward and
// backward passes), reporting how much of the cut runs at the programmed feed.
// Slow corners leave dross, so that fraction is a quality signal, not only a
// time one. It is a model: a real controller's look-ahead differs in detail.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/gcode

const MAX_BYTES = 4 * 1024 * 1024;
const MAX_LINES = 200000;
const MAX_LINE = 256;
const ARC_TOLERANCE_MM = 0.05;
const JUNCTION_DEVIATION_MM = 0.05;
const ALLOWED_G = new Set([0, 1, 2, 3, 4, 17, 20, 21, 40, 49, 64, 90]);
const ALLOWED_M = new Set([2, 3, 5, 30]);
const WORD = /^([A-Z])([+-]?(?:\d+\.?\d*|\.\d+))$/;
const MACHINE_LIMITS = {
  width: [10, 20000], height: [10, 20000], zMin: [-50, 0], zMax: [1, 300],
  maxFeed: [10, 60000], rapid: [100, 120000], accel: [10, 20000],
};

const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** Validate a machine description: envelope in mm, feeds in mm/min, acceleration in mm/s². */
export function validateMachine(machine) {
  if (machine === null || typeof machine !== 'object' || Array.isArray(machine)) throw new TypeError('Machine is required');
  for (const k of Object.keys(machine)) if (!(k in MACHINE_LIMITS)) throw new TypeError(`Unsupported machine field: ${k}`);
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(MACHINE_LIMITS)) {
    if (!finite(machine[k]) || machine[k] < lo || machine[k] > hi) throw new TypeError(`Machine ${k} must be between ${lo} and ${hi}`);
    out[k] = machine[k];
  }
  if (out.maxFeed > out.rapid) throw new TypeError('Machine maxFeed must not exceed its rapid rate');
  return Object.freeze(out);
}

/** Split one line into words; returns {words} or {error}. Comments are dropped. */
function tokenize(raw) {
  let line = '';
  let depth = 0;
  for (const ch of raw) {
    if (depth) { if (ch === ')') depth = 0; else if (ch === '(') return { error: 'nested comment' }; continue; }
    if (ch === '(') { depth = 1; continue; }
    if (ch === ';') break;
    line += ch;
  }
  if (depth) return { error: 'unclosed comment' };
  const words = [];
  let torchParam = false;
  for (const part of line.toUpperCase().replace(/\$0(?!\d)/g, () => { torchParam = true; return ' '; }).split(/\s+/).filter(Boolean)) {
    // Words may be written together (G1X10Y5): split at each letter.
    for (const w of part.match(/[A-Z][^A-Z]*/g) ?? [part]) {
      const m = WORD.exec(w);
      if (!m) return { error: `unsupported word "${w.slice(0, 16)}"` };
      words.push([m[1], Number(m[2])]);
    }
  }
  if (/[^ -~\t]/.test(line)) return { error: 'non-ASCII outside a comment' };
  return { words, torchParam };
}

/** Points along an arc for envelope checks and for the kinematic planner. */
function arcPoints(from, to, center, clockwise) {
  const r = Math.hypot(from[0] - center[0], from[1] - center[1]);
  const a0 = Math.atan2(from[1] - center[1], from[0] - center[0]);
  let a1 = Math.atan2(to[1] - center[1], to[0] - center[0]);
  let sweep = a1 - a0;
  if (clockwise) { if (sweep >= -1e-12) sweep -= 2 * Math.PI; } else if (sweep <= 1e-12) sweep += 2 * Math.PI;
  // Full circle when start and end coincide.
  const full = Math.hypot(to[0] - from[0], to[1] - from[1]) < 1e-9;
  if (full) sweep = clockwise ? -2 * Math.PI : 2 * Math.PI;
  const steps = Math.max(8, Math.ceil(Math.abs(sweep) / (Math.PI / 36)), Math.ceil((Math.abs(sweep) * r) / 2));
  const pts = [];
  for (let i = 1; i <= steps; i++) {
    const a = a0 + (sweep * i) / steps;
    const t = i / steps;
    pts.push([center[0] + r * Math.cos(a), center[1] + r * Math.sin(a), from[2] + (to[2] - from[2]) * t]);
  }
  pts[pts.length - 1] = [...to];
  return { pts, length: Math.hypot(Math.abs(sweep) * r, to[2] - from[2]), radius: r };
}

function trapezoidTime(L, v0, v1, vmax, a) {
  const peak = Math.sqrt((2 * a * L + v0 * v0 + v1 * v1) / 2);
  if (peak <= vmax) return { t: Math.max(0, (peak - v0) / a) + Math.max(0, (peak - v1) / a), cruise: 0 };
  const accel = (vmax * vmax - v0 * v0) / (2 * a), decel = (vmax * vmax - v1 * v1) / (2 * a);
  const cruise = Math.max(0, L - accel - decel);
  return { t: (vmax - v0) / a + (vmax - v1) / a + cruise / vmax, cruise };
}

/**
 * Plan time over blocks of segments separated by full stops. Each segment is
 * {len, dir: unit vector, v: nominal mm/s, cut: bool}. Returns seconds and the
 * cut length travelled at or near (≥ 95 %) the programmed feed.
 */
function planTime(segments, accel) {
  const n = segments.length;
  if (!n) return { seconds: 0, cutAtFeed: 0 };
  const entry = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    const a = segments[i - 1], b = segments[i];
    if (a.stopAfter) { entry[i] = 0; continue; }
    const cosTheta = -(a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2]);
    const sinHalf = Math.sqrt(Math.max(0, 0.5 * (1 - cosTheta)));
    const vj = sinHalf > 1 - 1e-9 ? Infinity : Math.sqrt((accel * JUNCTION_DEVIATION_MM * sinHalf) / (1 - sinHalf));
    entry[i] = Math.min(vj, a.v, b.v);
  }
  entry[n] = 0;
  for (let i = n - 1; i >= 0; i--) entry[i] = Math.min(entry[i], Math.sqrt(entry[i + 1] ** 2 + 2 * accel * segments[i].len));
  for (let i = 0; i < n; i++) entry[i + 1] = Math.min(entry[i + 1], Math.sqrt(entry[i] ** 2 + 2 * accel * segments[i].len));
  let seconds = 0, cutAtFeed = 0;
  for (let i = 0; i < n; i++) {
    const s = segments[i];
    const { t, cruise } = trapezoidTime(s.len, entry[i], entry[i + 1], s.v, accel);
    seconds += t;
    if (s.cut) {
      // Length above 95 % of nominal: the cruise, plus ramps that start above it.
      const near = 0.95 * s.v;
      const rampAbove = (v) => (v >= near ? (s.v * s.v - v * v) / (2 * accel) : (s.v * s.v - near * near) / (2 * accel));
      const peakReached = cruise > 0 || Math.sqrt((2 * accel * s.len + entry[i] ** 2 + entry[i + 1] ** 2) / 2) >= near;
      cutAtFeed += peakReached ? Math.min(s.len, cruise + rampAbove(entry[i]) + rampAbove(entry[i + 1])) : 0;
    }
  }
  return { seconds, cutAtFeed };
}

/**
 * Check and simulate a G-code program on `machine`. Never throws on program
 * content: problems come back as `errors` (the program must not run) and
 * `warnings` (a person should look). Throws only for a bad machine or input type.
 */
export function checkGcode(text, machineInput) {
  const machine = validateMachine(machineInput);
  if (typeof text !== 'string') throw new TypeError('G-code must be a string');
  const errors = [], warnings = [];
  const err = (line, msg) => { if (errors.length < 50) errors.push(line ? `line ${line}: ${msg}` : msg); };
  const warn = (line, msg) => { if (warnings.length < 50) warnings.push(line ? `line ${line}: ${msg}` : msg); };
  if (new TextEncoder().encode(text).length > MAX_BYTES) return result({ errors: ['program is larger than 4 MiB'] });
  const lines = text.split(/\r?\n/);
  if (lines.length > MAX_LINES) return result({ errors: [`program has more than ${MAX_LINES} lines`] });

  let pos = [0, 0, machine.zMax]; // assume the head starts parked high at the origin
  let scale = null; // mm per unit; null until G20/G21
  let motion = null, feed = 0, torch = false, ended = false, dwellSinceOn = true, unitsWarned = false;
  let cutLength = 0, rapidLength = 0, pierces = 0, dwellSeconds = 0;
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const segments = [];
  const visit = (p, n) => {
    for (let k = 0; k < 3; k++) { bounds[k] = Math.min(bounds[k], p[k]); bounds[k + 3] = Math.max(bounds[k + 3], p[k]); }
    const [x, y, z] = p, e = 1e-6;
    if (x < -e || y < -e || x > machine.width + e || y > machine.height + e) return err(n, `X${x.toFixed(3)} Y${y.toFixed(3)} is outside the ${machine.width} × ${machine.height} mm table`), false;
    if (z < machine.zMin - e || z > machine.zMax + e) return err(n, `Z${z.toFixed(3)} is outside ${machine.zMin}..${machine.zMax} mm`), false;
    return true;
  };
  const stop = () => { if (segments.length) segments[segments.length - 1].stopAfter = true; };
  const addSegment = (a, b, v, cut) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(...d);
    if (len < 1e-9) return 0;
    segments.push({ len, dir: d.map((c) => c / len), v, cut });
    return len;
  };

  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    const raw = lines[i];
    if (raw.length > MAX_LINE) { err(n, `line is longer than ${MAX_LINE} characters`); continue; }
    const tok = tokenize(raw);
    if (tok.error) { err(n, tok.error); continue; }
    if (!tok.words.length) continue;
    if (ended) { err(n, 'code after program end'); continue; }
    const g = [], m = [], p = {};
    for (const [letter, value] of tok.words) {
      if (letter === 'G') g.push(value);
      else if (letter === 'M') m.push(value);
      else if (letter === 'N') continue;
      else if ('XYZIJFPS'.includes(letter)) {
        if (letter in p) { err(n, `${letter} given twice`); p.bad = true; }
        p[letter] = value;
      } else { err(n, `unsupported word ${letter}`); p.bad = true; }
    }
    if (p.bad) continue;
    let bad = false;
    for (const code of g) if (!Number.isInteger(code) || !ALLOWED_G.has(code)) { err(n, `G${code} is not supported (only absolute, plane-XY programs)`); bad = true; }
    for (const code of m) if (!Number.isInteger(code) || !ALLOWED_M.has(code)) { err(n, `M${code} is not supported`); bad = true; }
    if (tok.torchParam && !m.some((c) => c === 3 || c === 5)) { err(n, '$0 belongs with M3 or M5'); bad = true; }
    if (bad) continue;
    if (g.includes(20)) scale = 25.4;
    if (g.includes(21)) scale = 1;
    if ('F' in p) {
      if (!(p.F > 0)) { err(n, 'feed must be above zero'); continue; }
      feed = p.F * (scale ?? 1);
      if (feed > machine.maxFeed + 1e-9) err(n, `feed ${feed.toFixed(0)} mm/min exceeds the machine's ${machine.maxFeed}`);
    }
    // Non-motion commands on this line.
    if (g.includes(4)) {
      if (!('P' in p) || !(p.P >= 0) || p.P > 60) { err(n, 'G4 needs P between 0 and 60 seconds'); continue; }
      dwellSeconds += p.P; dwellSinceOn = true; stop();
      continue;
    }
    for (const code of m) {
      if (code === 3) { if (torch) warn(n, 'torch switched on while already on'); torch = true; pierces++; dwellSinceOn = false; stop(); }
      if (code === 5) { torch = false; stop(); }
      if (code === 2 || code === 30) ended = true;
    }
    for (const code of g) if (code <= 3) motion = code;
    const axes = ['X', 'Y', 'Z'].filter((k) => k in p);
    if (!axes.length && !('I' in p) && !('J' in p)) continue;
    if (motion === null) { err(n, 'axis words before any G0/G1/G2/G3'); continue; }
    if (scale === null) { if (!unitsWarned) err(n, 'motion before G20/G21 sets the units'); unitsWarned = true; continue; }
    const target = ['X', 'Y', 'Z'].map((k, i) => (k in p ? p[k] * scale : pos[i]));
    if (motion === 0) {
      if (torch) { err(n, 'rapid move (G0) with the torch on'); }
      if (!visit(target, n)) { pos = target; continue; }
      rapidLength += addSegment(pos, target, machine.rapid / 60, false);
      stop();
      pos = target;
      continue;
    }
    if (!(feed > 0)) { err(n, `G${motion} before any feed rate`); continue; }
    const v = Math.min(feed, machine.maxFeed) / 60;
    if (torch && !dwellSinceOn && (target[0] !== pos[0] || target[1] !== pos[1])) { warn(n, 'XY motion right after M3 without a pierce dwell (G4)'); dwellSinceOn = true; }
    if (motion === 1) {
      if (!visit(target, n)) { pos = target; continue; }
      const len = addSegment(pos, target, v, torch && (target[0] !== pos[0] || target[1] !== pos[1]));
      // Cut length is torch-on travel over the sheet; a plunge in Z is not a cut.
      if (torch) cutLength += Math.hypot(target[0] - pos[0], target[1] - pos[1]); else rapidLength += len;
      pos = target;
      continue;
    }
    // Arcs: I and J are offsets from the start, in the current units.
    if (!('I' in p) && !('J' in p)) { err(n, 'arc without I/J (R arcs are not supported)'); continue; }
    if ('Z' in p && Math.abs(p.Z * scale - pos[2]) > 1e-6) { err(n, 'helical arcs are not supported'); continue; }
    const center = [pos[0] + (p.I ?? 0) * scale, pos[1] + (p.J ?? 0) * scale];
    const r0 = Math.hypot(pos[0] - center[0], pos[1] - center[1]);
    const r1 = Math.hypot(target[0] - center[0], target[1] - center[1]);
    if (r0 < 1e-6) { err(n, 'arc with zero radius'); continue; }
    if (Math.abs(r0 - r1) > ARC_TOLERANCE_MM) { err(n, `arc end is ${Math.abs(r0 - r1).toFixed(3)} mm off its radius`); continue; }
    const arc = arcPoints(pos, target, center, motion === 2);
    let ok = true, prev = pos;
    for (const q of arc.pts) {
      if (ok && !visit(q, n)) ok = false;
      addSegment(prev, q, v, torch);
      prev = q;
    }
    if (torch) cutLength += arc.length; else rapidLength += arc.length;
    pos = target;
  }
  if (!ended) warn(0, 'no M2 or M30 at the end of the program');
  if (torch) err(0, 'the program ends with the torch on');
  if (pierces === 0 && !errors.length) warn(0, 'the program never switches the torch on');
  const { seconds, cutAtFeed } = planTime(segments, machine.accel);
  return result({
    errors, warnings,
    bounds: Number.isFinite(bounds[0]) ? bounds.map((v) => Math.round(v * 1000) / 1000) : null,
    pierces, cutLengthMm: cutLength, rapidLengthMm: rapidLength,
    seconds: seconds + dwellSeconds, cutAtFeedFraction: cutLength > 0 ? cutAtFeed / cutLength : null,
  });
}

function result({ errors = [], warnings = [], bounds = null, pierces = 0, cutLengthMm = 0, rapidLengthMm = 0, seconds = 0, cutAtFeedFraction = null }) {
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    ok: errors.length === 0, errors, warnings, bounds, pierces,
    cutLengthMm: r1(cutLengthMm), rapidLengthMm: r1(rapidLengthMm),
    estimatedSeconds: Math.round(seconds),
    cutAtFeedFraction: cutAtFeedFraction === null ? null : Math.round(Math.min(1, cutAtFeedFraction) * 1000) / 1000,
  };
}
