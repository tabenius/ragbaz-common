// Ephor opt-in for CAM: sending a program to a machine as a held action.
//
//   camHoldRequest(job)                  -> {action, arguments, riskLevel, summary}
//   camLoadGate({job, gcode, approval,
//                verifyApproval, isConsumed, now}) -> {ok, reasons}
//
// The flow (docs/CAM-PLASMA.md, "AI assistance, with Ephor as an opt-in"):
//
// 1. The instance raises an Ephor hold for `camHoldRequest(job)`. The
//    action is `cam.load`; its arguments are plain strings that name the
//    program's SHA-256, the toolpath's, the machine's and the material, so a
//    reviewer approves those exact bytes on that machine and nothing else.
// 2. A named reviewer decides the hold in Dash (`oversight.decide`). Dash
//    queues the decision; the instance collects it. Dash never talks to the
//    machine or to Ephor.
// 3. The machine-side loader calls `camLoadGate` before it starts the
//    program. The gate fails closed: it refuses unless the program matches
//    the job and passes the machine check, the approval is `approved` for
//    these exact arguments, inside its window, not used before, and the
//    loader's own `verifyApproval` accepts it. After starting, the loader
//    marks `approval.requestId` used, so one approval loads one program once.
//
// Nothing here calls a network, a model or a machine, and nothing here holds
// a credential. Whether an approval really came from the instance's Ephor is
// for `verifyApproval` to decide (a signature or chain check the loader
// owns); without one the gate refuses.
//
// Guide and examples: https://ragbaz.cc/packages/common/cam/approval

import { canonicalJson, sha256Hex, verifyCamJob, JOB_VERSION } from './job.js';

export const CAM_LOAD_ACTION = 'cam.load';
/** How long an approval stays usable after it is decided, at most (24 h, as Dash's commands). */
export const LOAD_WINDOW_MS = 24 * 60 * 60 * 1000;
/** How far in the future a decision time may be (clock skew), before it is refused. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

const HEX64 = /^[0-9a-f]{64}$/;
const text = (s, max) => String(s ?? '').replace(/[^\x20-\x7e]/g, '?').slice(0, max);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (s) => typeof s === 'string' && s.trim().length > 0;

function jobProblems(job) {
  if (!isObject(job) || job.version !== JOB_VERSION) return ['not a ragbaz.cam-job/1 document'];
  const out = [];
  if (!HEX64.test(job.gcode?.sha256 ?? '')) out.push('the job has no program SHA-256');
  if (!HEX64.test(job.toolpathSha256 ?? '')) out.push('the job has no toolpath SHA-256');
  if (!isObject(job.machine)) out.push('the job has no machine');
  if (job.check?.ok !== true) out.push('the job\'s program did not pass the machine check');
  return out;
}

/**
 * The held action for loading a job's program: what the instance asks Ephor
 * to hold and a reviewer decides. Deterministic for a given job, so the gate
 * can recompute it and compare. Throws a TypeError for an unusable job.
 */
export async function camHoldRequest(job) {
  const problems = jobProblems(job);
  if (problems.length) throw new TypeError(problems.join('; '));
  const plan = job.plan ?? {};
  const warnings = (plan.warnings?.length ?? 0) + (job.check.warnings?.length ?? 0);
  const args = [
    `job=${JOB_VERSION}`,
    `gcode.sha256=${job.gcode.sha256}`,
    `toolpath.sha256=${job.toolpathSha256}`,
    `machine.sha256=${await sha256Hex(canonicalJson(job.machine))}`,
    `dialect=${text(job.dialect, 20)}`,
    `material=${text(job.material?.name, 60)} ${Number(job.material?.thicknessMm)} mm`,
    `parts=${Number(plan.parts)}`,
    `pierces=${Number(plan.pierces)}`,
    `warnings=${warnings}`,
  ];
  const minutes = Math.max(1, Math.round(Number(job.check.estimatedSeconds) / 60));
  const summary = text(
    `Load "${text(job.title, 80)}" on the ${job.machine.width} x ${job.machine.height} mm table: `
    + `${plan.parts} parts, ${plan.pierces} pierces, ${(Number(plan.cutLengthMm) / 1000).toFixed(1)} m of cut, about ${minutes} min. `
    + `Program ${job.gcode.sha256.slice(0, 12)}...; ${warnings} warning${warnings === 1 ? '' : 's'} to read.`,
    300,
  );
  return Object.freeze({ action: CAM_LOAD_ACTION, arguments: Object.freeze(args), riskLevel: 'high', summary });
}

/**
 * The loader's check before it starts a program. Never throws; returns every
 * reason it refuses, for the operator to read.
 *
 * `approval` is the decision as the instance received it:
 * {requestId, decision, reviewer, rationale, decidedAt, deadline, action,
 * arguments}, times in Unix milliseconds. `verifyApproval(approval)` and
 * `isConsumed(requestId)` are the loader's own (both may be async); the gate
 * refuses without them.
 */
export async function camLoadGate({ job, gcode, approval, verifyApproval, isConsumed, now = Date.now() } = {}) {
  const reasons = [];
  if (typeof verifyApproval !== 'function') reasons.push('no approval verifier: the loader must check that the approval came from its instance');
  if (typeof isConsumed !== 'function') reasons.push('no record of used approvals: the loader must refuse an approval it has used');
  const problems = jobProblems(job);
  if (problems.length) return { ok: false, reasons: [...reasons, ...problems] };
  const verified = await verifyCamJob(job, gcode);
  reasons.push(...verified.reasons);

  if (!isObject(approval)) return { ok: false, reasons: [...reasons, 'no approval'] };
  const a = approval;
  if (a.decision !== 'approved') reasons.push(`the hold was not approved (${text(a.decision, 20) || 'no decision'})`);
  if (a.action !== CAM_LOAD_ACTION) reasons.push(`the approval is for ${text(a.action, 40) || 'no action'}, not ${CAM_LOAD_ACTION}`);
  const expected = (await camHoldRequest(job)).arguments;
  if (!Array.isArray(a.arguments) || a.arguments.length !== expected.length || a.arguments.some((v, i) => v !== expected[i])) {
    reasons.push('the approval names a different program, machine or material');
  }
  if (!nonEmpty(a.requestId)) reasons.push('the approval has no request id');
  if (!nonEmpty(a.reviewer)) reasons.push('the approval names no reviewer');
  if (!nonEmpty(a.rationale)) reasons.push('the approval gives no reason');
  const timed = Number.isFinite(a.decidedAt) && Number.isFinite(a.deadline);
  if (!timed) reasons.push('the approval has no decision time or deadline');
  else {
    if (a.decidedAt > a.deadline) reasons.push('the approval was decided after its deadline');
    if (a.decidedAt > now + CLOCK_SKEW_MS) reasons.push('the approval is dated in the future');
    if (now > Math.min(a.deadline, a.decidedAt + LOAD_WINDOW_MS)) reasons.push('the approval has expired');
  }
  if (typeof isConsumed === 'function' && nonEmpty(a.requestId)) {
    let used = true;
    try { used = Boolean(await isConsumed(a.requestId)); } catch { /* unknown counts as used */ }
    if (used) reasons.push('the approval has been used, or its use could not be checked');
  }
  // The verifier runs last and only on an otherwise acceptable approval, so a
  // loader's signature check never sees a request the gate would refuse anyway.
  if (!reasons.length) {
    let ok = false;
    try { ok = (await verifyApproval(a)) === true; } catch { ok = false; }
    if (!ok) reasons.push('the approval could not be verified');
  }
  return { ok: reasons.length === 0, reasons, requestId: nonEmpty(a.requestId) ? a.requestId : null };
}
