// Plan the plasma cut of the workshop's own table parts (see parts.mjs):
// gantry side plates, a Z-axis plate, water-table slats and corner gussets.
//
//   node examples/cnc-plasma-workshop/cam/generate.mjs
//
// Writes parts.json (ragbaz.cut-profile/1), toolpath.json (ragbaz.toolpath/1),
// table-parts.ngc (LinuxCNC), table-parts.svg, table-parts.dxf (R12, for a
// job shop or CAD), job.json (ragbaz.cam-job/1, the
// SHA-256-bound program an approval names), hold.json (the cam.load action
// an Ephor hold would carry for it) and summary.json next to this file. The summary also compares feed rates on the simulated machine: the
// faster the feed, the more of the cut slows down in corners.
import { writeFile } from 'node:fs/promises';
import { planPlasmaCut, toolpathGcode, toolpathSvg, toolpathSummary } from '../../../src/cam/plasma.js';
import { checkGcode } from '../../../src/cam/gcode.js';
import { createCamJob } from '../../../src/cam/job.js';
import { camHoldRequest } from '../../../src/cam/approval.js';
import { profileToDxf } from '../../../src/cam/dxf.js';
import { profile, process, machine } from './parts.mjs';

const here = new URL('.', import.meta.url);
const toolpath = planPlasmaCut(profile, process);
const { job, gcode } = await createCamJob(toolpath, { machine, dialect: 'linuxcnc' });
// Feed study: same parts, feeds for thinner material, on the same machine.
const feeds = [1600, 3000, 5000, 8000].map((feedRate) => {
  const c = checkGcode(toolpathGcode(planPlasmaCut(profile, { ...process, feedRate })), machine);
  return { feedRate, estimatedSeconds: c.estimatedSeconds, cutAtFeedFraction: c.cutAtFeedFraction };
});
const summary = { plan: toolpathSummary(toolpath), check: job.check, gcodeSha256: job.gcode.sha256, feedStudy: feeds };
await Promise.all([
  writeFile(new URL('parts.json', here), `${JSON.stringify(profile, null, 2)}\n`),
  writeFile(new URL('toolpath.json', here), `${JSON.stringify(toolpath)}\n`),
  writeFile(new URL('table-parts.ngc', here), gcode),
  writeFile(new URL('table-parts.svg', here), `${toolpathSvg(toolpath)}\n`),
  writeFile(new URL('table-parts.dxf', here), profileToDxf(profile)),
  writeFile(new URL('job.json', here), `${JSON.stringify(job, null, 2)}\n`),
  writeFile(new URL('hold.json', here), `${JSON.stringify(await camHoldRequest(job), null, 2)}\n`),
  writeFile(new URL('summary.json', here), `${JSON.stringify(summary, null, 2)}\n`),
]);
console.log(summary);
