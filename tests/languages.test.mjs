import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/languages.js';

test('one list: Swedish, the national minority languages and the large world languages, grouped', () => {
  const codes = L.LANGUAGES.map(l => l.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(codes[0], 'sv');
  for (const c of ['fi', 'yi', 'fit', 'rom', 'se', 'smj', 'sma']) assert.equal(L.languageOf(c).group, 'minority', c);
  for (const c of ['en', 'fr', 'zh', 'ru', 'es', 'de']) assert.equal(L.languageOf(c).group, 'world', c);
  for (const l of L.LANGUAGES) {
    assert.ok(L.GROUPS.some(g => g.id === l.group), l.code);
    assert.ok(['ltr', 'rtl'].includes(l.dir));
    for (const f of l.fallback) assert.ok(L.languageOf(f), `${l.code} falls back to a listed language`);
  }
  assert.deepEqual(L.LANGUAGES.filter(l => l.dir === 'rtl').map(l => l.code).sort(), ['ar', 'ckb', 'fa', 'prs', 'ps', 'yi']);
});

test('browser tags map to listed codes and nothing else', () => {
  assert.equal(L.normalizeLanguage('sv-SE'), 'sv');
  assert.equal(L.normalizeLanguage('fi-FI'), 'fi');
  assert.equal(L.normalizeLanguage('sme'), 'se');
  assert.equal(L.normalizeLanguage('hr'), 'bs');
  assert.equal(L.normalizeLanguage('zh-CN'), 'zh');
  assert.equal(L.normalizeLanguage('zh-TW'), null, 'traditional Chinese is not simplified Chinese');
  assert.equal(L.normalizeLanguage('nb'), null);
  for (const bad of ['', 'x', '../sv', 'sv;drop', 'a'.repeat(40), null, 7]) assert.equal(L.normalizeLanguage(bad), null);
});

test('an explicit choice wins over the browser; the browser only picks languages with texts', () => {
  const available = ['sv', 'en', 'fi'];
  assert.deepEqual(L.chooseLanguage({ url: 'https://dash.ragbaz.cc/?lang=fi', stored: 'en', browser: ['sv'], available }), { code: 'fi', source: 'url' });
  assert.deepEqual(L.chooseLanguage({ stored: 'se', browser: ['sv'], available }), { code: 'se', source: 'stored' });
  assert.deepEqual(L.chooseLanguage({ browser: ['de-DE', 'sv-SE'], available }), { code: 'sv', source: 'browser' });
  assert.deepEqual(L.chooseLanguage({ browser: ['de'], available }), { code: 'en', source: 'default' });
  assert.deepEqual(L.chooseLanguage({ url: '/?lang=<script>', available }), { code: 'en', source: 'default' });
});

test('fallbacks end in Swedish and links carry the choice', () => {
  assert.deepEqual(L.fallbackChain('prs'), ['prs', 'fa', 'en', 'sv']);
  assert.deepEqual(L.fallbackChain('fit', ['sv', 'fi']), ['fi', 'sv']);
  assert.equal(L.withLanguage('https://pieces.ragbaz.cc/mallar#privat', 'ar'), 'https://pieces.ragbaz.cc/mallar?lang=ar#privat');
  assert.equal(L.withLanguage('https://dash.ragbaz.cc/?lang=en', 'fi'), 'https://dash.ragbaz.cc/?lang=fi');
  assert.equal(L.withLanguage('javascript:alert(1)', 'sv'), 'javascript:alert(1)');
  assert.equal(L.withLanguage('https://x.test/', 'klingon'), 'https://x.test/');
  const groups = L.pickerGroups(['sv', 'en']);
  assert.deepEqual(groups.map(g => g.id), ['source', 'minority', 'sweden', 'world']);
  assert.equal(groups[3].languages.find(l => l.code === 'en').label, 'English · engelska');
  assert.equal(groups[0].languages[0].label, 'Svenska');
  assert.equal(groups[3].languages.find(l => l.code === 'de').available, false);
});
