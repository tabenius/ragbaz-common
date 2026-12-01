import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeOciInspection, previewOciImport } from '../src/content/oci-inspection.js';

const digest = (letter) => 'sha256:' + letter.repeat(64);
const artifact = () => ({
  digest: digest('a'), artifactType: 'application/vnd.ragbaz.workspace-handoff.v1+json',
  subjectStatus: 'none', referrers: [], layers: [],
  integrity: 'verified', signature: 'not-verified', identity: 'not-verified',
  trust: 'not-assessed', publication: 'not-authorized'
});
test('OCI report remains read-only metadata', () => {
  const report = {schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [artifact()]};
  const summary = summarizeOciInspection(report);
  assert.equal(summary.artifacts[0].integrity, 'reported-verified');
  assert.equal(summary.artifacts[0].publication, 'not-authorized');
  assert.equal('layers' in summary.artifacts[0], false);
  assert.ok(Object.isFrozen(summary.artifacts[0]));
});
test('rejects reports that claim publication or signature verification', () => {
  for (const field of ['signature', 'publication']) {
    const item = artifact();
    item[field] = 'verified';
    assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]}));
  }
});
test('rejects duplicate digests', () => {
  assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [artifact(), artifact()]}));
});

test('importer preview disables all mutating actions', () => {
  const preview = previewOciImport({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [artifact()]});
  assert.equal(preview.mode, 'inspection-only');
  assert.equal(preview.actions.inspectMetadata, true);
  for (const [name, enabled] of Object.entries(preview.actions)) {
    if (name !== 'inspectMetadata') assert.equal(enabled, false, name);
  }
  assert.ok(preview.artifacts[0].warnings.some((w) => w.includes('authorization')));
});
test('unresolved subjects appear as explicit importer warnings', () => {
  const item = artifact();
  item.subjectStatus = 'unresolved';
  item.subject = {digest: digest('b')};
  const preview = previewOciImport({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]});
  assert.ok(preview.artifacts[0].warnings.some((w) => w.includes('not present')));
});

test('subject and referrer digests survive read-only preview', () => {
  const item = artifact();
  item.subject = {digest: digest('b')};
  item.referrers = [];
  item.subjectStatus = 'unresolved';
  const preview = previewOciImport({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]});
  assert.equal(preview.artifacts[0].subjectDigest, digest('b'));
  assert.deepEqual(preview.artifacts[0].referrerDigests, []);
  assert.ok(Object.isFrozen(preview.artifacts[0].referrerDigests));
});
test('rejects malformed subject digests', () => {
  const item = artifact();
  item.subject = {digest: 'sha256:../../unsafe'};
  assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]}));
});

test('rejects forged or inconsistent local referrer associations', () => {
  const base = artifact();
  const child = {...artifact(), digest: digest('b'), subject: {digest: base.digest}, subjectStatus: 'verified-local-association'};
  assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [base, child]}), /reciprocal referrer/);
  base.referrers = [child.digest];
  const summary = summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [base, child]});
  assert.equal(summary.artifacts[0].referrerCount, 1);
});

test('rejects duplicate referrers in a report', () => {
  const base = artifact();
  base.referrers = [digest('b'), digest('b')];
  assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [base]}));
});
test('rejects cyclic subject graphs even when reciprocal links agree', () => {
  const a = artifact();
  const b = {...artifact(), digest: digest('b')};
  a.subject = {digest: b.digest};
  b.subject = {digest: a.digest};
  a.subjectStatus = b.subjectStatus = 'verified-local-association';
  a.referrers = [b.digest];
  b.referrers = [a.digest];
  assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [a, b]}), /Cyclic/);
});

test('rejects invalid layer descriptors instead of trusting report metadata', () => {
  for (const layers of [[null], [{}], [{digest: 'sha256:bad', size: 1}], [{digest: digest('c'), size: -1}], [{digest: digest('c'), size: 1.5}]]) {
    const item = artifact();
    item.layers = layers;
    assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]}));
  }
});
test('oversized artifact type is not rendered into preview', () => {
  const item = artifact();
  item.artifactType = 'x'.repeat(100000);
  const preview = previewOciImport({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]});
  assert.equal(preview.artifacts[0].displayName, 'Unspecified OCI artifact');
});

test('rejects non-string digests without invoking attacker-controlled coercion', () => {
  const malicious = {toString() {throw new Error('coercion must not run');}};
  for (const field of ['digest', 'subject', 'layer']) {
    const item = artifact();
    if (field === 'digest') item.digest = malicious;
    if (field === 'subject') {item.subject = {digest: malicious}; item.subjectStatus = 'unresolved';}
    if (field === 'layer') item.layers = [{digest: malicious, size: 1}];
    assert.throws(() => summarizeOciInspection({schemaVersion: 'ragbaz.oci-inspection/v1', artifacts: [item]}), /Invalid or unsupported/);
  }
});
