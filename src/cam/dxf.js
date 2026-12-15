// DXF interchange for plasma cut profiles.
//
//   profileToDxf(profile)                 -> DXF R12 text (mm), for job shops and CAD
//   dxfToProfile(text, {title, ...})      -> {profile, warnings}: a raw
//                                            ragbaz.cut-profile/1 to validate
//
// DXF is what job shops cut from and what most CAD exports, so it is the
// bridge both ways. The reader treats a file as untrusted data: it is size
// and count capped, reads only geometry (LINE, ARC, CIRCLE, LWPOLYLINE,
// POLYLINE/VERTEX), chains lines and arcs into closed loops, turns arcs
// and bulges into points within a chord tolerance, and refuses what it cannot
// represent (open contours, branching ends, block inserts, splines and
// ellipses) with a reason, rather than guessing. Everything it returns still
// goes through validateCutProfile.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/dxf

import { validateCutProfile, PROFILE_VERSION } from './plasma.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PAIRS = 1_000_000;
const MAX_ENTITIES = 20000;
const MAX_LOOP_POINTS = 2048;
const CHORD_TOLERANCE_MM = 0.02;
const JOIN_TOLERANCE_MM = 0.01;
const UNITS_BY_CODE = { 1: 'in', 4: 'mm' };
const SCALE = { mm: 1, in: 25.4 };

// ── writing ────────────────────────────────────────────────────────────

const num = (v) => { const s = (Math.round(v * 1e6) / 1e6).toFixed(6).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const pairs = (...kv) => kv.map(String).join('\n');

/**
 * A DXF R12 drawing of a cut profile, in millimetres with sheet coordinates.
 * Outer contours are on layer CUT_OUTER, holes on CUT_HOLE, and the sheet
 * outline on SHEET (not to be cut). Closed polylines and circles only.
 */
export function profileToDxf(input) {
  const profile = input?.version === PROFILE_VERSION && Object.isFrozen(input) ? input : validateCutProfile(input);
  const out = [];
  const entity = (layer, c) => {
    if (c.kind === 'circle') {
      out.push(pairs(0, 'CIRCLE', 8, layer, 10, num(c.center[0]), 20, num(c.center[1]), 30, 0, 40, num(c.radius)));
      return;
    }
    out.push(pairs(0, 'POLYLINE', 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, 1));
    for (const [x, y] of c.points) out.push(pairs(0, 'VERTEX', 8, layer, 10, num(x), 20, num(y), 30, 0));
    out.push(pairs(0, 'SEQEND', 8, layer));
  };
  const { widthMm: W, heightMm: H } = profile.sheet;
  entity('SHEET', { kind: 'polygon', points: [[0, 0], [W, 0], [W, H], [0, H]] });
  for (const part of profile.parts) {
    entity('CUT_OUTER', part.outer);
    for (const h of part.holes) entity('CUT_HOLE', h);
  }
  const layers = [['SHEET', 8], ['CUT_OUTER', 5], ['CUT_HOLE', 1]];
  return [
    pairs(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 9, '$INSUNITS', 70, 4, 9, '$EXTMIN', 10, 0, 20, 0, 30, 0, 9, '$EXTMAX', 10, num(W), 20, num(H), 30, 0, 0, 'ENDSEC'),
    pairs(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LAYER', 70, layers.length),
    ...layers.map(([name, color]) => pairs(0, 'LAYER', 2, name, 70, 0, 62, color, 6, 'CONTINUOUS')),
    pairs(0, 'ENDTAB', 0, 'ENDSEC'),
    pairs(0, 'SECTION', 2, 'ENTITIES'),
    ...out,
    pairs(0, 'ENDSEC', 0, 'EOF'),
    '',
  ].join('\n');
}

// ── reading ────────────────────────────────────────────────────────────

class DxfError extends TypeError {}
const fail = (m) => { throw new DxfError(m); };

/** Group-code/value pairs. */
function readPairs(text) {
  if (typeof text !== 'string') fail('DXF must be text');
  if (new TextEncoder().encode(text).length > MAX_BYTES) fail('DXF is larger than 8 MiB');
  const lines = text.split(/\r?\n/);
  if (lines.length % 2 === 1 && lines.at(-1).trim() === '') lines.pop();
  if (lines.length / 2 > MAX_PAIRS) fail('DXF has too many records');
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    if (!/^-?\d{1,4}$/.test(code)) fail(`DXF record ${i / 2 + 1}: group code is not a number (binary DXF is not supported)`);
    out.push([Number(code), lines[i + 1].trim()]);
  }
  return out;
}

const coord = (v, what) => {
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > 1e7) fail(`DXF ${what}: not a finite coordinate`);
  return n;
};

/** Points along an arc from a0 to a1 (radians, counter-clockwise), excluding the start. */
function arcPointsCcw([cx, cy], r, a0, a1, tolerance) {
  let sweep = a1 - a0;
  while (sweep <= 0) sweep += 2 * Math.PI;
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tolerance / r)));
  const n = Math.min(720, Math.max(2, Math.ceil(sweep / Math.max(step, 1e-3))));
  return Array.from({ length: n }, (_, i) => {
    const a = a0 + (sweep * (i + 1)) / n;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
}

/**
 * Expand a polyline bulge between p and q. The bulge is tan(θ/4) for the arc's
 * signed included angle θ (> 0 counter-clockwise). With sagitta s = bulge ×
 * chord / 2 and signed radius r = (chord²/4 + s²) / 2s, the centre lies
 * r − s along the left normal of p→q from the chord's midpoint.
 */
function bulgePoints(p, q, bulge, tolerance) {
  const chord = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (Math.abs(bulge) < 1e-9 || chord < 1e-12) return [q];
  const theta = 4 * Math.atan(bulge);
  const sag = (bulge * chord) / 2;
  const r = (chord * chord / 4 + sag * sag) / (2 * sag);
  const left = [-(q[1] - p[1]) / chord, (q[0] - p[0]) / chord];
  const c = [(p[0] + q[0]) / 2 + left[0] * (r - sag), (p[1] + q[1]) / 2 + left[1] * (r - sag)];
  const R = Math.abs(r);
  const a0 = Math.atan2(p[1] - c[1], p[0] - c[0]);
  const step = 2 * Math.acos(Math.max(-1, Math.min(1, 1 - tolerance / R)));
  const n = Math.min(720, Math.max(2, Math.ceil(Math.abs(theta) / Math.max(step, 1e-3))));
  const pts = Array.from({ length: n - 1 }, (_, i) => {
    const a = a0 + (theta * (i + 1)) / n;
    return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)];
  });
  pts.push(q);
  return pts;
}

/**
 * Read the ENTITIES section into loops (closed point lists), circles and
 * open pieces (lines and arcs, chained afterwards). Coordinates are in the
 * drawing's units.
 */
function readEntities(records, tolerance, warnings) {
  let i = records.findIndex(([c, v], k) => c === 0 && v === 'SECTION' && records[k + 1]?.[0] === 2 && records[k + 1][1] === 'ENTITIES');
  if (i < 0) fail('DXF has no ENTITIES section');
  i += 2;
  const loops = [], circles = [], pieces = [];
  const ignored = new Map();
  let count = 0;
  const group = () => {
    const type = records[i][1];
    const fields = [];
    i++;
    while (i < records.length && records[i][0] !== 0) fields.push(records[i++]);
    return { type, fields };
  };
  const get = (fields, code, fallback) => { const f = fields.find(([c]) => c === code); return f ? f[1] : fallback; };
  while (i < records.length) {
    if (records[i][0] !== 0) { i++; continue; }
    const head = records[i][1];
    if (head === 'ENDSEC' || head === 'EOF') break;
    if (++count > MAX_ENTITIES) fail(`DXF has more than ${MAX_ENTITIES} entities`);
    const { type, fields } = group();
    const layer = get(fields, 8, '0');
    if (/^(SHEET|DEFPOINTS)$/i.test(layer)) continue; // drawing frame, not a cut
    if (type === 'LINE') {
      pieces.push([[coord(get(fields, 10), 'LINE'), coord(get(fields, 20), 'LINE')], [coord(get(fields, 11), 'LINE'), coord(get(fields, 21), 'LINE')]]);
    } else if (type === 'CIRCLE') {
      const r = coord(get(fields, 40), 'CIRCLE');
      if (!(r > 0)) fail('DXF CIRCLE: radius must be positive');
      circles.push([coord(get(fields, 10), 'CIRCLE'), coord(get(fields, 20), 'CIRCLE'), r]);
    } else if (type === 'ARC') {
      const c = [coord(get(fields, 10), 'ARC'), coord(get(fields, 20), 'ARC')];
      const r = coord(get(fields, 40), 'ARC');
      if (!(r > 0)) fail('DXF ARC: radius must be positive');
      const a0 = (coord(get(fields, 50), 'ARC') * Math.PI) / 180, a1 = (coord(get(fields, 51), 'ARC') * Math.PI) / 180;
      const start = [c[0] + r * Math.cos(a0), c[1] + r * Math.sin(a0)];
      pieces.push([start, ...arcPointsCcw(c, r, a0, a1, tolerance)]);
    } else if (type === 'LWPOLYLINE') {
      const closed = (Number(get(fields, 70, 0)) & 1) === 1;
      const verts = [];
      for (const [code, value] of fields) {
        if (code === 10) verts.push({ x: coord(value, 'LWPOLYLINE'), y: NaN, bulge: 0 });
        else if (code === 20 && verts.length) verts.at(-1).y = coord(value, 'LWPOLYLINE');
        else if (code === 42 && verts.length) verts.at(-1).bulge = coord(value, 'LWPOLYLINE bulge');
      }
      addPolyline(verts, closed);
    } else if (type === 'POLYLINE') {
      const flags = Number(get(fields, 70, 0));
      if (flags & (8 | 16 | 64)) fail('DXF POLYLINE: 3D polylines and meshes are not supported');
      const verts = [];
      while (i < records.length && records[i][1] !== 'SEQEND') {
        if (records[i][0] !== 0) { i++; continue; }
        const v = group();
        if (v.type !== 'VERTEX') fail('DXF POLYLINE: expected VERTEX');
        if (verts.length >= MAX_LOOP_POINTS) fail('DXF POLYLINE has too many vertices');
        verts.push({ x: coord(get(v.fields, 10), 'VERTEX'), y: coord(get(v.fields, 20), 'VERTEX'), bulge: Number(get(v.fields, 42, 0)) || 0 });
      }
      if (i < records.length) group(); // SEQEND
      addPolyline(verts, (flags & 1) === 1);
    } else if (type === 'INSERT') {
      fail('DXF uses block inserts; explode them in the CAD program first');
    } else if (type === 'SPLINE' || type === 'ELLIPSE') {
      fail(`DXF ${type} is not supported; convert it to polylines or arcs in the CAD program first`);
    } else {
      ignored.set(type, (ignored.get(type) ?? 0) + 1);
    }
  }
  for (const [type, n] of ignored) warnings.push(`ignored ${n} ${type} entit${n === 1 ? 'y' : 'ies'} (not geometry to cut)`);
  return { loops, circles, pieces };

  function addPolyline(verts, closed) {
    if (verts.length < 2 || verts.some((v) => !Number.isFinite(v.y))) fail('DXF polyline: needs at least two complete vertices');
    const pts = [[verts[0].x, verts[0].y]];
    const n = closed ? verts.length : verts.length - 1;
    for (let k = 0; k < n; k++) {
      const p = verts[k], q = verts[(k + 1) % verts.length];
      pts.push(...bulgePoints([p.x, p.y], [q.x, q.y], p.bulge, tolerance));
    }
    if (closed) { pts.pop(); loops.push(pts); } else pieces.push(pts);
  }
}

/** Chain open pieces end to end into closed loops; every end must meet exactly one other. */
function chain(pieces, join) {
  const key = ([x, y]) => `${Math.round(x / join)},${Math.round(y / join)}`;
  const ends = new Map();
  const add = (k, ref) => { const list = ends.get(k) ?? []; list.push(ref); ends.set(k, list); };
  pieces.forEach((p, idx) => { add(key(p[0]), { idx, atStart: true }); add(key(p.at(-1)), { idx, atStart: false }); });
  for (const [k, list] of ends) {
    if (list.length !== 2) {
      const [x, y] = k.split(',').map((v) => Number(v) * join);
      fail(list.length === 1 ? `open contour: an end at ${x.toFixed(2)}, ${y.toFixed(2)} meets nothing` : `contours branch at ${x.toFixed(2)}, ${y.toFixed(2)}`);
    }
  }
  const used = new Set();
  const loops = [];
  for (let s = 0; s < pieces.length; s++) {
    if (used.has(s)) continue;
    const loop = [];
    let idx = s, forward = true;
    for (;;) {
      used.add(idx);
      const p = forward ? pieces[idx] : [...pieces[idx]].reverse();
      loop.push(...p.slice(0, -1));
      const endKey = key(p.at(-1));
      const next = ends.get(endKey).find((r) => r.idx !== idx || ends.get(endKey).every((q) => q.idx === idx));
      if (next.idx === s) break;
      if (used.has(next.idx)) fail('contours branch or overlap');
      idx = next.idx;
      forward = next.atStart;
    }
    loops.push(loop);
  }
  return loops;
}

const area2 = (pts) => pts.reduce((a, [x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x1 * y2 - x2 * y1; }, 0);
function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Remove points closer than `eps` to the previous one, and a repeated closing point. */
function clean(pts, eps) {
  const out = [];
  for (const p of pts) if (!out.length || Math.hypot(p[0] - out.at(-1)[0], p[1] - out.at(-1)[1]) > eps) out.push(p);
  while (out.length > 1 && Math.hypot(out[0][0] - out.at(-1)[0], out[0][1] - out.at(-1)[1]) <= eps) out.pop();
  return out;
}

/**
 * Read a DXF drawing into a ragbaz.cut-profile/1 document. Loops are grouped
 * into parts by nesting (a loop inside a part's outline is its hole; one
 * inside a hole starts a new part). `units` applies when the file has no
 * $INSUNITS; output is always in mm. `sheet` is required ({width, height}
 * in mm); `title` and `material` are as in the profile.
 */
export function dxfToProfile(text, { title, material, sheet, units } = {}) {
  const warnings = [];
  const records = readPairs(text);
  const ins = records.findIndex(([c, v]) => c === 9 && v === '$INSUNITS');
  let drawingUnits = ins >= 0 ? UNITS_BY_CODE[Number(records[ins + 1]?.[1])] : undefined;
  if (ins >= 0 && !drawingUnits) {
    if (Number(records[ins + 1]?.[1]) !== 0) fail('DXF units are not millimetres or inches');
  }
  drawingUnits ??= units;
  if (!drawingUnits) fail('DXF has no $INSUNITS; pass units: "mm" or "in"');
  if (!(drawingUnits in SCALE)) fail('Units are mm or in');
  const scale = SCALE[drawingUnits];
  const tolerance = CHORD_TOLERANCE_MM / scale;
  const { loops, circles, pieces } = readEntities(records, tolerance, warnings);
  const all = [...loops, ...chain(pieces, JOIN_TOLERANCE_MM / scale)]
    .map((pts) => clean(pts.map(([x, y]) => [x * scale, y * scale]), 1e-4))
    .filter((pts) => {
      if (pts.length >= 3 && Math.abs(area2(pts)) > 1e-6) return true;
      warnings.push('dropped a degenerate contour');
      return false;
    });
  for (const pts of all) if (pts.length > MAX_LOOP_POINTS) fail(`a contour has more than ${MAX_LOOP_POINTS} points after arcs are expanded`);
  const contours = [
    ...all.map((pts) => ({ poly: pts, contour: { points: pts.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]) } })),
    ...circles.map(([x, y, r]) => {
      const [cx, cy, rr] = [x * scale, y * scale, r * scale];
      const poly = Array.from({ length: 72 }, (_, k) => [cx + rr * Math.cos((k * Math.PI) / 36), cy + rr * Math.sin((k * Math.PI) / 36)]);
      return { poly, contour: { circle: [Math.round(cx * 1e4) / 1e4, Math.round(cy * 1e4) / 1e4, Math.round(rr * 1e4) / 1e4] } };
    }),
  ];
  if (!contours.length) fail('DXF has no closed contours to cut');
  // Depth = number of other contours containing this one.
  const depth = contours.map((c, k) => contours.filter((o, j) => j !== k && inside(c.poly[0], o.poly)).length);
  const area = contours.map((c) => Math.abs(area2(c.poly)));
  const outers = contours.map((_, k) => k).filter((k) => depth[k] % 2 === 0);
  // Order parts by their lower-left corner, so ids are stable.
  const corner = (k) => contours[k].poly.reduce(([mx, my], [x, y]) => [Math.min(mx, x), Math.min(my, y)], [Infinity, Infinity]);
  outers.sort((a, b) => { const [ax, ay] = corner(a), [bx, by] = corner(b); return ay - by || ax - bx; });
  const parts = outers.map((k, n) => ({ id: `part-${n + 1}`, contours: [contours[k].contour] }));
  contours.forEach((c, k) => {
    if (depth[k] % 2 === 0) return;
    // The hole belongs to the smallest outer that contains it.
    let best = -1;
    outers.forEach((o, n) => { if (depth[o] === depth[k] - 1 && inside(c.poly[0], contours[o].poly) && (best < 0 || area[o] < area[outers[best]])) best = n; });
    parts[best].contours.push(c.contour);
  });
  const profile = {
    version: PROFILE_VERSION, title: title ?? 'Imported DXF', units: 'mm',
    material, sheet, parts,
  };
  validateCutProfile(profile); // throws with the reason a person can act on
  return { profile, warnings };
}

export { DxfError };
