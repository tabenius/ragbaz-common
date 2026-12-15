// Cut charts: a person's own table of plasma settings by material and
// thickness, and the process parameters read from it.
//
//   validateCutChart(chart)                                  -> frozen chart
//   processFromChart(chart, {material, thickness, amps}, base) -> {process, source, rows, interpolated}
//   checkProcessAgainstChart(chart, {material, thickness, amps}, process) -> {ok, findings, source}
//
// A chart is data the person supplies, copied from their torch's manual or
// measured with test cuts. It names that `source`, which travels with every
// result, so a process can always be traced to where its numbers came from.
// This module ships no chart: settings differ between torches, consumables
// and gases, and a made-up number here would look like a recommendation.
//
// Between two rows of the same material (and current, if given) the settings
// are interpolated linearly by thickness. Outside the chart's thicknesses
// nothing is guessed: the request is refused. Every result is checked with
// validateProcess.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/chart

import { validateProcess, CamError } from './plasma.js';

export const CUT_CHART_VERSION = 'ragbaz.cut-chart/1';

const MAX_ROWS = 512;
const ROW_KEYS = ['kerf', 'feedRate', 'pierceDelay', 'pierceHeight', 'cutHeight'];
const ROW_LIMITS = {
  thickness: [0.2, 80], amps: [5, 400], arcVoltage: [50, 250],
  kerf: [0.2, 6], feedRate: [50, 20000], pierceDelay: [0, 10], pierceHeight: [0.5, 15], cutHeight: [0.3, 10],
};
// How far a process may stray from the chart before it is flagged.
const TOLERANCE = { kerf: { abs: 0.3 }, feedRate: { rel: 0.15 }, pierceDelay: { rel: 0.5, abs: 0.2 }, pierceHeight: { abs: 0.5 }, cutHeight: { abs: 0.3 } };

const fail = (m) => { throw new CamError(m); };
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const key = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const round = (v, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/** Check a ragbaz.cut-chart/1 document; units must be mm. */
export function validateCutChart(chart) {
  if (!isObject(chart) || chart.version !== CUT_CHART_VERSION) fail(`Expected a ${CUT_CHART_VERSION} document`);
  for (const k of Object.keys(chart)) if (!['version', 'torch', 'source', 'units', 'rows'].includes(k)) fail(`Unsupported cut chart field: ${k}`);
  if (chart.units !== 'mm') fail('A cut chart is in mm');
  if (!text(chart.torch, 120)) fail('A cut chart names its torch (1 to 120 characters)');
  if (!text(chart.source, 300)) fail('A cut chart names its source: the manual, or the test cuts its numbers come from (1 to 300 characters)');
  if (!Array.isArray(chart.rows) || chart.rows.length === 0 || chart.rows.length > MAX_ROWS) fail(`A cut chart has 1 to ${MAX_ROWS} rows`);
  const seen = new Set();
  const rows = chart.rows.map((row, i) => {
    const where = `Row ${i + 1}`;
    if (!isObject(row)) fail(`${where} must be an object`);
    for (const k of Object.keys(row)) if (k !== 'material' && !(k in ROW_LIMITS)) fail(`${where}: unsupported field ${k}`);
    if (!text(row.material, 80)) fail(`${where}: material must be 1 to 80 characters`);
    const out = { material: row.material.trim() };
    for (const [k, [lo, hi]] of Object.entries(ROW_LIMITS)) {
      if (row[k] === undefined && (k === 'amps' || k === 'arcVoltage')) continue;
      if (!finite(row[k]) || row[k] < lo || row[k] > hi) fail(`${where}: ${k} must be between ${lo} and ${hi}`);
      out[k] = row[k];
    }
    if (out.cutHeight > out.pierceHeight) fail(`${where}: cut height must not exceed pierce height`);
    const id = `${key(out.material)}|${out.amps ?? ''}|${out.thickness}`;
    if (seen.has(id)) fail(`${where}: a second row for ${out.material}${out.amps ? ` at ${out.amps} A` : ''}, ${out.thickness} mm`);
    seen.add(id);
    return Object.freeze(out);
  });
  return Object.freeze({ version: CUT_CHART_VERSION, torch: chart.torch, source: chart.source, units: 'mm', rows: Object.freeze(rows) });
}

/**
 * The row (or the two rows around `thickness`) for a material and, if given,
 * a current. Without `amps`, a material charted at several currents is
 * ambiguous and refused.
 */
function lookup(chart, { material, thickness, amps }) {
  if (!text(material, 80)) fail('Name the material');
  if (!finite(thickness) || thickness <= 0) fail('Give the thickness in mm');
  if (amps !== undefined && !finite(amps)) fail('Amps must be a number');
  let rows = chart.rows.filter((r) => key(r.material) === key(material));
  if (!rows.length) fail(`The chart has no rows for ${material}`);
  if (amps !== undefined) rows = rows.filter((r) => r.amps === amps);
  else if (new Set(rows.map((r) => r.amps)).size > 1) fail(`The chart has ${material} at several currents: give amps`);
  if (!rows.length) fail(`The chart has no rows for ${material} at ${amps} A`);
  rows = [...rows].sort((a, b) => a.thickness - b.thickness);
  const exact = rows.find((r) => r.thickness === thickness);
  if (exact) return [exact];
  const above = rows.findIndex((r) => r.thickness > thickness);
  if (above <= 0) fail(`${thickness} mm is outside the chart's ${material} rows (${rows[0].thickness} to ${rows.at(-1).thickness} mm); the chart is not extrapolated`);
  return [rows[above - 1], rows[above]];
}

function settings(rows, thickness) {
  if (rows.length === 1) return Object.fromEntries(ROW_KEYS.map((k) => [k, rows[0][k]]));
  const [a, b] = rows, t = (thickness - a.thickness) / (b.thickness - a.thickness);
  return Object.fromEntries(ROW_KEYS.map((k) => [k, round(a[k] + (b[k] - a[k]) * t)]));
}

/**
 * Process parameters for a cut: the chart's settings for the material and
 * thickness, with the machine-side ones (safeHeight, leadIn, rapidRate,
 * clearHeight) from `base`. Returns the validated process, the chart's
 * source and the rows used.
 */
export function processFromChart(chartInput, query, base = {}) {
  const chart = validateCutChart(chartInput);
  if (!isObject(base)) fail('Base process must be an object');
  for (const k of ROW_KEYS) if (k in base) fail(`Base process must not set ${k}: it comes from the chart`);
  const rows = lookup(chart, query ?? {});
  const process = validateProcess({ ...base, ...settings(rows, query.thickness) });
  return Object.freeze({ process, source: chart.source, torch: chart.torch, rows: Object.freeze(rows), interpolated: rows.length === 2 });
}

/**
 * Compare a process (a person's, or one an AI proposes) with the chart.
 * `findings` names each setting outside the chart's tolerance; `ok` is true
 * when there are none. A request the chart does not cover gives one finding
 * and ok: false: no chart, no check.
 */
export function checkProcessAgainstChart(chartInput, query, processInput) {
  const chart = validateCutChart(chartInput);
  const process = validateProcess(processInput);
  let rows;
  try { rows = lookup(chart, query ?? {}); } catch (e) {
    if (!(e instanceof CamError)) throw e;
    return Object.freeze({ ok: false, findings: Object.freeze([e.message]), source: chart.source });
  }
  const want = settings(rows, query.thickness);
  const findings = [];
  for (const k of ROW_KEYS) {
    const { abs = 0, rel = 0 } = TOLERANCE[k];
    const allowed = Math.max(abs, rel * want[k]);
    if (Math.abs(process[k] - want[k]) > allowed + 1e-9) {
      findings.push(`${k} ${process[k]} is ${process[k] > want[k] ? 'above' : 'below'} the chart's ${want[k]} by more than ${round(allowed)}`);
    }
  }
  return Object.freeze({ ok: findings.length === 0, findings: Object.freeze(findings), source: chart.source });
}
