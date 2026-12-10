import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGcode, validateMachine } from '../src/cam/gcode.js';
import { planPlasmaCut, toolpathGcode, toolpathSummary } from '../src/cam/plasma.js';
import { createCamJob, verifyCamJob, canonicalJson, sha256Hex } from '../src/cam/job.js';

const machine = { width: 1300, height: 1300, zMin: 0, zMax: 60, maxFeed: 8000, rapid: 12000, accel: 1500 };
const process = { kerf: 1.5, feedRate: 2200, pierceDelay: 0.5, pierceHeight: 3.8, cutHeight: 1.5, safeHeight: 20, leadIn: 4, rapidRate: 10000 };
const profile = {
  version: 'ragbaz.cut-profile/1', title: 'Bracket', units: 'mm', material: { name: 'S235', thickness: 6 }, sheet: { width: 300, height: 200 },
  parts: [{ id: 'bracket', at: [20, 20], contours: [{ points: [[0, 0], [120, 0], [120, 80], [0, 80]] }, { circle: [30, 40, 6] }] }],
};
const ok = (body) => `G21 G90\n${body}\nM5\nM2\n`;

test('our own programs pass, and the simulation agrees with the planner', () => {
  const tp = planPlasmaCut(profile, process);
  for (const dialect of ['linuxcnc', 'grbl']) {
    const c = checkGcode(toolpathGcode(tp, { dialect }), machine);
    assert.equal(c.ok, true, c.errors.join('\n'));
    assert.deepEqual(c.warnings, []);
    assert.equal(c.pierces, 2);
    assert.equal(c.cutLengthMm, toolpathSummary(tp).cutLengthMm);
    assert.ok(c.cutAtFeedFraction > 0.9 && c.cutAtFeedFraction <= 1);
  }
});

test('refuses everything outside the small vocabulary', () => {
  const cases = {
    'G91': /G91 is not supported/, 'G92 X0': /G92/, 'G28': /G28/, 'G53 G0 X0': /G53/, 'M8': /M8/, 'M98 P100': /M98/,
    '#1=5': /unsupported word/, 'G0 X[1+2]': /unsupported word/, 'O100 sub': /unsupported word/, 'G1 X1 X2 F10': /X given twice/,
    'G2 X10 Y0 R5 F100': /unsupported word R/, '(a (b) c)': /nested comment/, '(open': /unclosed/, 'G1 X1 F0': /feed must be above zero/,
    'G0 X10 Y10 é': /unsupported word|non-ASCII/, 'G4 P120': /G4 needs P/, 'G0 X10 $0': /\$0 belongs with M3/,
  };
  for (const [line, re] of Object.entries(cases)) {
    const c = checkGcode(ok(line), machine);
    assert.equal(c.ok, false, line);
    assert.match(c.errors.join('\n'), re, line);
  }
});

test('envelope: lines and arcs that leave the table are refused', () => {
  assert.match(checkGcode(ok('G0 X1400 Y10'), machine).errors[0], /outside the 1300/);
  assert.match(checkGcode(ok('G0 Z-1'), machine).errors[0], /Z-1.000 is outside/);
  // An arc whose end points are inside but which bulges past x = 0.
  const c = checkGcode(ok('G0 X5 Y50\nG0 Z1.5\nG1 F1000\nG2 X5 Y70 I0 J10'), machine);
  assert.equal(c.ok, false);
  assert.match(c.errors[0], /outside the 1300/);
  assert.ok(checkGcode(ok('G0 X15 Y50\nG1 F1000\nG2 X15 Y70 I0 J10'), machine).ok);
});

test('torch rules: no rapid while lit, no ending lit, dwell expected', () => {
  assert.match(checkGcode('G21 G90\nG0 X10 Y10\nM3 $0 S1\nG0 X20\nM5 $0\nM2\n', machine).errors[0], /rapid move \(G0\) with the torch on/);
  assert.match(checkGcode('G21 G90\nG0 X10 Y10\nM3 S1000\nG1 X20 F1000\nM2\n', machine).errors.join(), /ends with the torch on/);
  const noDwell = checkGcode(ok('G0 X10 Y10\nM3 S1000\nG1 X20 F1000\nM5'), machine);
  assert.ok(noDwell.ok);
  assert.match(noDwell.warnings.join(), /without a pierce dwell/);
  assert.match(checkGcode('G21 G90\nG0 X10 Y10\n', machine).warnings.join(), /no M2/);
  assert.match(checkGcode(ok('M2\nG0 X1'), machine).errors.join(), /after program end/);
});

test('units, modal state and machine limits', () => {
  assert.match(checkGcode('G90\nG0 X1 Y1\n', machine).errors[0], /before G20\/G21/);
  assert.match(checkGcode('G21\nX1 Y1\n', machine).errors[0], /before any G0/);
  assert.match(checkGcode('G21\nG1 X1 Y1\n', machine).errors[0], /before any feed/);
  assert.match(checkGcode(ok('G1 X1 F9000'), machine).errors[0], /exceeds the machine/);
  const inch = checkGcode('G20 G90\nG0 X1 Y1\nM3 S1\nG4 P0.5\nG1 X2 F40\nM5\nM2\n', machine);
  assert.ok(inch.ok);
  assert.equal(inch.cutLengthMm, 25.4);
  assert.match(checkGcode(ok('G0 X10 Y10\nG1 F100\nG2 X20 Y10 I4 J0'), machine).errors[0], /off its radius/);
  assert.throws(() => validateMachine({ ...machine, maxFeed: 20000 }), /maxFeed/);
  assert.throws(() => validateMachine({ ...machine, port: '/dev/ttyUSB0' }), /Unsupported/);
  assert.equal(checkGcode('G0 X1\n'.repeat(1).padEnd(300, ' '), machine).ok, false);
});

test('faster feeds spend less of the cut at the programmed feed', () => {
  const at = (feedRate) => checkGcode(toolpathGcode(planPlasmaCut(profile, { ...process, feedRate })), machine);
  const slow = at(1000), fast = at(8000);
  assert.ok(fast.estimatedSeconds < slow.estimatedSeconds);
  assert.ok(fast.cutAtFeedFraction < slow.cutAtFeedFraction);
});

test('a CAM job binds the exact program bytes and its machine', async () => {
  const tp = planPlasmaCut(profile, process);
  const { job, gcode } = await createCamJob(tp, { machine });
  assert.equal(job.version, 'ragbaz.cam-job/1');
  assert.equal(job.gcode.sha256, await sha256Hex(gcode));
  assert.equal(job.toolpathSha256, await sha256Hex(canonicalJson(tp)));
  assert.deepEqual(await createCamJob(tp, { machine }).then((r) => r.job), job, 'deterministic');
  assert.equal((await verifyCamJob(job, gcode)).ok, true);
  const tampered = gcode.replace('G0 Z20', 'G0 Z19');
  const v = await verifyCamJob(job, tampered);
  assert.equal(v.ok, false);
  assert.match(v.reasons[0], /SHA-256 differs/);
  // An approval for one machine does not carry over to a smaller one.
  const small = await verifyCamJob({ ...job, machine: { ...machine, width: 100 } }, gcode);
  assert.equal(small.ok, false);
  assert.match(small.reasons.join(), /outside the 100/);
  assert.equal((await verifyCamJob({ version: 'x' }, gcode)).ok, false);
});

test('a job is never created for a program that fails the check', async () => {
  const tp = planPlasmaCut(profile, process);
  await assert.rejects(createCamJob(tp, { machine: { ...machine, width: 100 } }), /fails the machine check/);
  await assert.rejects(createCamJob(tp, { machine: { ...machine, maxFeed: 1000 } }), /exceeds the machine/);
});

test('canonical JSON sorts keys and refuses what JSON cannot carry', () => {
  assert.equal(canonicalJson({ b: 1, a: [true, null, 'x'] }), '{"a":[true,null,"x"],"b":1}');
  assert.throws(() => canonicalJson({ a: NaN }), /Non-finite/);
  assert.throws(() => canonicalJson({ a: undefined }), /Unsupported/);
});

test('the workshop example plans, passes the check and matches its committed program', async () => {
  const { readFile } = await import('node:fs/promises');
  const ex = await import('../examples/cnc-plasma-workshop/cam/parts.mjs');
  const { job, gcode } = await createCamJob(planPlasmaCut(ex.profile, ex.process), { machine: ex.machine });
  assert.deepEqual(job.check.warnings, []);
  assert.equal(gcode, await readFile(new URL('../examples/cnc-plasma-workshop/cam/table-parts.ngc', import.meta.url), 'utf8'));
  const committed = JSON.parse(await readFile(new URL('../examples/cnc-plasma-workshop/cam/job.json', import.meta.url), 'utf8'));
  assert.equal(committed.gcode.sha256, job.gcode.sha256);
  assert.equal((await verifyCamJob(committed, gcode)).ok, true);
});
