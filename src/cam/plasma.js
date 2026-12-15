// Plasma CAM: from a data-only 2D cut profile to a planned toolpath, G-code
// and an SVG preview. Pure and deterministic: no I/O, no randomness, no
// evaluation of anything taken from the input.
//
//   validateCutProfile(input)              -> frozen ragbaz.cut-profile/1
//   planPlasmaCut(profile, process)        -> ragbaz.toolpath/1
//   toolpathGcode(toolpath, {dialect})     -> G-code text (linuxcnc | grbl)
//   toolpathSvg(toolpath)                  -> escaped SVG preview
//   toolpathSummary(toolpath)              -> lengths, pierces, time estimate
//
// What the planner does: classifies each part's contours into one outer
// boundary and its holes, offsets them by half the kerf (outer outwards, holes
// inwards), cuts holes before their outer contour so the part stays put,
// cuts outer contours clockwise and holes counter-clockwise, starts each cut
// on the scrap side with a straight lead-in, and orders parts and holes
// nearest-neighbour from the machine origin. Every point it emits is checked
// against the sheet.
//
// Parts may sit inside another part's hole (islands); they are cut first.
//
// What it does not do: automatic nesting, arcs other than full circles, common-line cutting, torch height control, or any guarantee that a
// machine, material or operator is safe. It is a planning aid; a person checks
// the G-code on their machine.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/plasma

export const PROFILE_VERSION = 'ragbaz.cut-profile/1';
export const TOOLPATH_VERSION = 'ragbaz.toolpath/1';

const UNITS = { mm: 1, in: 25.4 };
const MAX_PARTS = 64;
/** The most parts one ragbaz.cut-profile/1 may hold (one sheet, for nesting). */
export const PROFILE_MAX_PARTS = MAX_PARTS;
const MAX_CONTOURS = 64;          // per part
const MAX_POINTS = 2048;          // per polygon contour
const MAX_TOTAL_POINTS = 65536;
const MAX_EXTENT_MM = 20000;      // 20 m: no table is larger
const ID = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const EPS = 1e-9;

class CamError extends TypeError {}
const fail = (message) => { throw new CamError(message); };
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
/** Scale to millimetres, rounded to a nanometre so inch input stays exact enough to compare. */
const mm = (v, scale) => Math.round(v * scale * 1e6) / 1e6;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const onlyKeys = (o, keys, what) => {
  for (const k of Object.keys(o)) if (!keys.includes(k)) fail(`Unsupported ${what} field: ${k}`);
};

// ── geometry ───────────────────────────────────────────────────────────

const area2 = (pts) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return a; // twice the signed area; > 0 counter-clockwise
};
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function segmentsCross(p1, p2, p3, p4) {
  const d = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  if (((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS))) return true;
  const on = (a, b, c) => Math.abs(d(a, b, c)) <= EPS
    && Math.min(a[0], b[0]) - EPS <= c[0] && c[0] <= Math.max(a[0], b[0]) + EPS
    && Math.min(a[1], b[1]) - EPS <= c[1] && c[1] <= Math.max(a[1], b[1]) + EPS;
  return on(p3, p4, p1) || on(p3, p4, p2) || on(p1, p2, p3) || on(p1, p2, p4);
}

/** True if a closed polygon crosses or touches itself (non-adjacent edges). */
function selfIntersects(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
    }
  }
  return false;
}

function polygonsCross(a, b) {
  for (let i = 0; i < a.length; i++) {
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

function inside(pt, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function pointSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Smallest distance from segment a→b to a polygon's outline (0 if they cross). */
function segmentPolygonGap(a, b, poly) {
  let d = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    if (segmentsCross(a, b, p, q)) return 0;
    d = Math.min(d, pointSegment(a, p, q), pointSegment(b, p, q), pointSegment(p, a, b), pointSegment(q, a, b));
  }
  return d;
}

/** Smallest distance between two non-crossing polygons' outlines. */
function polygonGap(a, b) {
  let d = Infinity;
  for (const [p, q] of [[a, b], [b, a]]) {
    for (const pt of p) for (let i = 0; i < q.length; i++) d = Math.min(d, pointSegment(pt, q[i], q[(i + 1) % q.length]));
  }
  return d;
}

/** A circle as a polygon, for containment and crossing tests only. */
const circlePolygon = ([cx, cy], r, n = 72) =>
  Array.from({ length: n }, (_, i) => [cx + r * Math.cos((2 * Math.PI * i) / n), cy + r * Math.sin((2 * Math.PI * i) / n)]);

/**
 * Offset a simple counter-clockwise polygon by `delta` (> 0 grows it). Edges
 * move along their outward normal and meet at mitred corners; a corner whose
 * mitre would exceed 4×|delta| is bevelled. The result must stay simple and
 * keep its orientation, or the contour is too small for this kerf.
 */
function offsetPolygon(pts, delta) {
  const n = pts.length;
  const out = [];
  const normal = (a, b) => { const l = dist(a, b); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; }; // right of a→b = outward for CCW
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
    const n1 = normal(prev, cur), n2 = normal(cur, next);
    const bis = [n1[0] + n2[0], n1[1] + n2[1]];
    const bl = Math.hypot(...bis);
    const cos = n1[0] * n2[0] + n1[1] * n2[1];
    const miter = bl > EPS ? 2 / bl : Infinity; // length factor of the mitre
    if (miter * Math.abs(delta) > 4 * Math.abs(delta) || bl <= EPS) {
      out.push([cur[0] + n1[0] * delta, cur[1] + n1[1] * delta], [cur[0] + n2[0] * delta, cur[1] + n2[1] * delta]);
    } else if (cos > 1 - 1e-12) {
      out.push([cur[0] + n1[0] * delta, cur[1] + n1[1] * delta]); // collinear
    } else {
      out.push([cur[0] + (bis[0] / bl) * miter * delta, cur[1] + (bis[1] / bl) * miter * delta]);
    }
  }
  const a0 = area2(pts), a1 = area2(out);
  if (!(a1 > EPS) || Math.sign(a0) !== Math.sign(a1) || selfIntersects(out)) return null;
  return out;
}

// ── profile contract ──────────────────────────────────────────────────

function readContour(c, scale, where) {
  if (!isObject(c)) fail(`${where}: contour must be an object`);
  if ('circle' in c) {
    onlyKeys(c, ['circle'], 'circle contour');
    const v = c.circle;
    if (!Array.isArray(v) || v.length !== 3 || !v.every(finite) || !(v[2] > 0)) fail(`${where}: circle is [x, y, radius] with radius > 0`);
    return { kind: 'circle', center: [mm(v[0], scale), mm(v[1], scale)], radius: mm(v[2], scale) };
  }
  onlyKeys(c, ['points'], 'polygon contour');
  const p = c.points;
  if (!Array.isArray(p) || p.length < 3 || p.length > MAX_POINTS) fail(`${where}: a polygon has 3 to ${MAX_POINTS} points`);
  const pts = p.map((q) => {
    if (!Array.isArray(q) || q.length !== 2 || !q.every(finite)) fail(`${where}: each point is [x, y]`);
    return [mm(q[0], scale), mm(q[1], scale)];
  });
  // Drop a repeated closing point; refuse other repeats.
  if (dist(pts[0], pts.at(-1)) <= EPS) pts.pop();
  for (let i = 0; i < pts.length; i++) if (dist(pts[i], pts[(i + 1) % pts.length]) <= EPS) fail(`${where}: repeated point`);
  if (pts.length < 3) fail(`${where}: a polygon has at least 3 distinct points`);
  if (Math.abs(area2(pts)) <= EPS) fail(`${where}: polygon has no area`);
  if (selfIntersects(pts)) fail(`${where}: polygon crosses itself`);
  return { kind: 'polygon', points: area2(pts) > 0 ? pts : pts.reverse() }; // stored counter-clockwise
}

const contourPolygon = (c) => (c.kind === 'circle' ? circlePolygon(c.center, c.radius) : c.points);
const contourBounds = (c) => {
  if (c.kind === 'circle') return [c.center[0] - c.radius, c.center[1] - c.radius, c.center[0] + c.radius, c.center[1] + c.radius];
  const xs = c.points.map((p) => p[0]), ys = c.points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/**
 * Validate a ragbaz.cut-profile/1 document. Coordinates are in `units`, with
 * the sheet's lower-left corner at 0,0; each part is placed by `at`. The result
 * is normalised to millimetres, with each part's contours classified into its
 * one outer boundary and its holes.
 */
export function validateCutProfile(input) {
  if (!isObject(input)) fail('Expected object');
  onlyKeys(input, ['version', 'title', 'units', 'material', 'sheet', 'parts'], 'profile');
  if (input.version !== PROFILE_VERSION) fail('Unsupported cut profile version');
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 120 || /[\p{Cc}\p{Cf}]/u.test(input.title)) fail('Title is 1 to 120 printable characters');
  if (!(input.units in UNITS)) fail('Units are mm or in');
  const scale = UNITS[input.units];
  const m = input.material;
  if (!isObject(m)) fail('Material is required');
  onlyKeys(m, ['name', 'thickness'], 'material');
  if (typeof m.name !== 'string' || !m.name.trim() || m.name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(m.name)) fail('Material name is 1 to 60 printable characters');
  if (!finite(m.thickness) || m.thickness <= 0 || m.thickness * scale > 50) fail('Material thickness is above 0 and at most 50 mm');
  const s = input.sheet;
  if (!isObject(s)) fail('Sheet is required');
  onlyKeys(s, ['width', 'height'], 'sheet');
  for (const k of ['width', 'height']) if (!finite(s[k]) || s[k] <= 0 || s[k] * scale > MAX_EXTENT_MM) fail(`Sheet ${k} is above 0 and at most ${MAX_EXTENT_MM} mm`);
  if (!Array.isArray(input.parts) || input.parts.length < 1 || input.parts.length > MAX_PARTS) fail(`A profile has 1 to ${MAX_PARTS} parts`);
  const ids = new Set();
  let total = 0;
  const parts = input.parts.map((p, pi) => {
    if (!isObject(p)) fail(`Part ${pi} must be an object`);
    onlyKeys(p, ['id', 'at', 'contours'], 'part');
    if (typeof p.id !== 'string' || !ID.test(p.id) || ids.has(p.id)) fail(`Part ${pi}: invalid or duplicate id`);
    ids.add(p.id);
    const at = p.at ?? [0, 0];
    if (!Array.isArray(at) || at.length !== 2 || !at.every(finite)) fail(`Part ${p.id}: at is [x, y]`);
    if (!Array.isArray(p.contours) || p.contours.length < 1 || p.contours.length > MAX_CONTOURS) fail(`Part ${p.id}: 1 to ${MAX_CONTOURS} contours`);
    const contours = p.contours.map((c, ci) => {
      const read = readContour(c, scale, `Part ${p.id} contour ${ci}`);
      total += read.kind === 'polygon' ? read.points.length : 1;
      // Place the part on the sheet.
      const [dx, dy] = [mm(at[0], scale), mm(at[1], scale)];
      return read.kind === 'circle'
        ? { ...read, center: [read.center[0] + dx, read.center[1] + dy] }
        : { ...read, points: read.points.map(([x, y]) => [x + dx, y + dy]) };
    });
    if (total > MAX_TOTAL_POINTS) fail('Profile is too large');
    // Contours of one part may not cross; nesting decides outer and holes.
    const polys = contours.map(contourPolygon);
    for (let i = 0; i < polys.length; i++) for (let j = i + 1; j < polys.length; j++) {
      if (polygonsCross(polys[i], polys[j])) fail(`Part ${p.id}: contours ${i} and ${j} cross or touch`);
    }
    const depth = polys.map((poly, i) => polys.filter((other, j) => j !== i && inside(poly[0], other)).length);
    const outers = depth.flatMap((d, i) => (d === 0 ? [i] : []));
    if (outers.length !== 1) fail(`Part ${p.id}: exactly one outer contour (found ${outers.length}); make separate parts for separate pieces`);
    if (depth.some((d) => d > 1)) fail(`Part ${p.id}: an island inside a hole must be its own part`);
    const outer = contours[outers[0]];
    const holes = contours.filter((_, i) => i !== outers[0]);
    const [x0, y0, x1, y1] = contourBounds(outer);
    if (x0 < 0 || y0 < 0 || x1 > mm(s.width, scale) || y1 > mm(s.height, scale)) fail(`Part ${p.id} does not fit on the sheet`);
    return Object.freeze({ id: p.id, outer, holes: Object.freeze(holes), bounds: [x0, y0, x1, y1] });
  });
  // Parts may not overlap. A part may sit inside another part's hole (an
  // island, nested to save material); then it is cut before that part.
  const within = new Map();
  const hasIn = (inner, hole) => !polygonsCross(contourPolygon(inner.outer), contourPolygon(hole))
    && inside(contourPolygon(inner.outer)[0], contourPolygon(hole));
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i].bounds, b = parts[j].bounds;
    if (!(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3])) continue;
    const [pi, pj] = [parts[i], parts[j]];
    if (pj.holes.some((h) => hasIn(pi, h))) within.set(pi.id, pj.id);
    else if (pi.holes.some((h) => hasIn(pj, h))) within.set(pj.id, pi.id);
    else fail(`Parts ${pi.id} and ${pj.id} overlap`);
  }
  // A part can only be inside one other part's hole: the smallest such part wins.
  const nested = parts.map((p) => (within.has(p.id) ? Object.freeze({ ...p, within: smallestContainer(p, parts, hasIn) }) : p));
  return Object.freeze({
    version: PROFILE_VERSION, title: input.title.trim(), units: input.units,
    material: Object.freeze({ name: m.name.trim(), thicknessMm: mm(m.thickness, scale) }),
    sheet: Object.freeze({ widthMm: mm(s.width, scale), heightMm: mm(s.height, scale) }),
    parts: Object.freeze(nested),
  });
}

function smallestContainer(part, parts, hasIn) {
  const area = (p) => (p.bounds[2] - p.bounds[0]) * (p.bounds[3] - p.bounds[1]);
  return parts.filter((o) => o !== part && o.holes.some((h) => hasIn(part, h))).sort((x, y) => area(x) - area(y))[0].id;
}

// ── planning ───────────────────────────────────────────────────────────

const PROCESS_LIMITS = {
  kerf: [0.2, 6], feedRate: [50, 20000], pierceDelay: [0, 10], pierceHeight: [0.5, 15],
  cutHeight: [0.3, 10], safeHeight: [1, 100], leadIn: [0.5, 25], rapidRate: [500, 60000],
};

/** Check process parameters (all in mm, mm/min and seconds). */
export function validateProcess(process) {
  if (!isObject(process)) fail('Process parameters are required');
  onlyKeys(process, [...Object.keys(PROCESS_LIMITS), 'clearHeight', 'routeRapids'], 'process');
  const out = {};
  for (const [k, [lo, hi]] of Object.entries(PROCESS_LIMITS)) {
    const v = process[k];
    if (!finite(v) || v < lo || v > hi) fail(`Process ${k} must be between ${lo} and ${hi}`);
    out[k] = v;
  }
  if (out.cutHeight > out.pierceHeight) fail('Cut height must not exceed pierce height');
  if (out.safeHeight < out.pierceHeight) fail('Safe height must be at least the pierce height');
  // Optional: the height for a rapid that passes over a part already cut,
  // which may have tipped up. Defaults to the safe height.
  if (process.clearHeight !== undefined) {
    const v = process.clearHeight;
    if (!finite(v) || v < out.safeHeight || v > 100) fail('Process clearHeight must be between the safe height and 100');
    out.clearHeight = v;
  }
  // Optional: steer rapids around cut parts instead of only lifting over them.
  if (process.routeRapids !== undefined) {
    if (typeof process.routeRapids !== 'boolean') fail('Process routeRapids must be true or false');
    if (process.routeRapids) out.routeRapids = true;
  }
  return Object.freeze(out);
}

/**
 * Whether a rapid a→b passes over a cut part: it crosses the part's outline
 * or ends inside it. Bounds first, so most pairs cost four comparisons.
 */
function crossesShape(a, b, shape) {
  const [x0, y0, x1, y1] = shape.bounds;
  if (Math.max(a[0], b[0]) < x0 || Math.min(a[0], b[0]) > x1 || Math.max(a[1], b[1]) < y0 || Math.min(a[1], b[1]) > y1) return false;
  if (inside(a, shape.outer) || inside(b, shape.outer)) return true;
  const poly = shape.outer;
  for (let i = 0; i < poly.length; i++) if (segmentsCross(a, b, poly[i], poly[(i + 1) % poly.length])) return true;
  return false;
}

/**
 * Travel (mm) the planner accepts to avoid a rapid over one cut part when it
 * picks the next part. On the sample sheets any value from 100 to 5000 gives
 * the same plans; 250 is the middle of that range.
 */
const CROSSING_PENALTY_MM = 250;

/** `rapidOver` appears in a toolpath only on rapids that pass over cut parts, `rapidVia` only on routed ones. */
const overField = (c, pt) => ({
  ...(c.rapidVia?.length ? { rapidVia: Object.freeze(c.rapidVia.map(pt)) } : {}),
  ...(c.rapidOver?.length ? { rapidOver: Object.freeze([...c.rapidOver]) } : {}),
});

const ROUTE_MAX_NODES = 256;
/** Corners of one cut part's grown hull at most; a round part gets this many. */
const ROUTE_PART_NODES = 16;

/** Convex hull of a polygon, counter-clockwise (Andrew's monotone chain). */
function convexHull(pts) {
  const p = [...pts].sort((u, v) => u[0] - v[0] || u[1] - v[1]);
  const turn = (o, u, v) => (u[0] - o[0]) * (v[1] - o[1]) - (u[1] - o[1]) * (v[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const q of list) {
      while (h.length >= 2 && turn(h.at(-2), h.at(-1), q) <= EPS) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half([...p].reverse())];
}

/**
 * A cut part as the router sees it: its outline (a true circle for a round
 * part), bounds, and the outward directions of its convex hull's edges. A gap
 * over 90° between two directions is split, so a sharp corner is bevelled
 * instead of mitred far out.
 */
function routeShape(part) {
  const o = part.outer;
  const shape = { bounds: part.bounds, outer: contourPolygon(o) };
  if (o.kind === 'circle') return { ...shape, circle: { center: o.center, r: o.radius }, dirs: null };
  const hull = convexHull(o.points);
  const angles = hull.map((p, i) => { const q = hull[(i + 1) % hull.length]; return Math.atan2(-(q[0] - p[0]), q[1] - p[1]); });
  const dirs = [];
  for (let i = 0; i < angles.length; i++) {
    let gap = angles[(i + 1) % angles.length] - angles[i];
    while (gap <= 0) gap += 2 * Math.PI;
    const k = Math.ceil(gap / (Math.PI / 2) - 1e-9);
    for (let j = 0; j < k; j++) dirs.push(angles[i] + (gap * j) / k);
  }
  return { ...shape, hull, dirs };
}

/**
 * The corners of a cut part's convex hull grown by `margin`: where the
 * tangents to the hull, moved out by `margin`, meet. Every tangent touches
 * the hull grown round by `margin`, so the polygon they bound contains it, and
 * a path outside that polygon keeps `margin` from the part. A hull with more
 * than `budget` directions (a round part, or a long smooth curve) gets
 * `budget` evenly spaced ones instead; at 4 that is the part's grown bounds.
 */
function grownCorners(shape, margin, budget) {
  const support = shape.circle
    ? (ux, uy) => shape.circle.center[0] * ux + shape.circle.center[1] * uy + shape.circle.r
    : (ux, uy) => Math.max(...shape.hull.map((p) => p[0] * ux + p[1] * uy));
  const dirs = shape.dirs && shape.dirs.length <= budget ? shape.dirs : Array.from({ length: budget }, (_, i) => (2 * Math.PI * i) / budget);
  const lines = dirs.map((t) => { const u = [Math.cos(t), Math.sin(t)]; return [u, support(u[0], u[1]) + margin]; });
  return lines.map(([u, h], i) => {
    const [v, g] = lines[(i + 1) % lines.length];
    const det = u[0] * v[1] - u[1] * v[0];
    return [(h * v[1] - g * u[1]) / det, (u[0] * g - v[0] * h) / det];
  });
}

/**
 * Whether segment p→q comes within `k` of a cut part's outline, crosses it or
 * ends inside it. Stops at the first edge that is too near.
 */
function nearShape(p, q, s, k) {
  if (s.circle) {
    const { center: c, r } = s.circle;
    return dist(p, c) < r || dist(q, c) < r || pointSegment(c, p, q) < r + k;
  }
  if (inside(p, s.outer) || inside(q, s.outer)) return true;
  const poly = s.outer;
  const [lx, ly, hx, hy] = [Math.min(p[0], q[0]) - k, Math.min(p[1], q[1]) - k, Math.max(p[0], q[0]) + k, Math.max(p[1], q[1]) + k];
  for (let i = 0; i < poly.length; i++) {
    const u = poly[i], v = poly[(i + 1) % poly.length];
    // An edge whose box is more than k from the segment's box is far enough.
    if (Math.max(u[0], v[0]) < lx || Math.min(u[0], v[0]) > hx || Math.max(u[1], v[1]) < ly || Math.min(u[1], v[1]) > hy) continue;
    if (segmentsCross(p, q, u, v) || pointSegment(p, u, v) < k || pointSegment(q, u, v) < k || pointSegment(u, p, q) < k || pointSegment(v, p, q) < k) return true;
  }
  return false;
}

/**
 * Whether a rapid leg p→q keeps at least `kerf` from every cut part's outline.
 * The first leg starts on the kerf path of the part just cut (`leaving`), half
 * a kerf from its outline: it must not cross that part, and must be a kerf
 * clear of it once a kerf away from where it starts.
 */
function legClear(p, q, cut, kerf, leaving) {
  for (const s of cut) {
    const [x0, y0, x1, y1] = s.bounds;
    if (Math.max(p[0], q[0]) < x0 - kerf || Math.min(p[0], q[0]) > x1 + kerf || Math.max(p[1], q[1]) < y0 - kerf || Math.min(p[1], q[1]) > y1 + kerf) continue;
    if (s === leaving) {
      if (crossesShape(p, q, s)) return false;
      const l = dist(p, q);
      if (l <= kerf) continue;
      if (nearShape([p[0] + ((q[0] - p[0]) * kerf) / l, p[1] + ((q[1] - p[1]) * kerf) / l], q, s, kerf)) return false;
    } else if (nearShape(p, q, s, kerf)) return false;
  }
  return true;
}

/**
 * The shortest way from a to b that keeps a kerf from every cut part: the
 * waypoints between a and b, or null when there is none on the sheet. The
 * waypoints are the corners of the cut parts' convex hulls grown by `margin`
 * (Lozano-Pérez and Wesley's visibility graph; with polygonal obstacles its
 * shortest path is the Euclidean shortest path), plus a point straight out
 * from the part just cut along its lead-in, so the rapid can leave it square.
 * Dijkstra, with each leg tested only when reached.
 */
function routeAround(a, b, cut, { margin, kerf, W, H, leaving, exit }) {
  const pointClear = (p) => p[0] >= 0 && p[1] >= 0 && p[0] <= W && p[1] <= H && legClear(p, p, cut, kerf, null);
  const nodes = [a, b];
  if (exit && pointClear(exit)) nodes.push(exit);
  const budget = Math.max(4, Math.min(ROUTE_PART_NODES, 4 * Math.floor((ROUTE_MAX_NODES - nodes.length) / (4 * cut.length))));
  for (const s of cut) {
    s.corners ??= new Map();
    if (!s.corners.has(budget)) s.corners.set(budget, grownCorners(s, margin, budget));
    for (const p of s.corners.get(budget)) {
      if (nodes.length >= ROUTE_MAX_NODES) break;
      if (pointClear(p)) nodes.push(p);
    }
  }
  const n = nodes.length, best = new Array(n).fill(Infinity), prev = new Array(n).fill(-1), done = new Array(n).fill(false);
  best[0] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && best[i] < Infinity && (u < 0 || best[i] < best[u])) u = i;
    if (u < 0) return null;
    if (u === 1) break;
    done[u] = true;
    for (let v = 1; v < n; v++) {
      if (done[v]) continue;
      const d = best[u] + dist(nodes[u], nodes[v]);
      if (d < best[v] - EPS && legClear(nodes[u], nodes[v], cut, kerf, u === 0 ? leaving : null)) { best[v] = d; prev[v] = u; }
    }
  }
  const via = [];
  for (let v = prev[1]; v > 0; v = prev[v]) via.unshift(nodes[v]);
  return via;
}

/** Start a closed loop at index k. */
const rotate = (pts, k) => pts.slice(k).concat(pts.slice(0, k));

/**
 * One planned contour: the kerf-compensated loop in cutting direction, its
 * lead-in point on the scrap side, and where the cut starts on the loop.
 */
function planContour(contour, role, process, sheet, where, toward = null) {
  const half = process.kerf / 2;
  const grow = role === 'outer' ? half : -half;
  if (contour.kind === 'circle') {
    const r = contour.radius + grow;
    if (r <= half) fail(`${where}: hole is too small for this kerf`);
    const [cx, cy] = contour.center;
    // Start on the circle's left; lead in from the scrap side along the radius.
    const start = [cx - r, cy];
    const lead = Math.min(process.leadIn, role === 'hole' ? r * 0.6 : process.leadIn);
    if (lead < 0.5) fail(`${where}: hole is too small for a lead-in`);
    const from = role === 'outer' ? [start[0] - lead, cy] : [start[0] + lead, cy];
    return { role, kind: 'circle', center: [cx, cy], radius: r, start, leadFrom: from, direction: role === 'outer' ? 'cw' : 'ccw' };
  }
  const loop = offsetPolygon(contour.points, grow);
  if (!loop) fail(`${where}: contour is too small or too sharp for this kerf`);
  // Start at the middle of the longest edge, away from corners. An outer cut
  // ends where it starts, so with `toward` (where the torch goes next) it
  // starts on the longest edge that faces there and is long enough to start
  // on cleanly (4 lead-ins, at least 10 mm): the next rapid then leaves the
  // part instead of crossing it.
  const lens = loop.map((p, i) => dist(p, loop[(i + 1) % loop.length]));
  let best = 0;
  for (let i = 1; i < loop.length; i++) if (lens[i] > lens[best] + EPS) best = i;
  if (role === 'outer' && toward) {
    const faces = (i) => {
      const [p, q] = [loop[i], loop[(i + 1) % loop.length]];
      return ((q[1] - p[1]) * (toward[0] - p[0]) - (q[0] - p[0]) * (toward[1] - p[1])) > EPS; // right of a CCW edge: outside
    };
    let pick = -1;
    for (let i = 0; i < loop.length; i++) {
      if (lens[i] >= Math.max(4 * process.leadIn, 10) && faces(i) && (pick < 0 || lens[i] > lens[pick] + EPS)) pick = i;
    }
    if (pick >= 0) best = pick;
  }
  const bestLen = lens[best];
  const a = loop[best], b = loop[(best + 1) % loop.length];
  const start = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const outward = [(b[1] - a[1]) / bestLen, -(b[0] - a[0]) / bestLen]; // loop is CCW
  // Outer: lead from outside. Hole: lead from inside the hole.
  const sign = role === 'outer' ? 1 : -1;
  let lead = Math.min(process.leadIn, bestLen / 2);
  let from;
  for (;; lead /= 2) {
    if (lead < 0.5) fail(`${where}: no room for a lead-in`);
    from = [start[0] + outward[0] * lead * sign, start[1] + outward[1] * lead * sign];
    if (role === 'outer' ? !inside(from, loop) : inside(from, loop)) break;
  }
  // CCW loop starting at `best + 1` passes through b first; cut from the
  // midpoint: outer clockwise (reverse), holes counter-clockwise.
  const ccw = [start, ...rotate(loop, (best + 1) % loop.length)];
  const path = role === 'outer' ? [start, ...ccw.slice(1).reverse()] : ccw;
  return { role, kind: 'polygon', path, start, leadFrom: from, direction: role === 'outer' ? 'cw' : 'ccw' };
}

/** Length of a polyline. */
const pathLength = (pts) => pts.reduce((l, p, i) => (i ? l + dist(pts[i - 1], p) : 0), 0);

/** Rapid travel of a planned sequence, from the origin and back home. */
function rapidTravel(ordered) {
  let l = 0, at = [0, 0];
  for (const { contours } of ordered) for (const c of contours) {
    l += pathLength([at, ...(c.rapidVia ?? []), c.leadFrom]);
    at = c.start;
  }
  return l + dist(at, [0, 0]);
}

/**
 * A 2-opt pass over a cut order (Croes 1958): reverse a run of parts whenever
 * that shortens the tour from the origin through the parts' centres and back,
 * until no reversal does (at most 50 rounds). A run holding an island and its
 * host is never reversed, so an island stays before the part it sits in. The
 * centres are only an estimate; the planner compares the plan in full.
 */
function twoOpt(ids, parts) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  const centre = (id) => { const b = byId.get(id).bounds; return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
  const order = [...ids];
  const pts = order.map(centre);
  const at = (i) => (i < 0 || i >= pts.length ? [0, 0] : pts[i]);
  const islandAndHost = (i, j) => {
    const run = new Set(order.slice(i, j + 1));
    return order.slice(i, j + 1).some((id) => run.has(byId.get(id).within));
  };
  for (let round = 0, better = true; better && round < 50; round++) {
    better = false;
    for (let i = 0; i < order.length - 1; i++) for (let j = i + 1; j < order.length; j++) {
      const gain = dist(at(i - 1), at(i)) + dist(at(j), at(j + 1)) - dist(at(i - 1), at(j)) - dist(at(i), at(j + 1));
      if (gain > 1e-6 && !islandAndHost(i, j)) {
        order.splice(i, j - i + 1, ...order.slice(i, j + 1).reverse());
        pts.splice(i, j - i + 1, ...pts.slice(i, j + 1).reverse());
        better = true;
      }
    }
  }
  return order;
}

/**
 * Plan the cut of a validated (or raw) profile with `process` parameters.
 * Returns a frozen ragbaz.toolpath/1 document: the ordered contours with
 * their lead-ins, every coordinate in millimetres, and warnings a person
 * should read (holes smaller than the material is thick cut poorly).
 */
export function planPlasmaCut(input, processInput) {
  const profile = input?.version === PROFILE_VERSION && Object.isFrozen(input) ? input : validateCutProfile(input);
  const process = validateProcess(processInput);
  const warnings = [];
  const t = profile.material.thicknessMm;
  // An island needs at least a kerf of clearance to its hole, or the two cuts merge.
  const byId = new Map(profile.parts.map((p) => [p.id, p]));
  for (const part of profile.parts) {
    if (!part.within) continue;
    const island = contourPolygon(part.outer);
    const gap = Math.min(...byId.get(part.within).holes.map((h) => polygonGap(island, contourPolygon(h))));
    if (gap < process.kerf) fail(`${part.id}: ${gap.toFixed(2)} mm from the edge of ${part.within}'s hole, under the ${process.kerf} mm kerf`);
  }
  // Each contour's plan does not depend on the order, so plan them once.
  const plans = new Map(profile.parts.map((part) => [part.id, {
    holes: part.holes.map((h, i) => {
      if (h.kind === 'circle' && 2 * h.radius < 1.5 * t) warnings.push(`${part.id}: hole ${i} is ${(2 * h.radius).toFixed(1)} mm across, under 1.5× the ${t} mm material; expect a tapered hole, or drill it`);
      return planContour(h, 'hole', process, profile.sheet, `${part.id} hole ${i}`);
    }),
  }]));
  // With routeRapids, a rapid that passes over a cut part, or comes within a
  // kerf of one, goes around instead, on the cut parts' hulls grown by a
  // lead-in plus a kerf; where no way round exists one over a part is lifted.
  const route = process.routeRapids ? { margin: process.leadIn + process.kerf, kerf: process.kerf, W: profile.sheet.widthMm, H: profile.sheet.heightMm } : null;
  const routeShapes = route ? new Map(profile.parts.map((p) => [p.id, routeShape(p)])) : null;
  // With routeRapids the planner tries three orders and keeps the one with
  // the least rapid travel, the first on a tie: nearest-first with the
  // crossing penalty, nearest-first by routed length, and the better of those
  // two improved by 2-opt. Each is planned in full before it is compared.
  let ordered = sequence(false);
  if (route) {
    const tryOrder = (byRoute, fixed) => {
      try { return sequence(byRoute, fixed); } catch (e) { if (!(e instanceof CamError)) throw e; return null; }
    };
    const other = tryOrder(true);
    if (other && rapidTravel(other) < rapidTravel(ordered) - EPS) ordered = other;
    const third = tryOrder(false, twoOpt(ordered.map((o) => o.part), profile.parts));
    if (third && rapidTravel(third) < rapidTravel(ordered) - EPS) ordered = third;
  }
  function sequence(byRoute, fixed = null) {
    let at = [0, 0];
    // A part that is cut out may tip up and catch the torch. Each outer cut
    // starts (and so ends) facing the next part, so the rapid leaves it; a
    // rapid that still passes over a cut part is marked and lifted.
    const cut = [];
    const over = (a, b) => cut.filter((c) => crossesShape(a, b, c)).map((c) => c.id);
    let leaving = null, exit = null;
    const rapid = (a, b) => {
      const ids = over(a, b);
      if (!route) return { rapidOver: ids };
      const shapes = cut.map((c) => c.route);
      const from = leaving;
      leaving = null;
      if (legClear(a, b, shapes, route.kerf, from)) return { rapidOver: ids };
      const via = routeAround(a, b, shapes, { ...route, leaving: from, exit });
      return via ? { rapidVia: via, rapidOver: [] } : { rapidOver: ids };
    };
    const remaining = [...profile.parts];
    const ordered = [];
    const corner = (p) => [p.bounds[0], p.bounds[1]];
    // Nearest part (by its bounds' lower-left corner), ties by id: deterministic.
    // A part with an island still uncut in one of its holes waits for it, or
    // the island would drop with the hole's slug.
    const nearest = () => {
      if (fixed) return remaining.find((p) => p.id === fixed[profile.parts.length - remaining.length]);
      const ready = remaining.filter((p) => !remaining.some((q) => q.within === p.id));
      if (!byRoute) {
        // Distance to the part's lower-left corner, plus a penalty for each cut
        // part the straight rapid there would pass over: a clear part is worth
        // up to CROSSING_PENALTY_MM more travel.
        const cost = new Map(ready.map((p) => [p, dist(at, corner(p)) + CROSSING_PENALTY_MM * over(at, corner(p)).length]));
        ready.sort((a, b) => cost.get(a) - cost.get(b) || (a.id < b.id ? -1 : 1));
        return ready[0];
      }
      // By routed length: the way round cut parts, where the straight rapid
      // passes over one. The straight distance is a lower bound, so a part is
      // routed to only while it could still beat the best so far.
      const byDist = ready.map((p) => [dist(at, corner(p)), p]).sort((x, y) => x[0] - y[0] || (x[1].id < y[1].id ? -1 : 1));
      let best = null, bestCost = Infinity;
      for (const [d, p] of byDist) {
        if (d > bestCost + EPS) break;
        let c = d;
        const ids = over(at, corner(p));
        if (ids.length) {
          const via = routeAround(at, corner(p), cut.map((s) => s.route), { ...route, leaving: null, exit: null });
          c = via ? pathLength([at, ...via, corner(p)]) : d + CROSSING_PENALTY_MM * ids.length;
        }
        if (c < bestCost - EPS || (c <= bestCost + EPS && p.id < best.id)) { best = p; bestCost = c; }
      }
      return best;
    };
    let part = nearest();
    while (part) {
      remaining.splice(remaining.indexOf(part), 1);
      const { holes: planned } = plans.get(part.id);
      const holes = [...planned];
      // Holes nearest-neighbour, then the outer contour last.
      const contours = [];
      while (holes.length) {
        holes.sort((a, b) => dist(at, a.leadFrom) - dist(at, b.leadFrom));
        const h = holes.shift();
        contours.push({ ...h, ...rapid(at, h.leadFrom) });
        at = h.start;
      }
      // The part that goes next is chosen now, from here, so the outer cut can
      // end facing it; after the last part the torch goes home.
      const next = nearest();
      const outer = planContour(part.outer, 'outer', process, profile.sheet, `${part.id} outer`, next ? corner(next) : [0, 0]);
      contours.push({ ...outer, ...rapid(at, outer.leadFrom) });
      at = outer.start;
      cut.push({ id: part.id, bounds: part.bounds, outer: contourPolygon(part.outer), ...(route ? { route: routeShapes.get(part.id) } : {}) });
      if (route) {
        // The next rapid leaves this part from its cut's start: straight out along the lead-in is clear.
        const out = [outer.leadFrom[0] - outer.start[0], outer.leadFrom[1] - outer.start[1]], l = Math.hypot(...out);
        leaving = cut.at(-1).route;
        exit = [outer.start[0] + (out[0] / l) * route.margin, outer.start[1] + (out[1] / l) * route.margin];
      }
      ordered.push({ part: part.id, contours });
      part = next;
    }
    return ordered;
  }
  const crossings = ordered.flatMap((p) => p.contours).filter((c) => c.rapidOver.length);
  const routed = ordered.flatMap((p) => p.contours).filter((c) => c.rapidVia?.length).length;
  if (routed) warnings.push(`${routed} rapid${routed === 1 ? ' goes' : 's go'} around cut parts (routeRapids) instead of over them`);
  if (crossings.length) {
    const ids = [...new Set(crossings.flatMap((c) => c.rapidOver))].sort();
    warnings.push(`${crossings.length} rapid${crossings.length === 1 ? '' : 's'} pass${crossings.length === 1 ? 'es' : ''} over cut parts (${ids.join(', ')}); a tipped part can catch the torch. The G-code rises to ${process.clearHeight ?? process.safeHeight} mm (clearHeight) for ${crossings.length === 1 ? 'it' : 'them'}`);
  }
  const [W, H] = [profile.sheet.widthMm, profile.sheet.heightMm];
  for (const { part, contours } of ordered) for (const c of contours) {
    const pts = c.kind === 'circle'
      ? [c.leadFrom, [c.center[0] - c.radius, c.center[1] - c.radius], [c.center[0] + c.radius, c.center[1] + c.radius]]
      : [c.leadFrom, ...c.path];
    if (pts.some(([x, y]) => x < -EPS || y < -EPS || x > W + EPS || y > H + EPS)) fail(`${part}: the kerf-compensated cut or its lead-in leaves the sheet`);
  }
  // Lead-ins must stay in scrap: never inside another part's material, and
  // at least one kerf from its outline (its cut is offset half a kerf out).
  const shapes = profile.parts.map((p) => ({ id: p.id, bounds: p.bounds, outer: contourPolygon(p.outer), holes: p.holes.map(contourPolygon) }));
  for (const { part, contours } of ordered) for (const c of contours) {
    const [a, b] = [c.leadFrom, c.start];
    for (const other of shapes) {
      if (other.id === part) continue;
      const [x0, y0, x1, y1] = other.bounds, m = process.kerf + process.leadIn;
      if (a[0] < x0 - m || a[0] > x1 + m || a[1] < y0 - m || a[1] > y1 + m) continue;
      const inMaterial = inside(a, other.outer) && !other.holes.some((h) => inside(a, h));
      const near = segmentPolygonGap(a, b, other.outer) < process.kerf
        || other.holes.some((h) => inside(a, other.outer) && segmentPolygonGap(a, b, h) < process.kerf);
      if (inMaterial || near) fail(`${part}: a lead-in reaches ${other.id}; leave more gap between parts than the lead-in plus the kerf`);
    }
  }
  const round = (v) => Math.round(v * 1e4) / 1e4;
  const freezePt = ([x, y]) => Object.freeze([round(x), round(y)]);
  return Object.freeze({
    version: TOOLPATH_VERSION, title: profile.title,
    material: profile.material, sheet: profile.sheet, process,
    parts: Object.freeze(ordered.map(({ part, contours }) => Object.freeze({
      id: part,
      contours: Object.freeze(contours.map((c) => Object.freeze(c.kind === 'circle'
        ? { role: c.role, kind: 'circle', direction: c.direction, leadFrom: freezePt(c.leadFrom), start: freezePt(c.start), center: freezePt(c.center), radius: round(c.radius), ...overField(c, freezePt) }
        : { role: c.role, kind: 'polygon', direction: c.direction, leadFrom: freezePt(c.leadFrom), start: freezePt(c.start), path: Object.freeze(c.path.map(freezePt)), ...overField(c, freezePt) }))),
    }))),
    warnings: Object.freeze(warnings),
  });
}

// ── outputs ────────────────────────────────────────────────────────────

function contourLength(c) {
  const lead = dist(c.leadFrom, c.start);
  if (c.kind === 'circle') return lead + 2 * Math.PI * c.radius;
  let l = lead;
  for (let i = 0; i < c.path.length; i++) l += dist(c.path[i], c.path[(i + 1) % c.path.length]);
  return l;
}

const routedCount = (tp) => tp.parts.reduce((n, p) => n + p.contours.filter((c) => c.rapidVia?.length).length, 0);

/** Lengths, pierce count and a time estimate for a planned toolpath. */
export function toolpathSummary(tp) {
  if (tp?.version !== TOOLPATH_VERSION) fail('Expected a ragbaz.toolpath/1 document');
  let cut = 0, rapid = 0, pierces = 0, over = 0, at = [0, 0];
  for (const part of tp.parts) for (const c of part.contours) {
    for (const p of c.rapidVia ?? []) { rapid += dist(at, p); at = p; }
    rapid += dist(at, c.leadFrom);
    if (c.rapidOver?.length) over++;
    cut += contourLength(c);
    pierces++;
    at = c.start;
  }
  rapid += dist(at, [0, 0]);
  const { feedRate, rapidRate, pierceDelay } = tp.process;
  const seconds = (cut / feedRate) * 60 + (rapid / rapidRate) * 60 + pierces * (pierceDelay + 1);
  const r1 = (v) => Math.round(v * 10) / 10;
  return { parts: tp.parts.length, pierces, cutLengthMm: r1(cut), rapidLengthMm: r1(rapid), rapidsOverCut: over, ...(routedCount(tp) ? { rapidsRouted: routedCount(tp) } : {}), estimatedSeconds: Math.round(seconds), warnings: [...tp.warnings] };
}

// ── arc fitting ────────────────────────────────────────────────────────

const ARC_MAX_RADIUS_MM = 5000;
const ARC_MIN_SWEEP = Math.PI / 36; // 5°: shallower runs stay lines

/**
 * The circle a run of points pts[i..j] lies on, if it lies on one within
 * `tolerance`: the centre is the circumcentre of the run's ends and middle,
 * projected onto the perpendicular bisector of its ends, so the start and
 * end radii are equal exactly. Every point must be within `tolerance` of the
 * circle, every chord's sagitta too, and the run must turn one way, by at
 * least 5° and less than a full turn. Returns {center, cw} or null.
 */
function arcThrough(pts, i, j, tolerance) {
  const a = pts[i], b = pts[(i + j) >> 1], c = pts[j];
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const sq = (p) => p[0] * p[0] + p[1] * p[1];
  let center = [
    (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d,
    (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d,
  ];
  const mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
  const chord = dist(a, c);
  if (chord > 1e-9) {
    const n = [-(c[1] - a[1]) / chord, (c[0] - a[0]) / chord];
    const t = (center[0] - mid[0]) * n[0] + (center[1] - mid[1]) * n[1];
    center = [mid[0] + n[0] * t, mid[1] + n[1] * t];
  }
  const r = dist(center, a);
  if (!(r > tolerance) || r > ARC_MAX_RADIUS_MM) return null;
  let sweep = 0, sign = 0;
  for (let k = i; k <= j; k++) {
    if (Math.abs(dist(center, pts[k]) - r) > tolerance) return null;
    if (k === j) break;
    const u = [pts[k][0] - center[0], pts[k][1] - center[1]], v = [pts[k + 1][0] - center[0], pts[k + 1][1] - center[1]];
    const step = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    if (Math.abs(step) < 1e-9 || Math.abs(step) > Math.PI / 4) return null;
    if (sign && Math.sign(step) !== sign) return null;
    sign = Math.sign(step);
    sweep += step;
    const half = dist(pts[k], pts[k + 1]) / 2;
    if (r - Math.sqrt(Math.max(0, r * r - half * half)) > tolerance) return null;
  }
  if (Math.abs(sweep) < ARC_MIN_SWEEP || Math.abs(sweep) >= 2 * Math.PI - 1e-6) return null;
  return { center, cw: sign < 0 };
}

/**
 * Replace runs of at least four points that lie on one circle with arcs.
 * `pts` is an open polyline whose first point is where the tool already is.
 * Returns segments [{to}] for lines and [{to, center, cw}] for arcs; the
 * end points are the input points, so the path never moves by more than
 * `tolerance`.
 */
export function fitArcs(pts, tolerance = 0.02) {
  if (!(tolerance >= 0 && tolerance <= 0.1)) fail('Arc tolerance is between 0 and 0.1 mm');
  const out = [];
  let i = 0;
  while (i < pts.length - 1) {
    let best = null, bestJ = -1;
    if (tolerance > 0) {
      for (let j = i + 3; j < pts.length && j <= i + 720; j++) {
        const arc = arcThrough(pts, i, j, tolerance);
        if (!arc) { if (best) break; else continue; }
        best = arc; bestJ = j;
      }
    }
    if (best) { out.push({ to: pts[bestJ], center: best.center, cw: best.cw }); i = bestJ; }
    else { out.push({ to: pts[i + 1] }); i++; }
  }
  return out;
}

const DIALECTS = {
  // LinuxCNC (and QtPlasmaC-compatible basics): M3 $0 S1 is QtPlasmaC's torch.
  linuxcnc: { preamble: ['G21', 'G90', 'G17', 'G40', 'G49', 'G64 P0.05'], on: 'M3 $0 S1', off: 'M5 $0', end: 'M2', dwell: (s) => `G4 P${s}` },
  grbl: { preamble: ['G21', 'G90', 'G17'], on: 'M3 S1000', off: 'M5', end: 'M2', dwell: (s) => `G4 P${s}` },
};

/** A G-code comment: only plain printable ASCII, no parentheses or semicolons. */
const comment = (s) => `(${String(s).replace(/[^\x20-\x7e]/g, '?').replace(/[();]/g, ' ').slice(0, 100)})`;

/**
 * Deterministic G-code for a planned toolpath. Millimetres, absolute. With
 * `arcTolerance` (mm, default 0.02; 0 turns it off), runs of points on one
 * circle, such as arcs imported from DXF, become G2/G3 arcs.
 */
export function toolpathGcode(tp, { dialect = 'linuxcnc', arcTolerance = 0.02 } = {}) {
  if (tp?.version !== TOOLPATH_VERSION) fail('Expected a ragbaz.toolpath/1 document');
  const d = DIALECTS[dialect];
  if (!d) fail('Dialect is linuxcnc or grbl');
  const f = (v) => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
  const xy = ([x, y]) => `X${f(x)} Y${f(y)}`;
  const p = tp.process;
  const lines = [
    comment(`${TOOLPATH_VERSION} ${tp.title}`),
    comment(`${tp.material.name} ${f(tp.material.thicknessMm)} mm, kerf ${f(p.kerf)} mm, feed ${f(p.feedRate)} mm/min`),
    comment('Planning output: check it on your own machine before cutting.'),
    ...d.preamble,
    `G0 Z${f(p.safeHeight)}`,
  ];
  for (const part of tp.parts) {
    lines.push(comment(`part ${part.id}`));
    for (const c of part.contours) {
      if (c.rapidOver?.length) {
        lines.push(comment(`rapid over cut ${c.rapidOver.join(' ')}: clear height`));
        if ((p.clearHeight ?? p.safeHeight) > p.safeHeight) lines.push(`G0 Z${f(p.clearHeight)}`);
      }
      if (c.rapidVia?.length) lines.push(comment('rapid around cut parts'), ...c.rapidVia.map((v) => `G0 ${xy(v)}`));
      lines.push(`G0 ${xy(c.leadFrom)}`, `G0 Z${f(p.pierceHeight)}`, d.on);
      if (p.pierceDelay > 0) lines.push(d.dwell(f(p.pierceDelay)));
      lines.push(`G1 Z${f(p.cutHeight)} F${f(Math.min(p.feedRate, 1000))}`, `G1 ${xy(c.start)} F${f(p.feedRate)}`);
      if (c.kind === 'circle') {
        const [i, j] = [c.center[0] - c.start[0], c.center[1] - c.start[1]];
        lines.push(`${c.direction === 'cw' ? 'G2' : 'G3'} ${xy(c.start)} I${f(i)} J${f(j)}`);
      } else {
        let from = c.start;
        for (const seg of fitArcs([...c.path, c.start], arcTolerance)) {
          if (seg.center) lines.push(`${seg.cw ? 'G2' : 'G3'} ${xy(seg.to)} I${f(seg.center[0] - from[0])} J${f(seg.center[1] - from[1])}`);
          else lines.push(`G1 ${xy(seg.to)}`);
          from = seg.to;
        }
      }
      lines.push(d.off, `G0 Z${f(p.safeHeight)}`);
    }
  }
  lines.push('G0 X0 Y0', d.end, '');
  return lines.join('\n');
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** An SVG preview: the sheet, cuts (solid), lead-ins, rapids (dashed), pierces and cut order. */
export function toolpathSvg(tp) {
  if (tp?.version !== TOOLPATH_VERSION) fail('Expected a ragbaz.toolpath/1 document');
  const W = tp.sheet.widthMm, H = tp.sheet.heightMm;
  const m = Math.max(W, H) * 0.03;
  const n = (v) => (Math.round(v * 100) / 100).toString();
  const Y = (y) => H - y; // SVG y grows downwards
  const stroke = Math.max(W, H) / 600;
  const parts = [];
  const font = stroke * 9;
  const labels = [];
  let at = [0, 0], order = 0;
  for (const part of tp.parts) for (const c of part.contours) {
    order++;
    if (c.rapidVia?.length) parts.push(`<polyline class="rapid routed" points="${[at, ...c.rapidVia, c.leadFrom].map(([x, y]) => `${n(x)},${n(Y(y))}`).join(' ')}"/>`);
    else parts.push(`<line class="rapid${c.rapidOver?.length ? ' over' : ''}" x1="${n(at[0])}" y1="${n(Y(at[1]))}" x2="${n(c.leadFrom[0])}" y2="${n(Y(c.leadFrom[1]))}"/>`);
    parts.push(`<line class="lead" x1="${n(c.leadFrom[0])}" y1="${n(Y(c.leadFrom[1]))}" x2="${n(c.start[0])}" y2="${n(Y(c.start[1]))}"/>`);
    if (c.kind === 'circle') parts.push(`<circle class="cut ${c.role}" cx="${n(c.center[0])}" cy="${n(Y(c.center[1]))}" r="${n(c.radius)}"/>`);
    else parts.push(`<polygon class="cut ${c.role}" points="${c.path.map(([x, y]) => `${n(x)},${n(Y(y))}`).join(' ')}"/>`);
    parts.push(`<circle class="pierce" cx="${n(c.leadFrom[0])}" cy="${n(Y(c.leadFrom[1]))}" r="${n(stroke * 2.5)}"/>`);
    // The label sits up and right of the pierce; one that would overlap an
    // earlier label (two lead-ins a few mm apart) moves down a line until clear.
    const [lx, w] = [c.leadFrom[0] + stroke * 4, String(order).length * font * 0.6];
    let ly = Y(c.leadFrom[1]) - stroke * 4;
    for (let k = 0; k < 8 && labels.some(([x, y, lw]) => lx < x + lw && x < lx + w && ly - font < y && y - font < ly); k++) ly += font * 1.1;
    labels.push([lx, ly, w]);
    parts.push(`<text x="${n(lx)}" y="${n(ly)}">${order}</text>`);
    at = c.start;
  }
  const label = `${tp.title}: ${tp.parts.length} parts, ${order} pierces, on ${n(W)} × ${n(H)} mm ${tp.material.name}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(label)}" viewBox="${n(-m)} ${n(-m)} ${n(W + 2 * m)} ${n(H + 2 * m)}">`
    + `<style>.sheet{fill:#e9ecee;stroke:#6b7780;stroke-width:${n(stroke)}}.cut{fill:none;stroke-width:${n(stroke * 1.5)}}.outer{stroke:#1f4e79}.hole{stroke:#c0392b}`
    + `.lead{stroke:#2e8b57;stroke-width:${n(stroke * 1.5)}}.rapid{fill:none;stroke:#8a939a;stroke-width:${n(stroke)};stroke-dasharray:${n(stroke * 6)} ${n(stroke * 4)}}.rapid.over{stroke:#d35400}`
    + `.pierce{fill:#f39c12}text{font:${n(font)}px sans-serif;fill:#333}</style>`
    + `<title>${esc(label)}</title><rect class="sheet" x="0" y="0" width="${n(W)}" height="${n(H)}"/>${parts.join('')}</svg>`;
}

export { CamError };
