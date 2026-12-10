import test from 'node:test';
import assert from 'node:assert/strict';
import { profileToDxf, dxfToProfile } from '../src/cam/dxf.js';
import { planPlasmaCut, toolpathSummary, validateCutProfile } from '../src/cam/plasma.js';
import { profile, process } from '../examples/cnc-plasma-workshop/cam/parts.mjs';

const opts = { material: { name: 'S235', thickness: 3 }, sheet: { width: 200, height: 200 } };
const dxf = (entities, units = 4) => [
  '0', 'SECTION', '2', 'HEADER', ...(units === null ? [] : ['9', '$INSUNITS', '70', String(units)]), '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES', ...entities.flat(), '0', 'ENDSEC', '0', 'EOF', '',
].join('\n');
const line = (x1, y1, x2, y2) => ['0', 'LINE', '8', '0', '10', x1, '20', y1, '11', x2, '21', y2].map(String);
const arc = (cx, cy, r, a0, a1) => ['0', 'ARC', '8', '0', '10', cx, '20', cy, '40', r, '50', a0, '51', a1].map(String);
const circle = (cx, cy, r, layer = '0') => ['0', 'CIRCLE', '8', layer, '10', cx, '20', cy, '40', r].map(String);
const square = (x, y, s) => [line(x, y, x + s, y), line(x + s, y, x + s, y + s), line(x + s, y + s, x, y + s), line(x, y + s, x, y)];

test('export then import gives the same plan', () => {
  const text = profileToDxf(profile);
  assert.match(text, /^0\nSECTION\n2\nHEADER\n9\n\$ACADVER\n1\nAC1009/);
  assert.match(text, /\nEOF\n$/);
  const back = dxfToProfile(text, { title: profile.title, material: profile.material, sheet: profile.sheet });
  assert.deepEqual(back.warnings, []);
  const a = toolpathSummary(planPlasmaCut(profile, process)), b = toolpathSummary(planPlasmaCut(back.profile, process));
  assert.equal(b.pierces, a.pierces);
  assert.equal(b.cutLengthMm, a.cutLengthMm);
});

test('lines and arcs chain into loops in any order and direction', () => {
  // A 60 × 40 plate with a rounded corner (r 10) at top right, drawn out of order with one line reversed.
  const ents = [arc(60, 40, 10, 0, 90), line(10, 10, 70, 10), line(60, 50, 10, 50), line(10, 50, 10, 10), line(70, 40, 70, 10), circle(30, 30, 5)];
  const { profile: p, warnings } = dxfToProfile(dxf(ents), opts);
  assert.deepEqual(warnings, []);
  assert.equal(p.parts.length, 1);
  assert.equal(p.parts[0].contours.length, 2);
  const v = validateCutProfile(p);
  assert.equal(v.parts[0].holes[0].kind, 'circle');
  const xs = p.parts[0].contours[0].points.map(([x]) => x);
  assert.equal(Math.max(...xs), 70);
});

test('nesting: holes join the smallest outline around them, islands become parts', () => {
  const ents = [...square(10, 10, 100), ...square(30, 30, 60), ...square(50, 50, 20), circle(20, 20, 4), circle(60, 60, 3)];
  const { profile: p } = dxfToProfile(dxf(ents), opts);
  assert.deepEqual(p.parts.map((x) => x.contours.length), [3, 2]);
  assert.ok(validateCutProfile(p));
});

test('inch drawings are converted, and units are required', () => {
  const { profile: p } = dxfToProfile(dxf(square(1, 1, 2), 1), { ...opts });
  assert.deepEqual(p.parts[0].contours[0].points[0], [25.4, 25.4]);
  assert.throws(() => dxfToProfile(dxf(square(1, 1, 2), null), opts), /no \$INSUNITS/);
  assert.ok(dxfToProfile(dxf(square(1, 1, 2), null), { ...opts, units: 'in' }));
  assert.throws(() => dxfToProfile(dxf(square(1, 1, 2), 6), opts), /not millimetres or inches/);
});

test('refuses what it cannot cut, with a reason', () => {
  assert.throws(() => dxfToProfile(dxf([line(0, 0, 10, 0), line(10, 0, 10, 10)]), opts), /open contour/);
  assert.throws(() => dxfToProfile(dxf([...square(10, 10, 20), line(10, 10, 5, 5)]), opts), /branch|open contour/);
  assert.throws(() => dxfToProfile(dxf([['0', 'INSERT', '8', '0', '2', 'BLK']]), opts), /explode/);
  assert.throws(() => dxfToProfile(dxf([['0', 'SPLINE', '8', '0']]), opts), /SPLINE is not supported/);
  assert.throws(() => dxfToProfile(dxf([line(0, 0, 'NaN', 0)]), opts), /finite/);
  assert.throws(() => dxfToProfile('AutoCAD Binary DXF\r\n\x1a\x00', opts), /binary DXF/);
  assert.throws(() => dxfToProfile(dxf([]), opts), /no closed contours/);
  assert.throws(() => dxfToProfile(dxf(square(150, 150, 100)), opts), /does not fit on the sheet/);
  assert.throws(() => dxfToProfile('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n', { ...opts, units: 'mm' }), /no ENTITIES/);
});

test('non-geometry is ignored with a warning; the sheet frame is skipped', () => {
  const ents = [...square(10, 10, 50), ['0', 'TEXT', '8', '0', '1', 'Part A'], ['0', 'DIMENSION', '8', '0'], circle(100, 100, 300, 'SHEET')];
  const { profile: p, warnings } = dxfToProfile(dxf(ents), opts);
  assert.equal(p.parts.length, 1);
  assert.deepEqual(warnings.sort(), ['ignored 1 DIMENSION entity (not geometry to cut)', 'ignored 1 TEXT entity (not geometry to cut)']);
});

test('polyline bulges become arcs within the chord tolerance', () => {
  // A slot: two straight sides joined by semicircles (bulge 1) of radius 10.
  const lw = ['0', 'LWPOLYLINE', '8', '0', '90', '4', '70', '1',
    '10', '20', '20', '20', '10', '60', '20', '20', '42', '1', '10', '60', '20', '40', '10', '20', '20', '40', '42', '1'];
  const { profile: p } = dxfToProfile(dxf([lw]), opts);
  const pts = p.parts[0].contours[0].points;
  for (const [x, y] of pts) {
    const d = x > 60 ? Math.hypot(x - 60, y - 30) : x < 20 ? Math.hypot(x - 20, y - 30) : null;
    if (d !== null) assert.ok(Math.abs(d - 10) < 1e-3, `on the arc: ${x},${y}`);
  }
  const xs = pts.map(([x]) => x);
  assert.ok(Math.abs(Math.max(...xs) - 70) < 0.03 && Math.abs(Math.min(...xs) - 10) < 0.03);
});

test('arc fitting turns imported arcs back into G2/G3 without moving the path', async () => {
  const { fitArcs, toolpathGcode } = await import('../src/cam/plasma.js');
  const { checkGcode } = await import('../src/cam/gcode.js');
  // Points on a quarter circle, 1° apart, become one counter-clockwise arc.
  const quarter = Array.from({ length: 91 }, (_, k) => [50 + 20 * Math.cos((k * Math.PI) / 180), 50 + 20 * Math.sin((k * Math.PI) / 180)]);
  const segs = fitArcs(quarter);
  assert.equal(segs.length, 1);
  assert.equal(segs[0].cw, false);
  assert.ok(Math.hypot(segs[0].center[0] - 50, segs[0].center[1] - 50) < 1e-6);
  assert.equal(fitArcs([...quarter].reverse())[0].cw, true);
  // Corners, straight runs and zig-zags stay lines.
  assert.equal(fitArcs([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]).every((s) => !s.center), true);
  assert.equal(fitArcs([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]).every((s) => !s.center), true);
  assert.equal(fitArcs([[0, 0], [1, 0.5], [2, 0], [3, 0.5], [4, 0], [5, 0.5]]).every((s) => !s.center), true);
  assert.equal(fitArcs(quarter, 0).length, 90, 'tolerance 0 turns fitting off');
  // Coarse chords (10°, 0.08 mm off the arc) would move the path: they stay lines.
  const coarse = quarter.filter((_, k) => k % 10 === 0);
  assert.ok(fitArcs(coarse).every((s) => !s.center));
  assert.throws(() => fitArcs(quarter, 1), /between 0 and 0.1/);

  // A rounded plate from DXF: the program is shorter, the cut is the same, and every arc closes.
  const b = 0.41421356;
  const lw = ['0', 'LWPOLYLINE', '8', '0', '90', '8', '70', '1',
    ...[[20, 10, 0], [160, 10, b], [170, 20, 0], [170, 80, b], [160, 90, 0], [20, 90, b], [10, 80, 0], [10, 20, b]]
      .flatMap(([x, y, bulge]) => ['10', String(x), '20', String(y), '42', String(bulge)])];
  const { profile: plate } = dxfToProfile(dxf([lw, circle(40, 50, 6)]), { ...opts, material: { name: 'S235', thickness: 6 } });
  const tp = planPlasmaCut(plate, process);
  const chords = toolpathGcode(tp, { arcTolerance: 0 }), arcs = toolpathGcode(tp);
  assert.ok(arcs.split('\n').length < chords.split('\n').length / 2);
  assert.equal((arcs.match(/^G[23] /gm) || []).length, 5, 'four corners and the hole');
  const machine = { width: 1250, height: 1250, zMin: 0, zMax: 60, maxFeed: 8000, rapid: 12000, accel: 1500 };
  const [ca, cc] = [checkGcode(arcs, machine), checkGcode(chords, machine)];
  assert.ok(ca.ok && cc.ok, ca.errors.join());
  assert.ok(Math.abs(ca.cutLengthMm - cc.cutLengthMm) < 0.2);
  let pos = null;
  for (const lineText of arcs.split('\n')) {
    const w = Object.fromEntries([...lineText.matchAll(/([XYIJ])(-?[\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
    if (/^G[23] /.test(lineText)) {
      const c = [pos[0] + w.I, pos[1] + w.J];
      assert.ok(Math.abs(Math.hypot(pos[0] - c[0], pos[1] - c[1]) - Math.hypot(w.X - c[0], w.Y - c[1])) < 0.002, lineText);
    }
    if ('X' in w) pos = [w.X, w.Y];
  }
});
