import test from 'node:test';
import assert from 'node:assert/strict';
import { camHoldRequest, camLoadGate, CAM_LOAD_ACTION, LOAD_WINDOW_MS } from '../src/cam/approval.js';
import { createCamJob } from '../src/cam/job.js';
import { planPlasmaCut } from '../src/cam/plasma.js';
import { profile, process, machine } from '../examples/cnc-plasma-workshop/cam/parts.mjs';

const T0 = Date.UTC(2026, 11, 15, 12, 0, 0);
const { job, gcode } = await createCamJob(planPlasmaCut(profile, process), { machine });
const hold = await camHoldRequest(job);
const approval = (over = {}) => ({
  requestId: 'hold-1', decision: 'approved', reviewer: 'reviewer@example.test', rationale: 'Checked the preview and the warnings.',
  decidedAt: T0, deadline: T0 + 60 * 60 * 1000, action: hold.action, arguments: [...hold.arguments], ...over,
});
const used = new Set();
const gate = (over = {}) => camLoadGate({
  job, gcode, approval: approval(over.approval), now: over.now ?? T0 + 60_000,
  verifyApproval: 'verifyApproval' in over ? over.verifyApproval : async () => true,
  isConsumed: 'isConsumed' in over ? over.isConsumed : async (id) => used.has(id),
  ...(over.job ? { job: over.job } : {}), ...(over.gcode !== undefined ? { gcode: over.gcode } : {}),
});

test('the hold names the exact program, toolpath, machine and material', async () => {
  assert.equal(hold.action, CAM_LOAD_ACTION);
  assert.equal(hold.riskLevel, 'high');
  assert.equal(hold.arguments[1], `gcode.sha256=${job.gcode.sha256}`);
  assert.equal(hold.arguments[2], `toolpath.sha256=${job.toolpathSha256}`);
  assert.match(hold.arguments[3], /^machine\.sha256=[0-9a-f]{64}$/);
  assert.equal(hold.arguments[5], 'material=S235 steel 6 mm');
  assert.ok(hold.arguments.every((s) => typeof s === 'string' && /^[\x20-\x7e]+$/.test(s)));
  assert.match(hold.summary, /^Load "Plasma table parts, sheet 1" on the 1250 x 1250 mm table: 12 parts, 32 pierces/);
  assert.ok(Object.isFrozen(hold) && Object.isFrozen(hold.arguments));
  assert.deepEqual(await camHoldRequest(job), hold, 'deterministic');
  const other = await camHoldRequest({ ...job, machine: { ...job.machine, zMax: 80 } });
  assert.notEqual(other.arguments[3], hold.arguments[3], 'another machine is another hold');
  await assert.rejects(camHoldRequest({ ...job, check: { ...job.check, ok: false } }), /did not pass/);
  await assert.rejects(camHoldRequest({ version: 'x' }), /not a ragbaz.cam-job\/1/);
});

test('an approved, unexpired, unused, verified approval for these bytes lets the program load', async () => {
  const r = await gate();
  assert.deepEqual(r, { ok: true, reasons: [], requestId: 'hold-1' });
});

test('different bytes, machine or arguments are refused', async () => {
  let r = await gate({ gcode: gcode.replace('G0 X0 Y0', 'G0 X5 Y0') });
  assert.equal(r.ok, false);
  assert.ok(r.reasons.some((m) => /SHA-256 differs/.test(m)));
  r = await gate({ approval: { arguments: hold.arguments.map((s) => s.replace(/^gcode\.sha256=.*/, `gcode.sha256=${'0'.repeat(64)}`)) } });
  assert.deepEqual(r.reasons, ['the approval names a different program, machine or material']);
  r = await gate({ job: { ...job, machine: { ...job.machine, zMax: 80 } } });
  assert.ok(r.reasons.includes('the approval names a different program, machine or material'));
  r = await gate({ approval: { action: 'shell.exec' } });
  assert.deepEqual(r.reasons, ['the approval is for shell.exec, not cam.load']);
});

test('denied, timed-out, expired, future-dated and incomplete approvals are refused', async () => {
  assert.deepEqual((await gate({ approval: { decision: 'denied' } })).reasons, ['the hold was not approved (denied)']);
  assert.deepEqual((await gate({ approval: { decision: 'timeout' } })).reasons, ['the hold was not approved (timeout)']);
  assert.deepEqual((await gate({ now: T0 + 60 * 60 * 1000 + 1 })).reasons, ['the approval has expired'], 'past the hold deadline');
  const longDeadline = { deadline: T0 + 3 * LOAD_WINDOW_MS };
  assert.equal((await gate({ approval: longDeadline, now: T0 + LOAD_WINDOW_MS - 1 })).ok, true);
  assert.deepEqual((await gate({ approval: longDeadline, now: T0 + LOAD_WINDOW_MS + 1 })).reasons, ['the approval has expired'], 'past 24 h');
  assert.deepEqual((await gate({ approval: { decidedAt: T0 + 2 * 60 * 60 * 1000, deadline: T0 + 3 * 60 * 60 * 1000 } })).reasons, ['the approval is dated in the future']);
  assert.deepEqual((await gate({ approval: { decidedAt: T0 + 2 * 60 * 60 * 1000 } })).reasons.sort(), ['the approval is dated in the future', 'the approval was decided after its deadline'].sort());
  const r = await gate({ approval: { reviewer: ' ', rationale: '', requestId: '', deadline: undefined } });
  assert.deepEqual(r.reasons, ['the approval has no request id', 'the approval names no reviewer', 'the approval gives no reason', 'the approval has no decision time or deadline']);
  assert.equal(r.requestId, null);
});

test('the gate fails closed without a verifier or a record of used approvals, and on their errors', async () => {
  let r = await gate({ verifyApproval: undefined });
  assert.deepEqual(r.reasons, ['no approval verifier: the loader must check that the approval came from its instance']);
  r = await gate({ isConsumed: undefined });
  assert.deepEqual(r.reasons, ['no record of used approvals: the loader must refuse an approval it has used']);
  assert.deepEqual((await gate({ verifyApproval: async () => false })).reasons, ['the approval could not be verified']);
  assert.deepEqual((await gate({ verifyApproval: async () => 'yes' })).reasons, ['the approval could not be verified'], 'only true counts');
  assert.deepEqual((await gate({ verifyApproval: async () => { throw new Error('bad signature'); } })).reasons, ['the approval could not be verified']);
  assert.deepEqual((await gate({ isConsumed: async () => { throw new Error('db down'); } })).reasons, ['the approval has been used, or its use could not be checked']);
  used.add('hold-1');
  try {
    assert.deepEqual((await gate()).reasons, ['the approval has been used, or its use could not be checked']);
  } finally { used.delete('hold-1'); }
});

test('the verifier only sees approvals the gate would otherwise accept', async () => {
  let calls = 0;
  const verifyApproval = async () => { calls++; return true; };
  await gate({ verifyApproval, approval: { decision: 'denied' } });
  await gate({ verifyApproval, gcode: 'G0 X0' });
  assert.equal(calls, 0);
  assert.equal((await gate({ verifyApproval })).ok, true);
  assert.equal(calls, 1);
  const r = await camLoadGate({});
  assert.equal(r.ok, false);
  assert.ok(r.reasons.includes('not a ragbaz.cam-job/1 document'));
});
