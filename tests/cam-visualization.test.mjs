import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVisualization, visualizationGraphic, visualizationHTML, serializeVisualizationGraphic, VISUALIZATION_FORMATS } from '../src/content/visualizations.js';
import { renderDocument } from '../src/content/markdoc-ragbaz.js';

const process = { kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 25, leadIn: 4, rapidRate: 12000 };
const profile = {
  version: 'ragbaz.cut-profile/1', title: 'Bracket', units: 'mm', material: { name: 'S235', thickness: 6 }, sheet: { width: 300, height: 150 },
  parts: [{ id: 'bracket', at: [20, 20], contours: [{ points: [[0, 0], [120, 0], [120, 80], [0, 80]] }, { circle: [30, 40, 6] }] }],
};
const source = JSON.stringify({ profile, process });

test('cut-plan fence plans the profile and tabulates the cut order', () => {
  assert.ok(VISUALIZATION_FORMATS.includes('cut-plan'));
  const record = parseVisualization('cut-plan', source, { alt: 'Bracket cut plan' });
  assert.deepEqual(record.fallback.rows[0].slice(0, 3), ['1', 'bracket', 'hole']);
  assert.equal(record.fallback.rows[1][2], 'outline');
  assert.match(record.fallback.rows[0][3], /circle Ø 10.5 mm/);
  assert.equal(record.fallback.rows.at(-1)[0], 'Total');
  const svg = serializeVisualizationGraphic(visualizationGraphic(record, { id: 'viz-1' }));
  assert.match(svg, /^<svg viewBox="0 0 720 372"/);
  assert.match(svg, /<polyline points=/);
  assert.match(svg, /2 pierces/);
});

test('cut-plan refuses invalid profiles, extra fields and unsafe text', () => {
  assert.throws(() => parseVisualization('cut-plan', JSON.stringify({ profile }), { alt: 'x' }), /Process parameters are required/);
  assert.throws(() => parseVisualization('cut-plan', JSON.stringify({ profile, process, gcode: 'M3' }), { alt: 'x' }), /unsupported specification field/);
  assert.throws(() => parseVisualization('cut-plan', JSON.stringify({ profile: { ...profile, sheet: { width: 50, height: 50 } }, process }), { alt: 'x' }), /does not fit/);
  const html = visualizationHTML({ format: 'cut-plan', source: JSON.stringify({ profile: { ...profile, title: '<img src=x onerror=alert(1)>' }, process }), alt: 'Plan <b>' });
  assert.ok(!html.includes('<img') && !html.includes('<b>'));
});

test('cut-plan renders in a Markdoc document as a static SVG and a table', async () => {
  const markdown = `# Plan\n\n\`\`\`cut-plan\n${source}\n\`\`\`\n`;
  const result = await renderDocument(markdown, { visualizations: { descriptions: { 1: 'Bracket cut plan' } } });
  const html = JSON.stringify(result);
  assert.match(html, /cut-plan · static SVG baseline/);
  assert.match(html, /Pierce at \(mm\)/);
  assert.ok(!/visualization-interactive/.test(html));
});
