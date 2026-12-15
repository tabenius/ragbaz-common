// Figures for README.md, rebuilt from the CAM modules themselves.
//
//   node scripts/readme-figures.mjs
//
// Writes docs/images/nest-in-holes.svg: parts nested on one sheet, small ones
// inside larger parts' holes, cut with rapids routed around cut parts.
import { writeFile } from 'node:fs/promises';
import { nestParts } from '../src/cam/nest.js';
import { planPlasmaCut, toolpathSvg, toolpathSummary } from '../src/cam/plasma.js';

const rect = (w, h) => ({ points: [[0, 0], [w, 0], [w, h], [0, h]] });
const frame = { id: 'frame', quantity: 2, contours: [rect(400, 300), { points: [[50, 50], [350, 50], [350, 250], [50, 250]] }] };
const ring = { id: 'ring', contours: [{ circle: [150, 150, 150] }, { circle: [150, 150, 115] }] };
const tab = (id, w, h, quantity) => ({ id, quantity, contours: [rect(w, h), { circle: [w / 2, h / 2, 6] }] });
const gusset = { id: 'gusset', quantity: 6, contours: [{ points: [[0, 0], [90, 0], [90, 15], [15, 90], [0, 90]] }, { circle: [30, 30, 5] }] };

const request = {
  version: 'ragbaz.cut-profile/1', title: 'Nested sheet', units: 'mm',
  material: { name: 'S235 steel', thickness: 4 }, sheet: { width: 1200, height: 450 },
  parts: [frame, ring, tab('tab', 120, 80, 6), tab('cleat', 60, 40, 6), gusset],
};
const { sheets, inHoles } = nestParts(request, { gap: 12 });
const process = { kerf: 1.4, feedRate: 2600, pierceDelay: 0.4, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 20, leadIn: 4, rapidRate: 12000, routeRapids: true };
const tp = planPlasmaCut(sheets[0], process);
await writeFile(new URL('../docs/images/nest-in-holes.svg', import.meta.url), `${toolpathSvg(tp)}\n`);
console.log(JSON.stringify({ sheets: sheets.length, inHoles: inHoles.length, ...toolpathSummary(tp) }));
