import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCutChart, processFromChart, checkProcessAgainstChart } from '../src/cam/chart.js';
import { planPlasmaCut } from '../src/cam/plasma.js';
import { profile } from '../examples/cnc-plasma-workshop/cam/parts.mjs';

// Test numbers only, not settings for any torch.
const chart = {
  version: 'ragbaz.cut-chart/1', torch: 'Test torch', source: 'test fixture', units: 'mm',
  rows: [
    { material: 'Mild steel', amps: 45, thickness: 3, kerf: 1.3, feedRate: 3400, pierceDelay: 0.3, pierceHeight: 3.8, cutHeight: 1.5 },
    { material: 'Mild steel', amps: 45, thickness: 6, kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5 },
    { material: 'Mild steel', amps: 65, thickness: 6, kerf: 1.7, feedRate: 2600, pierceDelay: 0.5, pierceHeight: 3.8, cutHeight: 1.5 },
    { material: 'Aluminium', thickness: 3, kerf: 1.6, feedRate: 4000, pierceDelay: 0.2, pierceHeight: 3.8, cutHeight: 1.5 },
  ],
};
const base = { safeHeight: 25, clearHeight: 40, leadIn: 4, rapidRate: 12000 };

test('a chart row gives the process; the machine-side settings come from the base', () => {
  const r = processFromChart(chart, { material: 'mild  STEEL', thickness: 6, amps: 45 }, base);
  assert.deepEqual({ ...r.process }, { kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 25, clearHeight: 40, leadIn: 4, rapidRate: 12000 });
  assert.equal(r.source, 'test fixture');
  assert.equal(r.interpolated, false);
  assert.ok(planPlasmaCut(profile, r.process));
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.process));
});

test('between rows the settings are interpolated by thickness, never extrapolated', () => {
  const r = processFromChart(chart, { material: 'Mild steel', thickness: 4.5, amps: 45 }, base);
  assert.equal(r.interpolated, true);
  assert.deepEqual(r.rows.map((x) => x.thickness), [3, 6]);
  assert.equal(r.process.feedRate, 2500);
  assert.equal(r.process.kerf, 1.4);
  assert.equal(r.process.pierceDelay, 0.45);
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 8, amps: 45 }, base), /outside the chart.*not extrapolated/);
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 2, amps: 45 }, base), /outside the chart/);
});

test('a material charted at several currents needs amps; unknown materials are refused', () => {
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 6 }, base), /several currents: give amps/);
  assert.equal(processFromChart(chart, { material: 'Aluminium', thickness: 3 }, base).process.feedRate, 4000);
  assert.throws(() => processFromChart(chart, { material: 'Stainless', thickness: 3 }, base), /no rows for Stainless/);
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 6, amps: 85 }, base), /at 85 A/);
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 6, amps: 45 }, { ...base, feedRate: 9000 }), /must not set feedRate/);
  assert.throws(() => processFromChart(chart, { material: 'Mild steel', thickness: 6, amps: 45 }, {}), /safeHeight/);
});

test('charts are checked: version, units, source, limits, duplicates', () => {
  assert.equal(validateCutChart(chart).rows.length, 4);
  const bad = (patch, re) => assert.throws(() => validateCutChart({ ...chart, ...patch }), re);
  bad({ version: 'x' }, /ragbaz.cut-chart\/1/);
  bad({ units: 'in' }, /in mm/);
  bad({ source: ' ' }, /names its source/);
  bad({ torch: 'a\nb' }, /names its torch/);
  bad({ extra: 1 }, /Unsupported cut chart field: extra/);
  bad({ rows: [] }, /1 to 512 rows/);
  bad({ rows: [{ ...chart.rows[0], feedRate: 1e6 }] }, /Row 1: feedRate/);
  bad({ rows: [{ ...chart.rows[0], cutHeight: 5 }] }, /cut height must not exceed/);
  bad({ rows: [chart.rows[0], { ...chart.rows[0], material: 'mild steel' }] }, /Row 2: a second row/);
  bad({ rows: [{ ...chart.rows[0], gas: 'air' }] }, /unsupported field gas/);
});

test('a proposed process is compared with the chart, with tolerances', () => {
  const q = { material: 'Mild steel', thickness: 6, amps: 45 };
  const p = processFromChart(chart, q, base).process;
  assert.deepEqual(checkProcessAgainstChart(chart, q, p), { ok: true, findings: [], source: 'test fixture' });
  assert.equal(checkProcessAgainstChart(chart, q, { ...p, feedRate: 1800 }).ok, true, 'within 15%');
  const off = checkProcessAgainstChart(chart, q, { ...p, feedRate: 3000, kerf: 0.9 });
  assert.equal(off.ok, false);
  assert.deepEqual(off.findings, ['kerf 0.9 is below the chart\'s 1.5 by more than 0.3', 'feedRate 3000 is above the chart\'s 1600 by more than 240']);
  const none = checkProcessAgainstChart(chart, { ...q, thickness: 20 }, p);
  assert.equal(none.ok, false);
  assert.match(none.findings[0], /outside the chart/);
});
