// Plan the plasma cut of the workshop's own table parts: gantry side plates,
// a Z-axis plate, water-table slats and corner gussets, nested by hand on one
// 1000 × 500 mm sheet of 6 mm S235.
//
//   node examples/cnc-plasma-workshop/cam/generate.mjs
//
// Writes parts.json (ragbaz.cut-profile/1), toolpath.json (ragbaz.toolpath/1),
// table-parts.ngc (LinuxCNC), table-parts.svg and summary.json next to this
// file. Dimensions and process settings are planning assumptions, not a cut
// chart for any particular torch; check them against your own machine.
import { writeFile } from 'node:fs/promises';
import { planPlasmaCut, toolpathGcode, toolpathSvg, toolpathSummary } from '../../../src/cam/plasma.js';

const here = new URL('.', import.meta.url);
const rect = (x, y, w, h) => ({ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
const hole = (x, y, d) => ({ circle: [x, y, d / 2] });

// Gantry side plate: 220 × 160 with a bearing-block bolt pattern (M6 clearance
// 6.6 mm is under 1.5 × 6 mm, so those are marked for drilling: 9 mm pilot
// holes are cut instead) and a rack-and-pinion window.
const sidePlate = (id, at) => ({
  id, at,
  contours: [
    { points: [[0, 0], [220, 0], [220, 120], [180, 160], [40, 160], [0, 120]] },
    ...[[30, 25], [80, 25], [140, 25], [190, 25]].map(([x, y]) => hole(x, y, 9)),
    rect(70, 70, 80, 40),
    hole(110, 135, 22),
  ],
});
// Z plate: 120 × 180, linear-rail bolt pattern and torch-holder slot.
const zPlate = {
  id: 'z-plate', at: [500, 20],
  contours: [rect(0, 0, 120, 180), ...[[20, 20], [100, 20], [20, 160], [100, 160]].map(([x, y]) => hole(x, y, 9)), rect(45, 60, 30, 70)],
};
// Water-table slat: 460 × 50 with notches every 80 mm so slats interlock.
const slat = (id, at) => {
  const pts = [[0, 0], [460, 0], [460, 50]];
  for (let x = 420; x >= 40; x -= 80) pts.push([x + 3.5, 50], [x + 3.5, 25], [x - 3.5, 25], [x - 3.5, 50]);
  pts.push([0, 50]);
  return { id, at, contours: [{ points: pts }] };
};
const gusset = (id, at) => ({ id, at, contours: [{ points: [[0, 0], [90, 0], [90, 15], [15, 90], [0, 90]] }, hole(30, 30, 10)] });

export const profile = {
  version: 'ragbaz.cut-profile/1',
  title: 'Plasma table parts, sheet 1',
  units: 'mm',
  material: { name: 'S235 steel', thickness: 6 },
  sheet: { width: 1000, height: 500 },
  parts: [
    sidePlate('gantry-left', [20, 20]),
    sidePlate('gantry-right', [260, 20]),
    zPlate,
    gusset('gusset-1', [650, 20]),
    gusset('gusset-2', [760, 20]),
    gusset('gusset-3', [870, 20]),
    slat('slat-1', [20, 220]),
    slat('slat-2', [500, 220]),
    slat('slat-3', [20, 300]),
    slat('slat-4', [500, 300]),
    slat('slat-5', [20, 380]),
    slat('slat-6', [500, 380]),
  ],
};

// Roughly a 45 A air plasma on 6 mm mild steel. Assumptions, not a cut chart.
export const process = { kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 25, leadIn: 4, rapidRate: 12000 };

const toolpath = planPlasmaCut(profile, process);
const summary = toolpathSummary(toolpath);
await Promise.all([
  writeFile(new URL('parts.json', here), `${JSON.stringify(profile, null, 2)}\n`),
  writeFile(new URL('toolpath.json', here), `${JSON.stringify(toolpath)}\n`),
  writeFile(new URL('table-parts.ngc', here), toolpathGcode(toolpath)),
  writeFile(new URL('table-parts.svg', here), `${toolpathSvg(toolpath)}\n`),
  writeFile(new URL('summary.json', here), `${JSON.stringify(summary, null, 2)}\n`),
]);
console.log(summary);
