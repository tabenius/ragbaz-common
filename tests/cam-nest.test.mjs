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
