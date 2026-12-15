// The pages under ragbaz.cc/packages, as data. scripts/build-site.mjs turns
// them into static HTML.
//
// Every `example` is real code: the build runs it against this checkout and
// shows what it returned, so a page cannot drift from the module it documents.
// Lines after `// show` are run but not shown; they export `show`, which may
// hold `svg` (our own generator's output), `json` and `text`.
//
// Inline markup in prose: `code` and [text](url). Nothing else.

export const SITE = {
  origin: 'https://ragbaz.cc',
  base: '/packages',
  repo: 'https://github.com/tabenius/ragbaz-common',
  branch: 'main',
};

export const PACKAGES = [
  {
    slug: 'common',
    name: '@ragbaz/common',
    status: 'active',
    license: 'GPL-3.0-or-later',
    summary: 'CNC plasma CAM, self-contained documents with live CAD/CAM figures, and identity primitives for Cloudflare Workers, as small, deterministic JavaScript modules.',
    install: ['npm install github:tabenius/ragbaz-common', 'npm install github:tabenius/ragbaz-common#<commit>'],
  },
];

const PLASMA_PROFILE = `const profile = {
  version: 'ragbaz.cut-profile/1', title: 'Bracket', units: 'mm',
  material: { name: 'S235 steel', thickness: 6 },
  sheet: { width: 300, height: 200 },
  parts: [{
    id: 'bracket', at: [20, 20],
    contours: [
      { points: [[0, 0], [160, 0], [160, 40], [40, 120], [0, 120]] }, // the outline
      { circle: [20, 20, 6] }, { circle: [140, 20, 6] },               // bolt holes
      { points: [[20, 50], [50, 50], [50, 90], [20, 90]] },             // a window
    ],
  }],
};
const process = {
  kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8,
  cutHeight: 1.5, safeHeight: 25, leadIn: 4, rapidRate: 12000,
};`;

const MACHINE = `const machine = { width: 1250, height: 1250, zMin: 0, zMax: 60, maxFeed: 8000, rapid: 12000, accel: 1500 };`;

export const AREAS = [
  {
    slug: 'cam',
    title: 'CAM for CNC plasma',
    summary: 'From parts as data to a checked, approved program: nesting, toolpaths, cut charts, G-code checks, jobs and approvals.',
    safety: true,
    intro: [
      'These modules plan the cut of 2D steel parts on a CNC plasma table. They are pure and deterministic: the same input gives the same toolpath, the same G-code bytes and the same hash, on any machine. They take data, never code, so an AI can help draft the input without being trusted with the output.',
    ],
    steps: [
      ['Describe', 'Parts are a `ragbaz.cut-profile/1`: outlines and holes as points or circles, in mm or inches. Draw them, generate them, or read them from DXF.', 'dxf'],
      ['Nest', 'Place copies of the parts on as many sheets as needed, small ones inside larger parts\' holes.', 'nest'],
      ['Set the process', 'Kerf, feed, pierce delay and heights, read from your own cut chart, and checked against it when someone else proposes them.', 'chart'],
      ['Plan', 'Kerf compensation, lead-ins on the scrap side, holes before outlines, and a cut order that avoids driving over parts that may have tipped up.', 'plasma'],
      ['Check', 'Simulate the G-code on your machine: envelope, feeds, arcs, torch on and off, and a time estimate.', 'gcode'],
      ['Bind', 'A job binds the exact program bytes, the toolpath and the machine by SHA-256.', 'job'],
      ['Approve (opt-in)', 'Loading a program becomes a held action a named person approves; the loader refuses anything else.', 'approval'],
    ],
    modules: [
      {
        slug: 'plasma',
        title: 'Plasma toolpaths',
        import: '@ragbaz/common/cam/plasma',
        source: 'src/cam/plasma.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Cut profiles to kerf-compensated toolpaths, G-code (LinuxCNC or Grbl), an SVG preview and a summary with warnings.',
        body: [
          'Outer contours grow and holes shrink by half the kerf. Holes are cut before the outline, islands before the hole around them. Lead-ins pierce on the scrap side, and the planner refuses one that would reach a neighbouring part.',
          'A part that is cut out may tip up and catch the torch. Each outline ends facing the next part, so the rapid leaves it. A rapid that still passes over a cut part rises to `clearHeight`, or with `routeRapids: true` goes around it.',
        ],
        example: `import { planPlasmaCut, toolpathSummary, toolpathSvg, toolpathGcode } from '@ragbaz/common/cam/plasma';

${PLASMA_PROFILE}

const toolpath = planPlasmaCut(profile, process);
const summary = toolpathSummary(toolpath);
const gcode = toolpathGcode(toolpath, { dialect: 'linuxcnc' });
// show
export const show = { svg: toolpathSvg(toolpath), json: summary, text: gcode.split('\\n').slice(0, 18).join('\\n') + '\\n…' };`,
        limits: 'Not covered: true-shape kerf for arcs (they are offset as short lines and refitted as arcs in the G-code), common-line cutting, torch height control, bevels.',
      },
      {
        slug: 'nest',
        title: 'Nesting',
        import: '@ragbaz/common/cam/nest',
        source: 'src/cam/nest.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Place parts, with quantities, on as many sheets as needed; small parts go into larger parts\' holes.',
        body: [
          'Parts are packed by bounding box on shelves, tallest first, turned 90° when that lies flatter or only then fits. Smaller parts still waiting go into placed parts\' holes, `gap` clear of the edge, and are cut first. Every sheet that comes back is a valid cut profile.',
        ],
        example: `import { nestParts } from '@ragbaz/common/cam/nest';
import { planPlasmaCut, toolpathSvg } from '@ragbaz/common/cam/plasma';

const rect = (w, h) => ({ points: [[0, 0], [w, 0], [w, h], [0, h]] });
const request = {
  version: 'ragbaz.cut-profile/1', title: 'Frames and tabs', units: 'mm',
  material: { name: 'S235 steel', thickness: 4 }, sheet: { width: 900, height: 400 },
  parts: [
    { id: 'frame', quantity: 2, contours: [rect(300, 220), { points: [[40, 40], [260, 40], [260, 180], [40, 180]] }] },
    { id: 'tab', quantity: 8, contours: [rect(90, 50), { circle: [45, 25, 6] }] },
  ],
};
const { sheets, inHoles, utilization, unplaced } = nestParts(request, { gap: 12 });
const process = { kerf: 1.4, feedRate: 2600, pierceDelay: 0.4, pierceHeight: 3.8,
  cutHeight: 1.5, safeHeight: 20, leadIn: 4, rapidRate: 12000, routeRapids: true };
// show
export const show = { svg: toolpathSvg(planPlasmaCut(sheets[0], process)), json: { sheets: sheets.length, inHoles, utilization, unplaced } };`,
        limits: 'Boxes, not true shapes: parts do not interlock, and nothing goes into the holes of a part that is itself in a hole.',
      },
      {
        slug: 'chart',
        title: 'Cut charts',
        import: '@ragbaz/common/cam/chart',
        source: 'src/cam/chart.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Process settings read from your own cut chart, interpolated by thickness and never extrapolated; and a check of any proposed process against it.',
        body: [
          'No chart ships with the library: settings depend on the torch, its consumables and the gas, and a built-in number would read as a recommendation. A chart names its `source`, which travels with every result.',
        ],
        example: `import { processFromChart, checkProcessAgainstChart } from '@ragbaz/common/cam/chart';

const chart = {
  version: 'ragbaz.cut-chart/1', units: 'mm',
  torch: 'Example torch, 45 A shielded consumables',
  source: 'Example numbers for this page, not settings for any torch',
  rows: [
    { material: 'Mild steel', amps: 45, thickness: 3, kerf: 1.3, feedRate: 3400, pierceDelay: 0.3, pierceHeight: 3.8, cutHeight: 1.5 },
    { material: 'Mild steel', amps: 45, thickness: 6, kerf: 1.5, feedRate: 1600, pierceDelay: 0.6, pierceHeight: 3.8, cutHeight: 1.5 },
  ],
};
const base = { safeHeight: 25, leadIn: 4, rapidRate: 12000 };
const cut = { material: 'mild steel', thickness: 4.5, amps: 45 };

const { process, interpolated } = processFromChart(chart, cut, base);
// An AI (or a colleague) proposes a faster feed:
const review = checkProcessAgainstChart(chart, cut, { ...process, feedRate: 3200 });
// show
export const show = { json: { process, interpolated, review } };`,
        limits: 'Interpolation is linear between the two nearest rows of the same material and current.',
      },
      {
        slug: 'gcode',
        title: 'G-code check',
        import: '@ragbaz/common/cam/gcode',
        source: 'src/cam/gcode.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Read and simulate any plasma G-code program, hand-written or generated, on a described machine.',
        body: [
          'The reader is strict: an unknown word is an error, not a guess. The simulator follows the program on the machine\'s envelope, feeds and acceleration, and reports errors (it must not run), warnings (a person should look) and a time estimate. It never throws on program content.',
        ],
        example: `import { checkGcode } from '@ragbaz/common/cam/gcode';

${MACHINE}
const program = [
  'G21 G90', 'G0 Z25',
  'G0 X10 Y10', 'G0 Z3.8', 'M3', 'G4 P0.5', 'G1 Z1.5 F1000',
  'G1 X1400 Y10 F12000',          // past the table, and faster than it can cut
  'M5', 'G0 Z25', 'M2',
].join('\\n');
// show
export const show = { json: checkGcode(program, machine) };`,
        limits: 'It checks what the program says, not the torch, the gas or the material.',
      },
      {
        slug: 'job',
        title: 'Jobs',
        import: '@ragbaz/common/cam/job',
        source: 'src/cam/job.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Bind a program to its exact bytes, its toolpath and its machine by SHA-256, and verify it again before it runs.',
        body: [
          'An approval names `job.gcode.sha256`. Whatever loads the program recomputes the hash and reruns the check, so an approval cannot be carried over to different bytes, a different machine or a program that would now fail.',
        ],
        example: `import { planPlasmaCut } from '@ragbaz/common/cam/plasma';
import { createCamJob, verifyCamJob } from '@ragbaz/common/cam/job';

${PLASMA_PROFILE}
${MACHINE}

const { job, gcode } = await createCamJob(planPlasmaCut(profile, process), { machine });
const tampered = gcode.replace('F1600', 'F6000');
// show
export const show = { json: { job: { ...job, plan: '…', check: { ok: job.check.ok } }, original: await verifyCamJob(job, gcode), tampered: await verifyCamJob(job, tampered) } };`,
        limits: 'A job carries no credentials and no secrets; it is evidence, not permission.',
      },
      {
        slug: 'approval',
        title: 'Approvals (Ephor opt-in)',
        import: '@ragbaz/common/cam/approval',
        source: 'src/cam/approval.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'The `cam.load` hold a named person decides, and the loader\'s fail-closed gate before a program starts.',
        body: [
          'With Ephor oversight enabled, sending a program to a machine becomes a held action. A reviewer decides it in Dash; the decision reaches the machine\'s own instance. The gate refuses unless the approval names this exact program, machine and material, is approved, in time, unused, and verified by the loader itself.',
        ],
        example: `import { planPlasmaCut } from '@ragbaz/common/cam/plasma';
import { createCamJob } from '@ragbaz/common/cam/job';
import { camHoldRequest, camLoadGate } from '@ragbaz/common/cam/approval';

${PLASMA_PROFILE}
${MACHINE}
const { job, gcode } = await createCamJob(planPlasmaCut(profile, process), { machine });
const hold = await camHoldRequest(job);

const now = Date.UTC(2026, 11, 15, 12);
const approval = {
  requestId: 'hold-0042', decision: 'approved', reviewer: 'shop lead',
  rationale: 'Kerf and sheet checked against the chart', decidedAt: now - 60_000,
  deadline: now + 3_600_000, action: hold.action, arguments: hold.arguments,
};
const loader = {
  verifyApproval: async () => true,   // in real life: the instance's signature check
  isConsumed: async () => false,      // in real life: a record of used approvals
};
const gate = await camLoadGate({ job, gcode, approval, now, ...loader });
const late = await camLoadGate({ job, gcode, approval, now: now + 7_200_000, ...loader });
// show
export const show = { json: { hold, gate, late } };`,
        limits: 'Dash never talks to the machine or to Ephor; decisions travel through the instance.',
      },
      {
        slug: 'dxf',
        title: 'DXF in and out',
        import: '@ragbaz/common/cam/dxf',
        source: 'src/cam/dxf.js',
        doc: 'docs/CAM-PLASMA.md',
        summary: 'Write DXF R12 for job shops and CAD, and read DXF drawings back into cut profiles.',
        body: [
          'Outer contours go on layer `CUT_OUTER`, holes on `CUT_HOLE`. Reading groups closed loops into parts by nesting: a loop inside an outline is a hole, one inside a hole starts a new part.',
        ],
        example: `import { profileToDxf, dxfToProfile } from '@ragbaz/common/cam/dxf';

${PLASMA_PROFILE}

const dxf = profileToDxf(profile);
const { profile: back, warnings } = dxfToProfile(dxf, { title: 'Read back', material: profile.material, sheet: profile.sheet });
// show
export const show = { text: dxf.split('\\n').slice(0, 24).join('\\n') + '\\n…', json: { parts: back.parts.map((p) => ({ id: p.id, contours: p.contours.length })), warnings } };`,
        limits: 'Reads lines, arcs, circles and polylines. Splines, ellipses, block inserts and open contours are refused with a reason; text and other entities are skipped with a warning.',
      },
    ],
  },
  {
    slug: 'documents',
    title: 'Documents with live figures',
    summary: 'Markdoc documents that build into one self-contained HTML file: cut plans, 3D CAD scenes, charts and graphs, readable offline.',
    intro: [
      'Write a build log, a workshop report or a design review in Markdoc, with fenced figures such as `cut-plan`, `cad-model`, `chartjs` and `cytoscape`. The reader builds it into a single HTML file with no network requests. The [CNC plasma workshop](https://github.com/tabenius/ragbaz-common/tree/main/examples/cnc-plasma-workshop) is a complete example.',
    ],
    docs: ['docs/MARKDOC-RAGBAZ.md', 'docs/MARKDOC-REFERENCE.md', 'docs/VISUALIZATIONS.md'],
    modules: [],
  },
  {
    slug: 'cad',
    title: 'CAD studies and 3D scenes',
    summary: 'Versioned CAD communication studies, and 3D scenes in documents.',
    intro: [
      'A CAD study (`ragbaz.cad-study/v1`) states bounded primitives, alternatives, evidence and disagreements, so people and agents can review a design asynchronously through Git. `content/geometry3d` and `content/three-adapter` show scenes in documents.',
    ],
    docs: ['docs/CAD-SIMULATION.md', 'docs/THREE-CAD.md', 'docs/REPLICAD-ARCHITECTURE.md'],
    modules: [],
  },
  {
    slug: 'identity',
    title: 'Identity for Workers',
    summary: 'Passkey-only, pseudonymous accounts for Cloudflare Workers: sessions, recovery codes, email codes and an abuse gate.',
    intro: [
      'Sessions and recovery codes are stored only as SHA-256 digests, WebAuthn checks are delegated to a reviewed library, and abuse-gate buckets never derive from caller input. See the README for the full set of rules.',
    ],
    docs: ['README.md', 'AGENTS.md'],
    modules: [],
  },
];
