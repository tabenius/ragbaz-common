// Case shares: give one named recipient (for example a legal representative)
// access to one encrypted case. Specification: docs/CASE-SHARE.md. Shared
// vectors: schemas/case-share.v1.vectors.json (rebsync_core::case_share checks
// the same file).
//
// - The case itself is a `ragbaz.arendepaket-krypterat/v1` package, encrypted
//   on the owner's device by Pieces with a random key per version.
// - The case key is wrapped to the recipient's X25519 key.
// - A gift envelope (`ed25519-jcs-v1`) signed by the owner binds the package
//   digest, the wrapped key, the permission and the expiry together.
//
// Storage and transport see ciphertext only. Nothing here grants access by
// itself: the delivering service still checks account, revocation and expiry.

import { fromBase64url, randomBytes, toBase64url } from './crypto.js';
import { FORMAT, KEY_FORMAT, canonicalJson, signGift, verifyGift } from './gift-signature.js';

export const PACKAGE_SCHEMA = 'ragbaz.arendepaket-krypterat/v1';
export const CARD_SCHEMA = 'ragbaz.arendenyckelkort/v1';
export const SHARE_SCHEMA = 'ragbaz.arendedelning/v1';
export const COMMENT_SCHEMA = 'ragbaz.arendekommentar/v1';
export const CARD_DOMAIN = 'ragbaz.arendenyckelkort.v1\n';
/** What the recipient may send back. Never a right to change the owner's case. */
export const PERMISSIONS = Object.freeze(['lasa', 'kommentera', 'foresla']);
export const CONTENTS = Object.freeze(['arendepaket', 'kommentar']);
/** The gift subject is visible to storage operators, so it says nothing about the case. */
export const SUBJECT = 'Delat ärende';
export const PART_BYTES = 256 * 1024;
export const MAX_PARTS = 128;
export const MAX_PACKAGE_BYTES = PART_BYTES * MAX_PARTS;
/** Fewer iterations are refused as weak, more than this as a way to hang the reader. */
export const PBKDF2_ITERATIONS = 600000;
export const MAX_PBKDF2_ITERATIONS = 2000000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const utf8 = (text) => new TextEncoder().encode(text);
const fail = (reason) => { throw new Error(reason); };
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const exact = (v, keys) => isObject(v) && Object.keys(v).sort().join() === [...keys].sort().join();

export async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- encodings -------------------------------------------------------------
// The package uses canonical padded base64 (as Pieces' key backups do); keys in
// cards and gifts use canonical unpadded base64url.

export function toBase64(bytes) {
  const text = toBase64url(bytes).replace(/-/g, '+').replace(/_/g, '/');
  return text + '='.repeat((4 - (text.length % 4)) % 4);
}
function fromBase64(text, length) {
  if (typeof text !== 'string' || text.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (length !== undefined && bytes.length !== length) return null;
  // Unused bits must be zero: one spelling per byte string. Only the tail can differ.
  return toBase64(bytes.subarray(bytes.length - (bytes.length % 3 || 3))) === text.slice(-4) || !bytes.length ? bytes : null;
}
function fromUrl(text, length) {
  if (typeof text !== 'string') return null;
  try {
    const bytes = fromBase64url(text);
    return bytes.length === length && toBase64url(bytes) === text ? bytes : null;
  } catch { return null; }
}

// ---- the encrypted package -------------------------------------------------

/** Check the package's shape and return its immutable core, without recipients. */
export function packageCore(value) {
  if (!isObject(value) || !exact(value, ['schema', 'id', 'cipher', 'iv', 'ciphertext', ...('recipients' in value ? ['recipients'] : [])])) fail('malformed_package');
  const { schema, id, cipher, iv, ciphertext } = value;
  if (schema !== PACKAGE_SCHEMA || cipher !== 'AES-256-GCM') fail('unsupported_package');
  if (typeof id !== 'string' || !UUID.test(id) || !fromBase64(iv, 12)) fail('malformed_package');
  const bytes = fromBase64(ciphertext);
  if (!bytes || bytes.length < 17) fail('malformed_package');
  return { cipher, ciphertext, id, iv, schema };
}

/** The exact stored bytes: canonical JSON of the core. Their SHA-256 names the package. */
export function packageBytes(value) {
  const bytes = utf8(canonicalJson(packageCore(value)));
  if (bytes.length > MAX_PACKAGE_BYTES) fail('package_too_large');
  return bytes;
}

/** Digest, size and transport parts of a package's stored bytes. */
export async function describePackage(value) {
  const bytes = packageBytes(value);
  const delar = [];
  for (let at = 0; at < bytes.length; at += PART_BYTES) {
    const part = bytes.subarray(at, at + PART_BYTES);
    delar.push({ sha256: await sha256Hex(part), size: part.length });
  }
  return { bytes, paket: { delar, id: value.id, schema: PACKAGE_SCHEMA, sha256: await sha256Hex(bytes), size: bytes.length } };
}

const contentAad = (id) => utf8(`${PACKAGE_SCHEMA}\n${id}\ncontent`);
const aesKey = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

/** Encrypt bytes with a fresh id and key. A key or id is never used for a second version. */
export async function encryptPackage(plaintext, { id = crypto.randomUUID(), caseKey = randomBytes(32), iv = randomBytes(12) } = {}) {
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: contentAad(id) }, await aesKey(caseKey, 'encrypt'), plaintext));
  return { core: packageCore({ schema: PACKAGE_SCHEMA, id, cipher: 'AES-256-GCM', iv: toBase64(iv), ciphertext: toBase64(ciphertext) }), caseKey };
}

export async function decryptPackage(value, caseKey) {
  const core = packageCore(value);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(core.iv, 12), additionalData: contentAad(core.id) },
      await aesKey(caseKey, 'decrypt'), fromBase64(core.ciphertext)));
  } catch { return fail('decryption_failed'); }
}

/** Recover the case key from the owner's passphrase entry. The content stays encrypted. */
export async function unlockCaseKey(value, passphrase) {
  const { id } = packageCore(value);
  const entry = Array.isArray(value.recipients) ? value.recipients.find((r) => r?.type === 'passphrase') : null;
  if (!exact(entry, ['type', 'kdf', 'iv', 'wrapped']) || !exact(entry.kdf, ['name', 'hash', 'iterations', 'salt'])) fail('no_passphrase_entry');
  const { kdf } = entry;
  const salt = fromBase64(kdf.salt, 16), iv = fromBase64(entry.iv, 12), wrapped = fromBase64(entry.wrapped, 48);
  if (kdf.name !== 'PBKDF2' || kdf.hash !== 'SHA-256' || !Number.isSafeInteger(kdf.iterations)
    || kdf.iterations < PBKDF2_ITERATIONS || kdf.iterations > MAX_PBKDF2_ITERATIONS || !salt || !iv || !wrapped) fail('unsupported_passphrase_entry');
  // NFC, as Pieces does: "ö" typed on another keyboard must be the same passphrase.
  const material = await crypto.subtle.importKey('raw', utf8(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  const kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: kdf.iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8(`${PACKAGE_SCHEMA}\n${id}\npassphrase`) }, kek, wrapped));
  } catch { return fail('wrong_passphrase'); }
}

// ---- wrapping the case key -------------------------------------------------

async function keyEncryptionKey(privateKey, publicRaw, id, epk, recipient, use) {
  const peer = await crypto.subtle.importKey('raw', publicRaw, { name: 'X25519' }, false, []);
  let shared;
  try { shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: peer }, privateKey, 256)); } catch { fail('weak_key'); }
  if (shared.every((b) => b === 0)) fail('weak_key');
  const ikm = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: utf8(id), info: utf8(`${PACKAGE_SCHEMA}\nx25519\n${epk}\n${recipient}`) },
    ikm, { name: 'AES-GCM', length: 256 }, false, [use]);
}
const wrapAad = (id) => utf8(`${PACKAGE_SCHEMA}\n${id}\nx25519`);

/** Wrap a case key to a raw X25519 public key. `ephemeral` and `iv` are for test vectors only. */
export async function wrapCaseKey(caseKey, id, recipientRaw, { ephemeral, iv = randomBytes(12) } = {}) {
  const pair = ephemeral ?? await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']);
  const epk = toBase64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
  const recipient = toBase64(recipientRaw);
  const kek = await keyEncryptionKey(pair.privateKey, recipientRaw, id, epk, recipient, 'encrypt');
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: wrapAad(id) }, kek, caseKey));
  return { epk, iv: toBase64(iv), recipient, type: 'x25519', wrapped: toBase64(wrapped) };
}

export async function unwrapCaseKey(entry, id, privateKey) {
  if (!validWrap(entry)) fail('malformed_share');
  const kek = await keyEncryptionKey(privateKey, fromBase64(entry.epk, 32), id, entry.epk, entry.recipient, 'decrypt');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(entry.iv, 12), additionalData: wrapAad(id) }, kek, fromBase64(entry.wrapped, 48)));
  } catch { return fail('decryption_failed'); }
}
const validWrap = (e) => exact(e, ['type', 'recipient', 'epk', 'iv', 'wrapped']) && e.type === 'x25519'
  && Boolean(fromBase64(e.recipient, 32) && fromBase64(e.epk, 32) && fromBase64(e.iv, 12) && fromBase64(e.wrapped, 48));

// ---- key cards -------------------------------------------------------------

/**
 * A key card is what a person hands over out of band: an Ed25519 signing key
 * and an X25519 key, bound by a signature of the former. It names nobody. Who
 * holds it is established by comparing the fingerprint, never by the card.
 */
export async function createCard({ signPublicRaw, signPrivateKey, boxPublicRaw, createdAt }) {
  const unsigned = { box: { format: 'x25519', value: toBase64url(boxPublicRaw) }, created_at: createdAt, schema: CARD_SCHEMA,
    sign: { format: KEY_FORMAT, value: toBase64url(signPublicRaw) } };
  const signature = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, signPrivateKey, utf8(CARD_DOMAIN + canonicalJson(unsigned))));
  return { ...unsigned, signature: { format: FORMAT, value: toBase64url(signature) } };
}

/** Verify a card. Returns its raw keys and fingerprint, or throws `invalid_card`. */
export async function verifyCard(card) {
  if (!exact(card, ['schema', 'sign', 'box', 'created_at', 'signature']) || card.schema !== CARD_SCHEMA) fail('invalid_card');
  if (typeof card.created_at !== 'string' || !TIME.test(card.created_at)) fail('invalid_card');
  if (!exact(card.sign, ['format', 'value']) || card.sign.format !== KEY_FORMAT) fail('invalid_card');
  if (!exact(card.box, ['format', 'value']) || card.box.format !== 'x25519') fail('invalid_card');
  if (!exact(card.signature, ['format', 'value']) || card.signature.format !== FORMAT) fail('invalid_card');
  const signRaw = fromUrl(card.sign.value, 32), boxRaw = fromUrl(card.box.value, 32), signature = fromUrl(card.signature.value, 64);
  if (!signRaw || !boxRaw || !signature) fail('invalid_card');
  const { signature: _omit, ...unsigned } = card;
  let valid = false;
  try {
    const key = await crypto.subtle.importKey('raw', signRaw, { name: 'Ed25519' }, false, ['verify']);
    valid = await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, utf8(CARD_DOMAIN + canonicalJson(unsigned)));
  } catch { /* refused below */ }
  if (!valid) fail('invalid_card');
  return { signRaw, boxRaw, fingerprint: await cardFingerprint(card) };
}

/** SHA-256 over both public keys, so neither can be swapped behind a compared fingerprint. */
export const cardFingerprint = (card) => sha256Hex(utf8(canonicalJson({ box: card.box, sign: card.sign })));
/** What two people compare: the first 160 bits in groups of four. */
export const readableFingerprint = (fingerprint) => fingerprint.slice(0, 40).match(/.{4}/g).join(' ');

// ---- shares ----------------------------------------------------------------

const isoSeconds = (seconds) => new Date(seconds * 1000).toISOString().replace('.000Z', 'Z');

/**
 * Sign a share of one package to one recipient. One gift per recipient keeps
 * recipient lists private and lets each be revoked alone.
 */
export async function createShare({ id = crypto.randomUUID(), paket, nyckel, behorighet = 'lasa', innehall = 'arendepaket', svarPa = null,
  senderCard, senderPrivateKey, recipientCard, issuedAt = Math.floor(Date.now() / 1000), expiresAt }) {
  const recipient = await verifyCard(recipientCard);
  if (nyckel.recipient !== toBase64(recipient.boxRaw)) fail('not_sealed_to_recipient');
  const text = canonicalJson({ behorighet, innehall, nyckel, paket, schema: SHARE_SCHEMA, svar_pa: svarPa });
  parseShareText(text);
  return signGift({
    id, subject: SUBJECT, sender_public_key: senderCard.sign, recipient_public_keys: [recipientCard.sign],
    artifact: { text }, delivery_policy: { allowed_transports: ['rbq', 'app'], email_content: 'notification_only' },
    issued_at: isoSeconds(issuedAt), expires_at: isoSeconds(expiresAt),
  }, senderPrivateKey);
}

/** Strictly parse a share's signed text; throws `malformed_share`. */
export function parseShareText(text) {
  let share;
  try { share = JSON.parse(text); } catch { fail('malformed_share'); }
  if (!exact(share, ['schema', 'paket', 'nyckel', 'behorighet', 'innehall', 'svar_pa']) || share.schema !== SHARE_SCHEMA) fail('malformed_share');
  // Only the canonical spelling: parsers must not disagree on what was signed.
  let canonical;
  try { canonical = canonicalJson(share); } catch { fail('malformed_share'); }
  if (canonical !== text) fail('malformed_share');
  if (!PERMISSIONS.includes(share.behorighet) || !CONTENTS.includes(share.innehall)) fail('malformed_share');
  if (share.svar_pa !== null && !(typeof share.svar_pa === 'string' && UUID.test(share.svar_pa))) fail('malformed_share');
  // A comment only exists as an answer, and an answer grants nothing further.
  if (share.innehall === 'kommentar' && share.svar_pa === null) fail('malformed_share');
  if (share.svar_pa !== null && share.behorighet !== 'lasa') fail('malformed_share');
  if (!validWrap(share.nyckel)) fail('malformed_share');
  const { paket } = share;
  if (!exact(paket, ['schema', 'id', 'sha256', 'size', 'delar']) || paket.schema !== PACKAGE_SCHEMA) fail('malformed_share');
  if (typeof paket.id !== 'string' || !UUID.test(paket.id) || typeof paket.sha256 !== 'string' || !HEX64.test(paket.sha256)) fail('malformed_share');
  if (!Array.isArray(paket.delar) || paket.delar.length < 1 || paket.delar.length > MAX_PARTS) fail('malformed_share');
  let size = 0;
  paket.delar.forEach((part, i) => {
    if (!exact(part, ['sha256', 'size']) || typeof part.sha256 !== 'string' || !HEX64.test(part.sha256)) fail('malformed_share');
    const last = i === paket.delar.length - 1;
    if (!Number.isSafeInteger(part.size) || part.size < 1 || part.size > PART_BYTES || (!last && part.size !== PART_BYTES)) fail('malformed_share');
    size += part.size;
  });
  if (size !== paket.size) fail('malformed_share');
  return share;
}

/**
 * Verify a share. Returns `{ ok: true, share }` or `{ ok: false, reason }`,
 * where the reason is a gift-signature code or `malformed_share`.
 * `recipient` is the verifying party's `{format, value}` signing key.
 */
export async function verifyShare(gift, { now, recipient } = {}) {
  const result = await verifyGift(gift, { now, recipient });
  if (!result.ok) return result;
  if (typeof gift.id !== 'string' || !UUID.test(gift.id) || gift.subject !== SUBJECT || gift.recipient_public_keys.length !== 1
    || !exact(gift.artifact, ['text']) || typeof gift.artifact.text !== 'string' || 'invitation' in gift) return { ok: false, reason: 'malformed_share' };
  try { return { ok: true, share: parseShareText(gift.artifact.text) }; } catch { return { ok: false, reason: 'malformed_share' }; }
}

/** Check stored bytes against the signed description and return the package core. */
export async function checkPackage(bytes, paket) {
  if (bytes.length !== paket.size || await sha256Hex(bytes) !== paket.sha256) fail('package_mismatch');
  let core;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    core = packageCore(JSON.parse(text));
    if (canonicalJson(core) !== text) fail('package_mismatch');
  } catch { fail('package_mismatch'); }
  if (core.id !== paket.id) fail('package_mismatch');
  return core;
}

/** Verify a share, then open it with the recipient's X25519 private key. */
export async function openShare(gift, bytes, { card, boxPrivateKey, now }) {
  const verified = await verifyShare(gift, { now, recipient: card.sign });
  if (!verified.ok) fail(verified.reason);
  const { share } = verified;
  if (share.nyckel.recipient !== toBase64(fromUrl(card.box.value, 32))) fail('not_sealed_to_recipient');
  const core = await checkPackage(bytes, share.paket);
  const caseKey = await unwrapCaseKey(share.nyckel, core.id, boxPrivateKey);
  try { return { share, plaintext: await decryptPackage(core, caseKey) }; } finally { caseKey.fill(0); }
}
