import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCutProfile, validateProcess, planPlasmaCut, toolpathGcode, toolpathSvg, toolpathSummary,
} from '../src/cam/plasma.js';

const process = { kerf: 1.5, feedRate: 2200, pierceDelay: 0.5, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 20, leadIn: 4, rapidRate: 10000 };
const plate = (extra = {}) => ({
  version: 'ragbaz.cut-profile/1', title: 'Bracket', units: 'mm',
  material: { name: 'S235', thickness: 6 }, sheet: { width: 300, height: 200 },
  parts: [{ id: 'bracket', at: [20, 20], contours: [{ points: [[0, 0], [120, 0], [120, 80], [0, 80]] }, { circle: [30, 40, 6] }, { points: [[80, 30], [80, 50], [100, 50], [100, 30]] }] }],
  ...extra,
});
const signedArea = (pts) => pts.reduce((a, [x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return a + x1 * y2 - x2 * y1; }, 0) / 2;

test('validates and classifies outer contour and holes', () => {
  const p = validateCutProfile(plate());
  assert.equal(p.parts[0].holes.length, 2);
  assert.deepEqual(p.parts[0].bounds, [20, 20, 140, 100]);
  assert.ok(Object.isFrozen(p));
});

test('inches are normalised to millimetres', () => {
  const p = validateCutProfile({ ...plate(), units: 'in', material: { name: 'A36', thickness: 0.25 }, sheet: { width: 48, height: 24 },
    parts: [{ id: 'tab', contours: [{ points: [[1, 1], [3, 1], [3, 2], [1, 2]] }] }] });
  assert.equal(p.sheet.widthMm, 1219.2);
  assert.equal(p.material.thicknessMm, 6.35);
  assert.deepEqual(p.parts[0].bounds, [25.4, 25.4, 76.2, 50.8]);
});

test('refuses malformed and unsafe input', () => {
  const bad = [
    { ...plate(), version: 'x' },
    { ...plate(), extra: 1 },
    { ...plate(), title: 'a‮b' },
    { ...plate(), units: 'cm' },
    { ...plate(), material: { name: 'S', thickness: 80 } },
    { ...plate(), parts: [{ id: '1x', contours: [{ circle: [50, 50, 5] }] }] },
    { ...plate(), parts: [{ id: 'bow', contours: [{ points: [[10, 10], [50, 50], [50, 10], [10, 50]] }] }] },
    { ...plate(), parts: [{ id: 'off', at: [250, 0], contours: [{ points: [[0, 0], [100, 0], [100, 10]] }] }] },
    { ...plate(), parts: [{ id: 'two', contours: [{ circle: [20, 20, 5] }, { circle: [60, 20, 5] }] }] },
    { ...plate(), parts: [{ id: 'cross', contours: [{ circle: [50, 50, 20] }, { circle: [65, 50, 10] }] }] },
    { ...plate(), parts: [{ id: 'a', contours: [{ circle: [50, 50, 20] }] }, { id: 'b', contours: [{ circle: [60, 50, 20] }] }] },
    { ...plate(), parts: [{ id: 'nan', contours: [{ points: [[0, 0], [NaN, 0], [1, 1]] }] }] },
  ];
  for (const b of bad) assert.throws(() => validateCutProfile(b), TypeError, JSON.stringify(b.parts?.[0]?.id ?? b.version));
  assert.throws(() => validateProcess({ ...process, kerf: 0 }), /kerf/);
  assert.throws(() => validateProcess({ ...process, cutHeight: 5 }), /Cut height/);
  assert.throws(() => validateProcess({ ...process, gcode: 'M30' }), /Unsupported/);
});

test('kerf compensation: outer grows, holes shrink, directions follow the rule', () => {
  const tp = planPlasmaCut(plate(), process);
  const [hole1, hole2, outer] = tp.parts[0].contours;
  assert.equal(outer.role, 'outer');
  assert.equal(outer.direction, 'cw');
  assert.ok(signedArea(outer.path) < 0, 'outer path is clockwise');
  assert.equal(Math.abs(signedArea(outer.path)), 121.5 * 81.5);
  const square = [hole1, hole2].find((c) => c.kind === 'polygon');
  const circle = [hole1, hole2].find((c) => c.kind === 'circle');
  assert.ok(signedArea(square.path) > 0, 'holes are counter-clockwise');
  assert.equal(signedArea(square.path), 18.5 * 18.5);
  assert.equal(circle.radius, 5.25);
});

test('lead-ins start on the scrap side', () => {
  const tp = planPlasmaCut(plate(), process);
  const [, , outer] = tp.parts[0].contours;
  const [x, y] = outer.leadFrom;
  assert.ok(x < 19.25 || x > 140.75 || y < 19.25 || y > 100.75, 'outer lead-in is outside the part');
  const circle = tp.parts[0].contours.find((c) => c.kind === 'circle');
  assert.ok(Math.hypot(circle.leadFrom[0] - 50, circle.leadFrom[1] - 60) < circle.radius, 'hole lead-in is inside the hole');
});

test('refuses a hole too small for the kerf and cuts that leave the sheet', () => {
  const tiny = plate({ parts: [{ id: 'p', at: [20, 20], contours: [{ points: [[0, 0], [50, 0], [50, 50], [0, 50]] }, { circle: [25, 25, 0.8] }] }] });
  assert.throws(() => planPlasmaCut(tiny, process), /too small/);
  const edge = plate({ parts: [{ id: 'edge', contours: [{ points: [[0, 0], [50, 0], [50, 50], [0, 50]] }] }] });
  assert.throws(() => planPlasmaCut(edge, process), /leaves the sheet/);
});

test('warns about holes smaller than the material is thick', () => {
  const p = plate({ parts: [{ id: 'p', at: [20, 20], contours: [{ points: [[0, 0], [50, 0], [50, 50], [0, 50]] }, { circle: [25, 25, 3] }] }] });
  const tp = planPlasmaCut(p, process);
  assert.equal(tp.warnings.length, 1);
  assert.match(tp.warnings[0], /drill it/);
});

test('G-code is deterministic, bounded to its vocabulary and sanitises comments', () => {
  const tp = planPlasmaCut(plate({ title: 'Bracket (M30) ; G0 Z-50' }), process);
  const g = toolpathGcode(tp);
  assert.equal(g, toolpathGcode(planPlasmaCut(plate({ title: 'Bracket (M30) ; G0 Z-50' }), process)));
  for (const line of g.trim().split('\n')) {
    assert.match(line, /^(\([ -'*-:<-~]*\)|G(0|1|2|3|4|17|21|40|49|64|90)( [XYZIJFP]-?[\d.]+)*|M3 \$0 S1|M5 \$0|M2)$/, line);
  }
  assert.equal((g.match(/^M3 /gm) || []).length, 3);
  assert.equal((g.match(/^M3 /gm) || []).length, (g.match(/^M5 /gm) || []).length);
  assert.ok(!/^[^(].*Z-/m.test(g), 'no motion line goes below the work');
  const grbl = toolpathGcode(tp, { dialect: 'grbl' });
  assert.match(grbl, /^M3 S1000$/m);
  assert.throws(() => toolpathGcode(tp, { dialect: 'fanuc' }), /Dialect/);
});

test('SVG preview escapes text and summary adds up', () => {
  const tp = planPlasmaCut(plate({ title: '<script>alert(1)</script>' }), process);
  const svg = toolpathSvg(tp);
  assert.ok(!svg.includes('<script>'));
  assert.match(svg, /&lt;script&gt;/);
  const s = toolpathSummary(tp);
  assert.equal(s.pierces, 3);
  const perimeter = 2 * (121.5 + 81.5) + 4 * 18.5 + 2 * Math.PI * 5.25;
  assert.ok(s.cutLengthMm > perimeter && s.cutLengthMm < perimeter + 3 * 4.1);
  assert.ok(s.estimatedSeconds > 0);
});

test('parts are ordered nearest-first from the origin', () => {
  const p = plate({ sheet: { width: 400, height: 200 }, parts: [
    { id: 'far', at: [300, 100], contours: [{ circle: [20, 20, 15] }] },
    { id: 'near', at: [10, 10], contours: [{ circle: [20, 20, 15] }] },
    { id: 'mid', at: [150, 50], contours: [{ circle: [20, 20, 15] }] },
  ] });
  assert.deepEqual(planPlasmaCut(p, process).parts.map((x) => x.id), ['near', 'mid', 'far']);
});

test('a part nested in another part\'s hole is allowed and cut first', () => {
  const p = plate({ sheet: { width: 300, height: 300 }, parts: [
    { id: 'frame', at: [10, 10], contours: [{ points: [[0, 0], [200, 0], [200, 200], [0, 200]] }, { points: [[40, 40], [160, 40], [160, 160], [40, 160]] }] },
    { id: 'island', at: [70, 70], contours: [{ points: [[0, 0], [60, 0], [60, 60], [0, 60]] }] },
  ] });
  const v = validateCutProfile(p);
  assert.equal(v.parts.find((x) => x.id === 'island').within, 'frame');
  assert.deepEqual(planPlasmaCut(p, process).parts.map((x) => x.id), ['island', 'frame']);
  // Overlapping material is still refused.
  const bad = plate({ sheet: { width: 300, height: 300 }, parts: [p.parts[0], { id: 'over', at: [20, 20], contours: [{ points: [[0, 0], [60, 0], [60, 60], [0, 60]] }] }] });
  assert.throws(() => validateCutProfile(bad), /overlap/);
});

test('an island closer to its hole than the kerf is refused', () => {
  const p = plate({ sheet: { width: 300, height: 300 }, parts: [
    { id: 'frame', at: [10, 10], contours: [{ points: [[0, 0], [200, 0], [200, 200], [0, 200]] }, { circle: [100, 100, 50] }] },
    { id: 'disc', contours: [{ circle: [110, 110, 49] }] },
  ] });
  assert.equal(validateCutProfile(p).parts.find((x) => x.id === 'disc').within, 'frame');
  assert.throws(() => planPlasmaCut(p, process), /under the 1.5 mm kerf/);
  // 3 mm of clearance is above the kerf, but the 4 mm lead-in would pierce the frame.
  const tight = { ...p, parts: [p.parts[0], { id: 'disc', contours: [{ circle: [110, 110, 47] }] }] };
  assert.throws(() => planPlasmaCut(tight, process), /lead-in reaches frame/);
  const ok = { ...p, parts: [p.parts[0], { id: 'disc', contours: [{ circle: [110, 110, 40] }] }] };
  assert.deepEqual(planPlasmaCut(ok, process).parts.map((x) => x.id), ['disc', 'frame']);
});

test('lead-ins may not reach a neighbouring part', () => {
  const close = (gapMm) => plate({ sheet: { width: 300, height: 200 }, parts: [
    { id: 'a', at: [10, 10], contours: [{ points: [[0, 0], [100, 0], [100, 50], [0, 50]] }] },
    { id: 'b', at: [10, 60 + gapMm], contours: [{ points: [[0, 0], [100, 0], [100, 50], [0, 50]] }] },
  ] });
  assert.throws(() => planPlasmaCut(close(3), process), /lead-in reaches/);
  assert.ok(planPlasmaCut(close(8), process));
});

// Tip-ups: a cut part can tilt up and catch the torch on a rapid over it.
const box = (id, at, w = 100, h = 20) => ({ id, at, contours: [{ points: [[0, 0], [w, 0], [w, h], [0, h]] }] });
const sheetOf = (parts) => ({ version: 'ragbaz.cut-profile/1', title: 'Tip-up', units: 'mm', material: { name: 'S235', thickness: 3 }, sheet: { width: 400, height: 400 }, parts });

test('an outer cut ends facing the next part, so the rapid leaves it', () => {
  const tp = planPlasmaCut(sheetOf([box('low', [10, 10]), box('high', [10, 60])]), process);
  assert.deepEqual(tp.parts.map((p) => p.id), ['low', 'high']);
  const [low, high] = tp.parts.map((p) => p.contours.at(-1));
  assert.equal(low.start[1], 30.75, 'low starts on its top edge, facing high');
  assert.equal(high.start[1], 59.25, 'the last part starts facing home');
  assert.ok(tp.parts.every((p) => p.contours.every((c) => !('rapidOver' in c))));
  assert.equal(toolpathSummary(tp).rapidsOverCut, 0);
  assert.ok(!tp.warnings.some((w) => /rapid/.test(w)));
});

test('a rapid over a cut part is marked, warned about and lifted to the clear height', async () => {
  // The workshop sheet: the order avoids all but one rapid over a cut part,
  // from the last gusset back past the middle one.
  const ws = await import('../examples/cnc-plasma-workshop/cam/parts.mjs');
  const tp = planPlasmaCut(ws.profile, { ...ws.process, clearHeight: 45 });
  const marked = tp.parts.flatMap((p) => p.contours).filter((c) => c.rapidOver);
  assert.deepEqual(marked.map((c) => [...c.rapidOver]), [['gusset-2']]);
  assert.equal(toolpathSummary(tp).rapidsOverCut, 1);
  assert.match(tp.warnings.at(-1), /^1 rapid passes over cut parts \(gusset-2\).*45 mm.*for it$/);
  const g = toolpathGcode(tp).split('\n');
  const at = g.findIndex((l) => /rapid over cut gusset-2/.test(l));
  assert.ok(at > 0);
  assert.equal(g[at + 1], 'G0 Z45');
  assert.match(g[at + 2], /^G0 X/);
  assert.equal((toolpathSvg(tp).match(/class="rapid over"/g) || []).length, 1);
  // Without clearHeight the rapid stays at the safe height but is still marked.
  const { clearHeight, ...noClear } = ws.process;
  const plain = toolpathGcode(planPlasmaCut(ws.profile, noClear)).split('\n');
  const k = plain.findIndex((l) => /rapid over cut/.test(l));
  assert.match(plain[k + 1], /^G0 X/);
});

test('clearHeight is optional and must be at least the safe height', () => {
  assert.equal(validateProcess(process).clearHeight, undefined);
  assert.equal(validateProcess({ ...process, clearHeight: 40 }).clearHeight, 40);
  assert.throws(() => validateProcess({ ...process, clearHeight: 10 }), /clearHeight/);
  assert.throws(() => validateProcess({ ...process, clearHeight: 101 }), /clearHeight/);
  assert.throws(() => validateProcess({ ...process, clearance: 40 }), /process/);
});

test('the order prefers a part the rapid reaches without passing over cut parts', async () => {
  // Plain nearest-first on the workshop sheet passes over cut parts 5 times
  // (2 with facing starts alone); the crossing penalty leaves 1, with less travel.
  const ws = await import('../examples/cnc-plasma-workshop/cam/parts.mjs');
  const s = toolpathSummary(planPlasmaCut(ws.profile, ws.process));
  assert.equal(s.rapidsOverCut, 1);
  assert.ok(s.rapidLengthMm < 3500, `rapids ${s.rapidLengthMm} mm`);
  assert.deepEqual(planPlasmaCut(ws.profile, ws.process).parts.map((p) => p.id),
    ['gantry-left', 'slat-1', 'slat-3', 'slat-5', 'slat-6', 'slat-4', 'slat-2', 'gusset-2', 'gusset-3', 'gusset-1', 'z-plate', 'gantry-right']);
});

test('with routeRapids a rapid goes around cut parts instead of over them', async () => {
  const ws = await import('../examples/cnc-plasma-workshop/cam/parts.mjs');
  const { checkGcode } = await import('../src/cam/gcode.js');
  const lifted = planPlasmaCut(ws.profile, ws.process);
  const tp = planPlasmaCut(ws.profile, { ...ws.process, routeRapids: true });
  const routed = tp.parts.flatMap((p) => p.contours).filter((c) => c.rapidVia);
  // The order changes (2-opt takes the gussets right to left), and the one
  // rapid left that would pass within a kerf of the slat just cut steps out
  // along its lead-in first.
  assert.equal(routed.length, 1);
  assert.ok(tp.parts.every((p) => p.contours.every((c) => !c.rapidOver)));
  assert.deepEqual(tp.parts.map((p) => p.id),
    ['gantry-left', 'slat-1', 'slat-3', 'slat-5', 'slat-6', 'slat-4', 'slat-2', 'gusset-3', 'gusset-2', 'gusset-1', 'z-plate', 'gantry-right']);
  assert.deepEqual([...tp.parts.map((p) => p.id)].sort(), [...lifted.parts.map((p) => p.id)].sort());
  const [s0, s1] = [toolpathSummary(lifted), toolpathSummary(tp)];
  assert.equal(s1.rapidsOverCut, 0);
  assert.equal(s1.rapidsRouted, 1);
  assert.equal(s1.cutLengthMm, s0.cutLengthMm);
  assert.ok(s1.rapidLengthMm < s0.rapidLengthMm, `${s0.rapidLengthMm} → ${s1.rapidLengthMm}`);
  assert.match(tp.warnings.at(-1), /^1 rapid goes around cut parts/);
  // Every leg of the routed rapid stays off every part cut before it.
  const g = toolpathGcode(tp);
  const lines = g.split('\n');
  const k = lines.findIndex((l) => /rapid around cut parts/.test(l));
  assert.deepEqual(lines.slice(k + 1, k + 1 + routed[0].rapidVia.length), routed[0].rapidVia.map(([x, y]) => `G0 X${x} Y${y}`));
  assert.ok(!/rapid over cut/.test(g));
  assert.equal(checkGcode(g, ws.machine).ok, true);
  assert.equal((toolpathSvg(tp).match(/class="rapid routed"/g) || []).length, 1);
  assert.deepEqual(planPlasmaCut(ws.profile, { ...ws.process, routeRapids: true }), tp, 'deterministic');
});

test('a rapid with no way round on the sheet is lifted as before', () => {
  // A strip as wide as the sheet, with one part below it and one above, and
  // no room round the strip's ends. Cutting the part below first would avoid
  // the crossing; none of the orders the planner tries does here, so the
  // rapid across the strip is lifted.
  const p = {
    version: 'ragbaz.cut-profile/1', title: 'Strip', units: 'mm', material: { name: 'S235', thickness: 3 }, sheet: { width: 300, height: 200 },
    parts: [
      { id: 'a-strip', at: [1, 20], contours: [{ points: [[0, 0], [298, 0], [298, 20], [0, 20]] }] },
      { id: 'b-small', at: [250, 2], contours: [{ points: [[0, 0], [40, 0], [40, 12], [0, 12]] }] },
      { id: 'c-plate', at: [230, 120], contours: [{ points: [[0, 0], [60, 0], [60, 40], [0, 40]] }] },
    ],
  };
  const pr = { ...process, routeRapids: true, leadIn: 1 };
  const tp = planPlasmaCut(p, pr);
  const all = tp.parts.flatMap((x) => x.contours);
  assert.ok(all.some((c) => c.rapidOver?.includes('a-strip')), JSON.stringify(all.map((c) => [c.rapidOver, c.rapidVia])));
  assert.match(tp.warnings.at(-1), /passes over cut parts \(a-strip\)/);
  assert.ok(all.every((c) => !(c.rapidVia && c.rapidOver)), 'a rapid is either routed or lifted');
});

test('routeRapids must be a boolean, and false is the same as leaving it out', () => {
  assert.equal(validateProcess({ ...process, routeRapids: true }).routeRapids, true);
  assert.deepEqual(validateProcess({ ...process, routeRapids: false }), validateProcess(process));
  assert.throws(() => validateProcess({ ...process, routeRapids: 'yes' }), /routeRapids/);
});

// Every rapid leg, as planned, and the clearance to each part cut before it:
// to a round part its true circle, else its outline. The first leg leaves the
// part just cut from its kerf path, so its first kerf of length is skipped.
function rapidClearances(tp, profile) {
  const parts = new Map(validateCutProfile(profile).parts.map((p) => [p.id, p.outer]));
  const near = (p, a, b) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  const crosses = (a, b, p, q) => {
    const d = (u, v, w) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
    return d(p, q, a) * d(p, q, b) < 0 && d(a, b, p) * d(a, b, q) < 0;
  };
  const within = (pt, poly) => poly.reduce((c, [xi, yi], i) => {
    const [xj, yj] = poly[(i + poly.length - 1) % poly.length];
    return ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) ? !c : c;
  }, false);
  const gap = (a, b, o) => {
    if (o.kind === 'circle') return Math.hypot(a[0] - o.center[0], a[1] - o.center[1]) < o.radius || Math.hypot(b[0] - o.center[0], b[1] - o.center[1]) < o.radius ? 0 : Math.max(0, near(o.center, a, b) - o.radius);
    const P = o.points;
    if (within(a, P) || within(b, P)) return 0;
    return Math.min(...P.map((p, i) => {
      const q = P[(i + 1) % P.length];
      return crosses(a, b, p, q) ? 0 : Math.min(near(a, p, q), near(b, p, q), near(p, a, b), near(q, a, b));
    }));
  };
  const out = [];
  const cut = [];
  let at = [0, 0], leaving = null;
  for (const part of tp.parts) {
    for (const c of part.contours) {
      const pts = [at, ...(c.rapidVia ?? []), c.leadFrom];
      for (let i = 0; i + 1 < pts.length && !c.rapidOver; i++) for (const id of cut) {
        let [a, b] = [pts[i], pts[i + 1]];
        if (i === 0 && id === leaving) {
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = tp.process.kerf;
          if (l <= k) continue;
          a = [a[0] + ((b[0] - a[0]) * k) / l, a[1] + ((b[1] - a[1]) * k) / l];
        }
        out.push({ to: part.id, past: id, gap: gap(a, b, parts.get(id)) });
      }
      at = c.start;
      leaving = null;
    }
    cut.push(part.id);
    leaving = part.id;
  }
  return out;
}

test('with routeRapids every rapid keeps a kerf from the parts already cut', async () => {
  // Before, a routed leg only had to not cross a cut outline, so it could run
  // along one, or leave a round part at a tangent, at almost no distance.
  const ws = await import('../examples/cnc-plasma-workshop/cam/parts.mjs');
  const { nestParts } = await import('../src/cam/nest.js');
  const rings = nestParts({
    version: 'ragbaz.cut-profile/1', title: 'Rings', units: 'mm', material: { name: 'S235', thickness: 3 }, sheet: { width: 1200, height: 800 },
    parts: [
      { id: 'ring', quantity: 4, contours: [{ circle: [120, 120, 120] }, { circle: [120, 120, 85] }] },
      { id: 'washer', quantity: 12, contours: [{ circle: [30, 30, 30] }, { circle: [30, 30, 8] }] },
      { id: 'bar', quantity: 8, contours: [{ points: [[0, 0], [200, 0], [200, 30], [0, 30]] }] },
    ],
  }, { gap: 12 }).sheets[0];
  for (const [profile, pr] of [[ws.profile, ws.process], [rings, process]]) {
    const tp = planPlasmaCut(profile, { ...pr, routeRapids: true });
    const legs = rapidClearances(tp, profile);
    const tight = legs.filter((l) => l.gap < pr.kerf - 1e-6);
    assert.deepEqual(tight, [], profile.title);
    assert.ok(tp.parts.every((p) => p.contours.every((c) => !c.rapidOver)), profile.title);
  }
});

test('with routeRapids a reordered plan still cuts each island before its host', async () => {
  const { nestParts } = await import('../src/cam/nest.js');
  const rect = (w, h) => ({ points: [[0, 0], [w, 0], [w, h], [0, h]] });
  const { sheets, inHoles } = nestParts({
    version: 'ragbaz.cut-profile/1', title: 'Nested sheet', units: 'mm', material: { name: 'S235', thickness: 4 }, sheet: { width: 1200, height: 450 },
    parts: [
      { id: 'frame', quantity: 2, contours: [rect(400, 300), { points: [[50, 50], [350, 50], [350, 250], [50, 250]] }] },
      { id: 'ring', contours: [{ circle: [150, 150, 150] }, { circle: [150, 150, 115] }] },
      { id: 'tab', quantity: 6, contours: [rect(120, 80), { circle: [60, 40, 6] }] },
      { id: 'cleat', quantity: 6, contours: [rect(60, 40), { circle: [30, 20, 6] }] },
    ],
  }, { gap: 12 });
  assert.ok(inHoles.length > 0);
  const pr = { ...process, kerf: 1.4, routeRapids: true };
  const tp = planPlasmaCut(sheets[0], pr);
  const at = new Map(tp.parts.map((p, i) => [p.id, i]));
  const profile = validateCutProfile(sheets[0]);
  for (const p of profile.parts) if (p.within) assert.ok(at.get(p.id) < at.get(p.within), `${p.id} before ${p.within}`);
  assert.deepEqual(rapidClearances(tp, sheets[0]).filter((l) => l.gap < pr.kerf - 1e-6), []);
});

test('SVG pierce-order labels of lead-ins close together do not overlap', () => {
  // Two holes stacked 13 mm apart on a 1 m sheet, where a label is 15 mm high.
  const p = {
    version: 'ragbaz.cut-profile/1', title: 'Close holes', units: 'mm', material: { name: 'S235', thickness: 3 }, sheet: { width: 1000, height: 500 },
    parts: [{ id: 'plate', at: [50, 50], contours: [{ points: [[0, 0], [100, 0], [100, 80], [0, 80]] }, { circle: [50, 30, 6] }, { circle: [50, 43, 6] }] }],
  };
  const svg = toolpathSvg(planPlasmaCut(p, process));
  const font = (1000 / 600) * 9;
  const labels = [...svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)">(\d+)<\/text>/g)].map((m) => [+m[1], +m[2], m[3].length * font * 0.6]);
  assert.equal(labels.length, 3);
  for (let i = 0; i < labels.length; i++) for (let j = 0; j < i; j++) {
    const [[x1, y1, w1], [x2, y2, w2]] = [labels[i], labels[j]];
    assert.ok(!(x1 < x2 + w2 && x2 < x1 + w1 && y1 - font < y2 && y2 - font < y1), `labels ${j + 1} and ${i + 1} overlap`);
  }
});
