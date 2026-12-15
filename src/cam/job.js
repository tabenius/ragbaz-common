// A CAM job: the exact G-code bytes, bound by SHA-256 to the toolpath they
// were generated from and to the machine they were checked against.
//
//   createCamJob(toolpath, {machine, dialect}) -> {job, gcode}
//   verifyCamJob(job, gcode)                   -> {ok, reasons}
//
// An approval (a person's, or an Ephor hold decided in Dash) names
// `job.gcode.sha256`. Whatever loads the program on the machine recomputes
// the hash and reruns the check with `verifyCamJob`, so an approval cannot be
// carried over to different bytes, a different machine, or a program that
// would now fail the check. The job carries no credentials and no secrets.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/job

import { toolpathGcode, toolpathSummary, TOOLPATH_VERSION } from './plasma.js';
import { checkGcode, validateMachine } from './gcode.js';

export const JOB_VERSION = 'ragbaz.cam-job/1';

/** JSON with sorted keys and no whitespace: the input to every hash here. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new TypeError('Non-finite number');
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') throw new TypeError('Unsupported value');
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const checkSummary = (c) => ({
  ok: c.ok, errors: c.errors.length, warnings: c.warnings, pierces: c.pierces,
  cutLengthMm: c.cutLengthMm, estimatedSeconds: c.estimatedSeconds, cutAtFeedFraction: c.cutAtFeedFraction, bounds: c.bounds,
});

/**
 * Generate, check and hash a program. Refuses to create a job whose program
 * fails the check: an approver is never asked to approve a broken program.
 */
export async function createCamJob(toolpath, { machine: machineInput, dialect = 'linuxcnc' } = {}) {
  if (toolpath?.version !== TOOLPATH_VERSION) throw new TypeError('Expected a ragbaz.toolpath/1 document');
  const machine = validateMachine(machineInput);
  const gcode = toolpathGcode(toolpath, { dialect });
  const check = checkGcode(gcode, machine);
  if (!check.ok) throw new TypeError(`Program fails the machine check: ${check.errors.slice(0, 3).join('; ')}`);
  const job = {
    version: JOB_VERSION,
    title: toolpath.title,
    dialect,
    machine: { ...machine },
    material: { ...toolpath.material },
    toolpathSha256: await sha256Hex(canonicalJson(toolpath)),
    gcode: { sha256: await sha256Hex(gcode), bytes: new TextEncoder().encode(gcode).length, lines: gcode.split('\n').length },
    plan: toolpathSummary(toolpath),
    check: checkSummary(check),
  };
  return { job: Object.freeze(job), gcode };
}

/**
 * Verify that `gcode` is exactly the job's program and still passes the check
 * on the job's machine. Returns reasons instead of throwing, so a loader can
 * show them to the operator.
 */
export async function verifyCamJob(job, gcode) {
  const reasons = [];
  if (job?.version !== JOB_VERSION) return { ok: false, reasons: ['not a ragbaz.cam-job/1 document'] };
  if (typeof gcode !== 'string') return { ok: false, reasons: ['no program'] };
  const hash = await sha256Hex(gcode);
  if (!/^[0-9a-f]{64}$/.test(job.gcode?.sha256 ?? '') || hash !== job.gcode.sha256) reasons.push('the program is not the one in the job (SHA-256 differs)');
  let check;
  try { check = checkGcode(gcode, job.machine); } catch (e) { return { ok: false, reasons: [...reasons, `machine: ${e.message}`] }; }
  if (!check.ok) reasons.push(...check.errors.slice(0, 5).map((e) => `check: ${e}`));
  return { ok: reasons.length === 0, reasons, check };
}
