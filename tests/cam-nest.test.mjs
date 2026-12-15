import test from 'node:test';
import assert from 'node:assert/strict';
import { nestParts } from '../src/cam/nest.js';
import { planPlasmaCut, toolpathSummary, validateCutProfile } from '../src/cam/plasma.js';
import { profile, process } from '../examples/cnc-plasma-workshop/cam/parts.mjs';

const request = { ...profile, parts: profile.parts.map(({ at, ...p }) => p) };
const square = (id, s, quantity) => ({ id, quantity, contours: [{ points: [[0, 0], [s, 0], [s, s], [0, s]] }, { circle: [s / 2, s / 2, s / 6] }] });

test('nests the workshop parts onto one sheet and they plan the same cut', () => {
  const r = nestParts(request, { gap: 12 });
  assert.equal(r.sheets.length, 1);
  assert.deepEqual(r.unplaced, []);
  const v = validateCutProfile(r.sheets[0]);
  assert.equal(v.parts.length, 12);
  const a = toolpathSummary(planPlasmaCut(profile, process)), b = toolpathSummary(planPlasmaCut(r.sheets[0], process));
  assert.equal(b.pierces, a.pierces);
  assert.equal(b.cutLengthMm, a.cutLengthMm);
  assert.deepEqual(nestParts(request, { gap: 12 }), r, 'deterministic');
});

test('quantities become numbered copies over as many sheets as needed', () => {
  const r = nestParts({ ...request, parts: [square('tab', 90, 40)] }, { gap: 12 });
  assert.deepEqual(r.sheets.map((s) => s.parts.length), [36, 4]);
  assert.equal(r.sheets[0].title, `${request.title}, sheet 1 of 2`);
  const ids = r.sheets.flatMap((s) => s.parts.map((p) => p.id));
  assert.equal(new Set(ids).size, 40);
  assert.ok(ids.includes('tab-1') && ids.includes('tab-40'));
  for (const s of r.sheets) assert.ok(planPlasmaCut(s, process));
});

test('parts turn 90° to lie flat or to fit, and stay valid when turned', () => {
  const tall = { id: 'tall', contours: [{ points: [[0, 0], [60, 0], [60, 400], [0, 400]] }, { circle: [30, 350, 8] }] };
  const r = nestParts({ ...request, sheet: { width: 1000, height: 300 }, parts: [tall] }, { gap: 10 });
  assert.deepEqual(r.turned, ['tall']);
  const v = validateCutProfile(r.sheets[0]);
  const [x0, y0, x1, y1] = v.parts[0].bounds;
  assert.deepEqual([x1 - x0, y1 - y0], [400, 60]);
  // The hole turned with the part: (30, 350) → (400 − 350, 30), then offset by the gap.
  assert.deepEqual(v.parts[0].holes[0].center, [10 + 50, 10 + 30]);
  const fixed = nestParts({ ...request, sheet: { width: 1000, height: 300 }, parts: [tall] }, { gap: 10, rotate: false });
  assert.deepEqual(fixed.unplaced, ['tall']);
  assert.equal(fixed.sheets.length, 0);
});

test('inch requests are nested in millimetres; bad requests are refused', () => {
  const r = nestParts({ ...request, units: 'in', material: { name: 'A36', thickness: 0.25 }, sheet: { width: 48, height: 24 }, parts: [square('tab', 4, 3)] }, { gap: 10 });
  assert.equal(r.sheets[0].units, 'mm');
  assert.equal(r.sheets[0].sheet.width, 1219.2);
  assert.equal(r.sheets[0].parts.length, 3);
  assert.throws(() => nestParts({ ...request, parts: [square('tab', 50, 0)] }), /quantity/);
  assert.throws(() => nestParts({ ...request, parts: [square('tab', 50, 501)] }), /quantity/);
  assert.throws(() => nestParts({ ...request, parts: [] }), /needs parts/);
  assert.throws(() => nestParts(request, { gap: -1 }), /Gap/);
  assert.throws(() => nestParts({ ...request, parts: [{ id: 'bow', contours: [{ points: [[0, 0], [50, 50], [50, 0], [0, 50]] }] }] }), /crosses itself|no area/);
});

test('a sheet holds at most 64 parts, however small, and the rest go on the next', () => {
  const r = nestParts({ ...request, parts: [square('chip', 30, 150)] }, { gap: 10 });
  assert.deepEqual(r.sheets.map((s) => s.parts.length), [64, 64, 22]);
  for (const s of r.sheets) assert.ok(validateCutProfile(s));
  assert.deepEqual(r.unplaced, []);
});

// A frame: a 400 × 300 plate with a 300 × 200 window, and a round ring.
const frame = { id: 'frame', contours: [{ points: [[0, 0], [400, 0], [400, 300], [0, 300]] }, { points: [[50, 50], [350, 50], [350, 250], [50, 250]] }] };
const ring = { id: 'ring', contours: [{ circle: [150, 150, 150] }, { circle: [150, 150, 120] }] };
const tab = (id, w, h) => ({ id, contours: [{ points: [[0, 0], [w, 0], [w, h], [0, h]] }, { circle: [w / 2, h / 2, 5] }] });
const sheet = { width: 1200, height: 800 };

test('small parts go into larger parts\' holes and are cut before them', () => {
  const parts = [frame, ring, tab('a', 120, 80), tab('b', 120, 80), tab('c', 60, 40), tab('d', 140, 60)];
  const r = nestParts({ ...request, sheet, parts }, { gap: 12 });
  assert.equal(r.sheets.length, 1);
  assert.deepEqual(r.unplaced, []);
  assert.ok(r.inHoles.length >= 3, JSON.stringify(r.inHoles));
  const v = validateCutProfile(r.sheets[0]);
  for (const { id, host } of r.inHoles) assert.equal(v.parts.find((p) => p.id === id).within, host);
  const tp = planPlasmaCut(r.sheets[0], process);
  const order = tp.parts.map((p) => p.id);
  for (const { id, host } of r.inHoles) assert.ok(order.indexOf(id) < order.indexOf(host), `${id} before ${host}`);
  assert.deepEqual(nestParts({ ...request, sheet, parts }, { gap: 12 }), r, 'deterministic');
  // Islands sit inside their host's box, so utilization does not count them twice.
  const off = nestParts({ ...request, sheet, parts }, { gap: 12, fillHoles: false });
  assert.deepEqual(off.inHoles, []);
  assert.ok(r.utilization[0] <= off.utilization[0]);
});

test('a part goes in a hole only with the gap all round, turned if it fits only so', () => {
  // The window is 300 × 200: a 90 × 260 part fits only turned; 290 wide never fits with a 12 mm gap.
  const r = nestParts({ ...request, sheet, parts: [frame, tab('long', 90, 260), tab('wide', 290, 60)] }, { gap: 12 });
  assert.deepEqual(r.inHoles, [{ id: 'long', host: 'frame' }]);
  assert.ok(r.turned.includes('long'));
  const v = validateCutProfile(r.sheets[0]);
  const [x0, y0, x1, y1] = v.parts.find((p) => p.id === 'long').bounds;
  const f = r.sheets[0].parts.find((p) => p.id === 'frame').at;
  assert.ok(x0 >= f[0] + 50 + 12 && y0 >= f[1] + 50 + 12 && x1 <= f[0] + 350 - 12 && y1 <= f[1] + 250 - 12);
  assert.ok(planPlasmaCut(r.sheets[0], process));
});

test('nothing goes into the holes of the workshop parts, and fillHoles: false changes nothing there', () => {
  const on = nestParts(request, { gap: 12 }), off = nestParts(request, { gap: 12, fillHoles: false });
  assert.deepEqual(on.inHoles, []);
  assert.deepEqual(on, off);
});

test('islands count toward the 64-part sheet cap', () => {
  const r = nestParts({ ...request, sheet, parts: [frame, { ...tab('t', 20, 20), quantity: 80 }] }, { gap: 6 });
  for (const s of r.sheets) assert.ok(s.parts.length <= 64);
  assert.equal(r.sheets.flatMap((s) => s.parts).length, 81);
  assert.ok(r.inHoles.length > 0);
  for (const s of r.sheets) validateCutProfile(s);
});

test('a part goes into a round hole only with all its corners clear of the edge', () => {
  // The ring's hole has radius 120: a 140 × 140 box with 12 mm all round (164 wide, 232 diagonal)
  // fits only near the middle; 150 × 150 (246 diagonal) does not fit at all.
  const r = nestParts({ ...request, sheet, parts: [ring, tab('in', 140, 140), tab('out', 150, 150)] }, { gap: 12 });
  assert.deepEqual(r.inHoles, [{ id: 'in', host: 'ring' }]);
  const v = validateCutProfile(r.sheets[0]);
  assert.equal(v.parts.find((p) => p.id === 'in').within, 'ring');
  assert.ok(planPlasmaCut(r.sheets[0], process));
});
