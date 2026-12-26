import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as skins from '../src/skins.js';

const good = { schema: 'ragbaz.skin.v1', id: 'dusk-ledger', label: 'Dusk ledger', base: 'dark', palette: { bg: '#0e1621', accent: '#f0b666' }, backdrop: { pattern: 'topo', intensity: 0.4 } };

test('the built-in catalogue is all valid ragbaz.skin.v1 data', () => {
  assert.ok(skins.BUILTINS.length >= 3);
  for (const s of skins.BUILTINS) assert.deepEqual(skins.parseSkin(s), s);
  const explorer = skins.BUILTINS.find((s) => s.id === 'explorer');
  assert.equal(explorer.base, 'dark');
  assert.equal(explorer.palette.accent, '#f0b666');
  assert.equal(explorer.backdrop.pattern, skins.BUILTIN_BACKDROP.explorer);
});

test('parseSkin accepts a clean skin and lowercases colours', () => {
  const s = skins.parseSkin({ ...good, palette: { accent: '#F0B666' } });
  assert.equal(s.palette.accent, '#f0b666');
});

test('parseSkin rejects anything off-schema', () => {
  assert.equal(skins.parseSkin(null), null);
  assert.equal(skins.parseSkin({ ...good, schema: 'other' }), null);
  assert.equal(skins.parseSkin({ ...good, id: 'Bad Id!' }), null);
  assert.equal(skins.parseSkin({ ...good, label: '' }), null);
  assert.equal(skins.parseSkin({ ...good, label: 'x'.repeat(61) }), null);
  assert.equal(skins.parseSkin({ ...good, base: 'sepia' }), null);
  assert.equal(skins.parseSkin({ ...good, backdrop: { pattern: 'evil', intensity: 0 } }), null);
  assert.equal(skins.parseSkin({ ...good, palette: { nope: '#fff' } }), null); // unknown key
});

test('a hostile colour value rejects the whole skin', () => {
  assert.equal(skins.parseSkin({ ...good, palette: { accent: 'red;background:url(//x)' } }), null);
  assert.equal(skins.parseSkin({ ...good, palette: { accent: 'url(http://x)' } }), null);
  assert.equal(skins.parseSkin({ ...good, palette: { accent: '#12' } }), null);
});

test('intensity is clamped to [0, 1], default 0.5', () => {
  assert.equal(skins.parseSkin({ ...good, backdrop: { pattern: 'none', intensity: 9 } }).backdrop.intensity, 1);
  assert.equal(skins.parseSkin({ ...good, backdrop: { pattern: 'none', intensity: -3 } }).backdrop.intensity, 0);
  assert.equal(skins.parseSkin({ ...good, backdrop: { pattern: 'none' } }).backdrop.intensity, 0.5);
  assert.equal(skins.parseSkin({ ...good, backdrop: { pattern: 'none', intensity: NaN } }).backdrop.intensity, 0.5);
});

test('an optional document is kept when a safe id, omitted when absent, and rejects when malformed', () => {
  assert.equal('document' in skins.parseSkin(good), false); // absent → not added
  assert.equal(skins.parseSkin({ ...good, document: 'markdoc-ragbaz-sci-tufte' }).document, 'markdoc-ragbaz-sci-tufte');
  assert.equal(skins.parseSkin({ ...good, document: 'Bad Id!' }), null); // not an id
  assert.equal(skins.parseSkin({ ...good, document: 42 }), null); // not a string
  assert.equal(skins.parseSkin({ ...good, document: '../etc/passwd' }), null); // no traversal
  // The document rides along a shared skin, so a piece and its dashboard match.
  const withDoc = { ...good, document: 'heartfulness' };
  assert.deepEqual(skins.decodeSkin(skins.encodeSkin(withDoc)), skins.parseSkin(withDoc));
});

test('encode/decode is a clean round-trip', () => {
  const code = skins.encodeSkin(good);
  assert.match(code, /^[A-Za-z0-9_-]+$/); // base64url, no padding
  assert.deepEqual(skins.decodeSkin(code), skins.parseSkin(good));
});

test('skinFromShare reads a link, a query, or a bare code; null on garbage', () => {
  const code = skins.encodeSkin(good);
  assert.deepEqual(skins.skinFromShare('https://x/settings#skin=' + code), skins.parseSkin(good));
  assert.deepEqual(skins.skinFromShare('?skin=' + code + '&x=1'), skins.parseSkin(good));
  assert.deepEqual(skins.skinFromShare(code), skins.parseSkin(good));
  assert.equal(skins.skinFromShare('not a skin'), null);
  assert.equal(skins.decodeSkin('@@@'), null);
});
