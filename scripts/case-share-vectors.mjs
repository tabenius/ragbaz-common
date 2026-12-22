// Regenerate schemas/case-share.v1.vectors.json deterministically.
//
//   node scripts/case-share-vectors.mjs > schemas/case-share.v1.vectors.json
//
// All keys are public test keys (RFC 8032 7.1, RFC 7748 6.1 and a repeated byte) and the case
// is synthetic: never use them for a real case.
import { canonicalJson, signGift } from '../src/gift-signature.js';
import * as cs from '../src/case-share.js';
import { fromBase64url, toBase64url } from '../src/crypto.js';

const hex = (h) => Uint8Array.from(h.match(/../g), (b) => parseInt(b, 16));
const pkcs8 = (oid, seed) => new Uint8Array([...hex('302e020100300506032b65'), oid, ...hex('04220420'), ...hex(seed)]);
async function signer(seed, pub) {
  return { privateKey: await crypto.subtle.importKey('pkcs8', pkcs8(0x70, seed), { name: 'Ed25519' }, false, ['sign']), raw: hex(pub) };
}
async function box(seed) {
  const privateKey = await crypto.subtle.importKey('pkcs8', pkcs8(0x6e, seed), { name: 'X25519' }, true, ['deriveBits']);
  const raw = fromBase64url((await crypto.subtle.exportKey('jwk', privateKey)).x);
  return { privateKey, publicKey: await crypto.subtle.importKey('raw', raw, { name: 'X25519' }, true, []), raw };
}
const ownerSign = await signer('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
const ombudSign = await signer('4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb', '3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c');
const OMBUD_BOX = '5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb';
const ombudBox = await box(OMBUD_BOX);
const ephemeral = await box('40'.repeat(32));

const NOW = 1798000000;
const id = '11111111-2222-4333-8444-555555555555';
const caseKey = Uint8Array.from({ length: 32 }, (_, i) => i);
const plaintext = JSON.stringify({ schema: 'ragbaz.arendepaket/v1', title: 'Syntetiskt ärende åäö' });
const { core } = await cs.encryptPackage(new TextEncoder().encode(plaintext), { id, caseKey, iv: hex('000102030405060708090a0b') });
const { bytes, paket } = await cs.describePackage(core);
const nyckel = await cs.wrapCaseKey(caseKey, id, ombudBox.raw, { ephemeral, iv: hex('0c0d0e0f1011121314151617') });
const cardOf = (sign, boxRaw) => cs.createCard({ signPublicRaw: sign.raw, signPrivateKey: sign.privateKey, boxPublicRaw: boxRaw, createdAt: '2026-12-22T09:00:00Z' });
const ownerCard = await cardOf(ownerSign, ephemeral.raw), recipientCard = await cardOf(ombudSign, ombudBox.raw);
const base = { id: '99999999-8888-4777-8666-555555555555', paket, nyckel, behorighet: 'foresla', senderCard: ownerCard, senderPrivateKey: ownerSign.privateKey, recipientCard, issuedAt: NOW - 60, expiresAt: NOW + 86400 };
const gift = await cs.createShare(base);

// Correctly signed, but the signed text breaks the share contract.
const share = JSON.parse(gift.artifact.text);
const resign = async (change) => {
  const { signature: _s, ...unsigned } = structuredClone(gift);
  change(unsigned);
  return signGift(unsigned, ownerSign.privateKey);
};
const withShare = (change) => resign((g) => { const s = structuredClone(share); change(s); g.artifact.text = canonicalJson(s); });
const cases = [
  { name: 'valid share', gift, expect: 'ok' },
  { name: 'valid comment answering a share', gift: await withShare((s) => { s.innehall = 'kommentar'; s.svar_pa = id; s.behorighet = 'lasa'; }), expect: 'ok' },
  { name: 'expired', gift, now: NOW + 86400, expect: 'expired' },
  { name: 'another recipient', gift, recipient: ownerCard.sign, expect: 'not_a_recipient' },
  { name: 'permission raised after signing', gift: { ...gift, artifact: { text: gift.artifact.text.replace('foresla', 'lasa') } }, expect: 'bad_signature' },
  { name: 'unknown permission', gift: await withShare((s) => { s.behorighet = 'andra'; }), expect: 'malformed_share' },
  { name: 'unknown member', gift: await withShare((s) => { s.extra = true; }), expect: 'malformed_share' },
  { name: 'comment that answers nothing', gift: await withShare((s) => { s.innehall = 'kommentar'; s.behorighet = 'lasa'; }), expect: 'malformed_share' },
  { name: 'answer that grants a permission', gift: await withShare((s) => { s.svar_pa = id; }), expect: 'malformed_share' },
  { name: 'passphrase entry in a share', gift: await withShare((s) => { s.nyckel.type = 'passphrase'; }), expect: 'malformed_share' },
  { name: 'parts do not add up', gift: await withShare((s) => { s.paket.size += 1; }), expect: 'malformed_share' },
  { name: 'short part before the last', gift: await withShare((s) => { s.paket.delar = [s.paket.delar[0], s.paket.delar[0]]; s.paket.size *= 2; }), expect: 'malformed_share' },
  { name: 'non-canonical text', gift: await resign((g) => { g.artifact.text = JSON.stringify(share, null, 1); }), expect: 'malformed_share' },
  { name: 'duplicate member', gift: await resign((g) => { g.artifact.text = g.artifact.text.replace('{"behorighet":"foresla"', '{"behorighet":"lasa","behorighet":"foresla"'); }), expect: 'malformed_share' },
  { name: 'non-canonical base64 in the wrapped key', gift: await withShare((s) => { s.nyckel.epk = s.nyckel.epk.slice(0, -2) + String.fromCharCode(s.nyckel.epk.charCodeAt(42) + 1) + '='; }), expect: 'malformed_share' },
  { name: 'subject that describes the case', gift: await resign((g) => { g.subject = 'Personakt'; }), expect: 'malformed_share' },
  { name: 'two recipients', gift: await resign((g) => { g.recipient_public_keys.push(ownerCard.sign); }), expect: 'malformed_share' },
].map((c) => ({ now: NOW, recipient: recipientCard.sign, ...c }));

process.stdout.write(`${JSON.stringify({
  schema: 'ragbaz.case-share-vectors/v1',
  notice: 'Public test keys (RFC 8032, RFC 7748) and a synthetic case. Never use for a real case.',
  owner_card: ownerCard,
  recipient: { card: recipientCard, fingerprint: await cs.cardFingerprint(recipientCard), box_private_seed: toBase64url(hex(OMBUD_BOX)) },
  package: { stored_text: new TextDecoder().decode(bytes), paket, plaintext, case_key_hex: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f' },
  cases,
}, null, 2)}\n`);
