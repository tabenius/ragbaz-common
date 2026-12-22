import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import * as cs from '../src/case-share.js';
import { fromBase64url, toBase64url } from '../src/crypto.js';

const vectorsPath = new URL('../schemas/case-share.v1.vectors.json', import.meta.url);
const vectors = JSON.parse(readFileSync(vectorsPath, 'utf8'));
const text = (bytes) => new TextDecoder().decode(bytes);
const bytes = (value) => new TextEncoder().encode(value);
const now = Math.floor(Date.now() / 1000);

async function person() {
  const sign = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  const box = await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']);
  const raw = async (key) => new Uint8Array(await crypto.subtle.exportKey('raw', key));
  const card = await cs.createCard({ signPublicRaw: await raw(sign.publicKey), signPrivateKey: sign.privateKey, boxPublicRaw: await raw(box.publicKey), createdAt: '2026-12-22T09:00:00Z' });
  return { card, sign: sign.privateKey, box: box.privateKey, boxRaw: await raw(box.publicKey) };
}
async function shareTo(owner, recipient, content = 'Hemligt innehåll', options = {}) {
  const { core, caseKey } = await cs.encryptPackage(bytes(content));
  const described = await cs.describePackage(core);
  const nyckel = await cs.wrapCaseKey(caseKey, core.id, recipient.boxRaw);
  const gift = await cs.createShare({ paket: described.paket, nyckel, senderCard: owner.card, senderPrivateKey: owner.sign, recipientCard: recipient.card, expiresAt: now + 3600, ...options });
  return { gift, core, caseKey, ...described };
}

test('vectors are reproducible from the generator', () => {
  const generated = execFileSync(process.execPath, [new URL('../scripts/case-share-vectors.mjs', import.meta.url).pathname]);
  assert.equal(generated.toString(), readFileSync(vectorsPath, 'utf8'));
});

test('every share vector verifies to its expected outcome', async () => {
  for (const c of vectors.cases) {
    const result = await cs.verifyShare(c.gift, { now: c.now, recipient: c.recipient });
    assert.equal(result.ok ? 'ok' : result.reason, c.expect, c.name);
  }
});

test('the known-answer share opens with the recipient test key', async () => {
  const seed = fromBase64url(vectors.recipient.box_private_seed);
  const pkcs8 = Uint8Array.from([...Buffer.from('302e020100300506032b656e04220420', 'hex'), ...seed]);
  const boxPrivateKey = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'X25519' }, false, ['deriveBits']);
  const { gift, now: at } = vectors.cases[0];
  const opened = await cs.openShare(gift, bytes(vectors.package.stored_text), { card: vectors.recipient.card, boxPrivateKey, now: at });
  assert.equal(text(opened.plaintext), vectors.package.plaintext);
  assert.equal(await cs.cardFingerprint(vectors.recipient.card), vectors.recipient.fingerprint);
});

test('only the named recipient opens a share, and any altered byte is refused', async () => {
  const owner = await person(), ombud = await person(), other = await person();
  const s = await shareTo(owner, ombud);
  assert.equal(text((await cs.openShare(s.gift, s.bytes, { card: ombud.card, boxPrivateKey: ombud.box })).plaintext), 'Hemligt innehåll');
  await assert.rejects(cs.openShare(s.gift, s.bytes, { card: other.card, boxPrivateKey: other.box }), /not_a_recipient/);
  await assert.rejects(cs.openShare(s.gift, s.bytes, { card: ombud.card, boxPrivateKey: other.box }), /decryption_failed/);
  const altered = s.bytes.slice(); altered[80] ^= 1;
  await assert.rejects(cs.openShare(s.gift, altered, { card: ombud.card, boxPrivateKey: ombud.box }), /package_mismatch/);
  await assert.rejects(cs.openShare(s.gift, s.bytes, { card: ombud.card, boxPrivateKey: ombud.box, now: now + 7200 }), /expired/);
  assert.ok(!JSON.stringify(s.gift).includes('Hemligt') && !text(s.bytes).includes('Hemligt'));
});

test('a new version has a new id and key, so an old wrapped key does not open it', async () => {
  const owner = await person(), ombud = await person();
  const first = await shareTo(owner, ombud, 'version 1'), second = await shareTo(owner, ombud, 'version 2');
  assert.notEqual(first.core.id, second.core.id);
  await assert.rejects(cs.decryptPackage(second.core, first.caseKey), /decryption_failed/);
});

test('a share must be wrapped to the key on the card it names', async () => {
  const owner = await person(), ombud = await person(), other = await person();
  const s = await shareTo(owner, ombud);
  await assert.rejects(cs.createShare({ paket: s.paket, nyckel: await cs.wrapCaseKey(s.caseKey, s.core.id, other.boxRaw), senderCard: owner.card, senderPrivateKey: owner.sign, recipientCard: ombud.card, expiresAt: now + 60 }), /not_sealed_to_recipient/);
});

test('a card with a swapped key is refused', async () => {
  const a = await person(), b = await person();
  assert.match(cs.readableFingerprint((await cs.verifyCard(a.card)).fingerprint), /^([0-9a-f]{4} ){9}[0-9a-f]{4}$/);
  for (const card of [{ ...a.card, box: b.card.box }, { ...a.card, sign: b.card.sign }, { ...a.card, namn: 'x' }, { ...a.card, created_at: 'nyss' }, null]) {
    await assert.rejects(cs.verifyCard(card), /invalid_card/);
  }
});

test('a low-order recipient key is refused', async () => {
  await assert.rejects(cs.wrapCaseKey(new Uint8Array(32), crypto.randomUUID(), new Uint8Array(32)), /weak_key/);
});

test('the passphrase entry unlocks the case key and is dropped from stored bytes', async () => {
  const { core, caseKey } = await cs.encryptPackage(bytes('innehåll'));
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey('raw', bytes('syntetisk lösenfras'), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(`${core.schema}\n${core.id}\npassphrase`) }, kek, caseKey));
  const file = { ...core, recipients: [{ type: 'passphrase', kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: cs.toBase64(salt) }, iv: cs.toBase64(iv), wrapped: cs.toBase64(wrapped) }] };
  assert.deepEqual(await cs.unlockCaseKey(file, 'syntetisk lösenfras'), caseKey);
  assert.deepEqual(await cs.unlockCaseKey(file, 'syntetisk lösenfras'.normalize('NFD')), caseKey);
  await assert.rejects(cs.unlockCaseKey(file, 'fel'), /wrong_passphrase/);
  for (const iterations of [1, 599999, 2000001, 6e5 + 0.5]) {
    const [entry] = file.recipients;
    await assert.rejects(cs.unlockCaseKey({ ...file, recipients: [{ ...entry, kdf: { ...entry.kdf, iterations } }] }, 'x'), /unsupported_passphrase_entry/);
  }
  await assert.rejects(cs.unlockCaseKey(core, 'x'), /no_passphrase_entry/);
  assert.ok(!text(cs.packageBytes(file)).includes('passphrase'));
});

test('packages are split into full parts, and oversized or malformed ones are refused', async () => {
  const { core } = await cs.encryptPackage(new Uint8Array(cs.PART_BYTES));
  const { bytes: stored, paket } = await cs.describePackage(core);
  assert.equal(paket.delar.length, 2);
  assert.equal(paket.delar[0].size, cs.PART_BYTES);
  assert.equal(paket.delar[0].size + paket.delar[1].size, stored.length);
  assert.throws(() => cs.packageCore({ ...core, iv: core.iv.slice(0, -1) }), /malformed_package/);
  assert.throws(() => cs.packageCore({ ...core, extra: 1 }), /malformed_package/);
  assert.throws(() => cs.packageCore({ ...core, cipher: 'none' }), /unsupported_package/);
  assert.equal(toBase64url(new Uint8Array(1)), 'AA');
});
