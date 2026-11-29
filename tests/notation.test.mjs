import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDocument } from '../src/content/markdoc-ragbaz.js';
import { createNotationRegistry, NOTATION_PLUGINS, scanNotations } from '../src/content/notation/index.js';
import { splitHeader } from '../src/content/notation/tree.js';
import { createLazyNotationHost, notationTargets } from '../demo/markdoc-ragbaz/lazy-notations.js';

const fence = (lang, body) => '```' + lang + '\n' + body + '\n```\n';
const SAMPLE = [
  fence('chess', '@caption Najdorf\ne4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'),
  fence('pgn', '[White "Morphy"]\n[Result "1-0"]\n1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7\n8. Nc3 c6 9. Bg5 b5 10. Nxb5 $1 {Initiative.} cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 {#}\n13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'),
  fence('chem', 'Fe^3+ + 3OH^- -> Fe(OH)3(s)\nCaCO3 ->[Δ] CaO + CO2\nCuSO4*5H2O'),
  fence('chords', 'Am x02210 x02310\nE7#9 0,7,6,7,8,x'),
  fence('drums', '@bpm 90\nHH | x-x-x-x-o-x-x-x- |\nSD | ----X-------X--g |'),
  fence('staff', '@clef bass\nC3 D3:8 F#3:2. | r:4 Bb2:1 ||'),
  fence('graph', 'A -> B : move\nB <-> C\nC -- A\nLonely'),
  fence('srt', '1\n00:00:01,000 --> 00:00:02,500\nHi <i>there</i> <script>x</script>\n\n2\n00:00:03,000 --> 00:00:04,000\nNext'),
  fence('comic', '> Night.\nA: e4.\nB: (Again.)\n---\n[Fans hum.]'),
].join('\n') + '\nInline `chem: H2SO4` and `san: Nxe5+` and plain `code: kept`.\n';

test('every built-in notation renders cleanly through the allowlisted renderer', async () => {
  const r = await renderDocument(SAMPLE, { notations: createNotationRegistry() });
  assert.deepEqual(r.diagnostics, []);
  assert.deepEqual(r.usedNotations.sort(), Object.keys(NOTATION_PLUGINS).sort());
  for (const format of ['chess', 'pgn', 'chem', 'chords', 'drums', 'staff', 'graph', 'srt', 'comic']) assert.match(r.html, new RegExp(`<figure class="notation ${format}">`));
  assert.match(r.html, /Fe<sup>3\+<\/sup>/);
  assert.match(r.html, /CuSO<sub>4<\/sub>·5H<sub>2<\/sub>O/);
  assert.match(r.html, /<span class="figurine">♘<\/span>xb5<\/span><span class="annotation">!<\/span>/);
  assert.match(r.html, /<span class="notation-inline chem"><span class="chem">H<sub>2<\/sub>SO<sub>4<\/sub><\/span><\/span>/);
  assert.match(r.html, /<code>code: kept<\/code>/);
  assert.match(r.html, /Hi <em>there<\/em> x/, 'only i/b/u survive in cue text');
  assert.doesNotMatch(r.html, /<script|onclick|style=|javascript:/i);
  // Interactive formats carry an inert marker plus their source as template text.
  assert.match(r.html, /<div data-notation="drums"><\/div><template data-notation-spec="drums">@bpm 90/);
  assert.match(r.html, /<template data-notation-spec="srt">[^<]*Hi &lt;i&gt;there/);
});

test('the renderer does not import the notation layer', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/content/markdoc-ragbaz.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from '\.\/notation|import\(['"]\.\/notation/);
});

test('notations are opt-in: without a host setting fences stay inert code', async () => {
  const r = await renderDocument(SAMPLE);
  assert.doesNotMatch(r.html, /class="notation/);
  assert.match(r.html, /<pre><code>@caption Najdorf/);
  assert.equal(r.usedNotations, undefined);
});

test('only plugins a document uses are loaded, once per registry', async () => {
  const calls = [];
  const plugins = Object.fromEntries(Object.entries(NOTATION_PLUGINS).map(([id, d]) => [id, { ...d, load: () => { calls.push(id); return d.load(); } }]));
  const registry = createNotationRegistry({ plugins });
  await renderDocument('Prose only, `inline code`.\n\n```js\nlet x\n```', { notations: registry });
  assert.deepEqual(calls, []);
  await renderDocument(fence('chem', 'H2O') + fence('pgn', '1. e4'), { notations: registry });
  await renderDocument(fence('chem', 'CO2') + '`san: e4`', { notations: registry });
  assert.deepEqual(calls.sort(), ['chem', 'chess']);
  assert.deepEqual(registry.loaded().sort(), ['chem', 'chess']);
});

test('host enables a subset; disabled formats remain plain code', async () => {
  const r = await renderDocument(fence('chem', 'H2O') + fence('drums', 'HH | x- |'), { notations: createNotationRegistry({ enabled: ['chem'] }) });
  assert.match(r.html, /notation chem/);
  assert.match(r.html, /<pre><code>HH \| x- \|/);
  assert.deepEqual(r.usedNotations, ['chem']);
  assert.throws(() => createNotationRegistry({ enabled: ['nope'] }), /Unknown notation plugin/);
  assert.throws(() => createNotationRegistry({ plugins: { a: { formats: ['x'], load() {} }, b: { formats: ['x'], load() {} } } }), /Conflicting notation format/);
  await assert.rejects(() => renderDocument('x', { notations: createNotationRegistry({ plugins: { c: { formats: ['chartjs'], load() {} } } }) }), /conflicts with visualization/);
  await assert.rejects(() => renderDocument('x', { notations: true }), /must be a registry/);
});

test('a loaded module must match its descriptor exactly', async () => {
  const module = (plugin) => ({ chem: { formats: ['chem', 'ce'], inline: ['chem'], load: async () => ({ plugin }) } });
  const base = { id: 'chem', version: '1', formats: ['chem', 'ce'], render() {}, renderInline() {} };
  for (const plugin of [{ ...base, id: 'other' }, { ...base, formats: ['chem'] }, { ...base, version: undefined }, { ...base, renderInline: undefined }, { ...base, attributes: { other: ['caption'] } }]) {
    await assert.rejects(() => createNotationRegistry({ plugins: module(plugin) }).resolve({ formats: ['chem'] }), /does not match its descriptor/);
  }
  await createNotationRegistry({ plugins: module(base) }).resolve({ formats: ['chem'] });
  // Descriptors are copied: mutating the caller's object later changes nothing.
  const plugins = { chem: { formats: ['chem'], interactive: [], load: async () => ({ plugin: { ...base, formats: ['chem'] } }) } };
  const registry = createNotationRegistry({ plugins });
  plugins.chem.formats.push('evil'); plugins.chem.interactive.push('chem');
  assert.deepEqual(registry.formats(), ['chem']);
  assert.deepEqual((await registry.resolve({ formats: ['chem'] })).fence('chem').interactive, []);
  for (const bad of [{ formats: ['Bad'] , load() {} }, { formats: ['a'], interactive: ['b'], load() {} }, { formats: [], load() {} }, { formats: ['a', 'a'], load() {} }]) {
    assert.throws(() => createNotationRegistry({ plugins: { x: bad } }), /Invalid notation plugin descriptor/);
  }
});

test('render budgets refuse runaway output visibly, per block and per document', async () => {
  const registry = createNotationRegistry();
  const many = fence('pgn', '1. e4 ' + Array(20).fill('{#}').join(' '));
  const r = await renderDocument(many, { notations: registry });
  assert.ok(r.diagnostics.some((d) => /at most 16 diagrams/.test(d)), r.diagnostics.join());
  assert.match(r.html, /<aside class="refusal">/);
  // Each block is within its budget, but together they exceed the document's.
  const block = fence('pgn', '1. e4 ' + Array(16).fill('{#}').join(' '));
  const doc = await renderDocument(Array(60).fill(block).join('\n'), { notations: registry });
  assert.ok(doc.diagnostics.some((d) => /document notation budget exceeded/.test(d)), doc.diagnostics.slice(0, 2).join());
  assert.ok(doc.html.includes('notation pgn') && doc.html.includes('class="refusal"'), 'earlier blocks render; later ones are refused');
  const longGame = fence('pgn', Array(301).fill('1. Nf3 Nf6 2. Ng1 Ng8').join(' '));
  assert.ok((await renderDocument(longGame, { notations: registry })).diagnostics.some((d) => /at most 600 half-moves/.test(d)));
  const { createNotationBudget } = await import('../src/content/notation/index.js');
  assert.throws(() => createNotationBudget({ blockNodes: 2, blockText: 100, documentNodes: 10, documentText: 100 }).charge({ name: 'p', attributes: {}, children: [{ name: 'b', attributes: {}, children: [] }, { name: 'b', attributes: {}, children: [] }] }, 'x'), /exceeds 2 elements/);
});

test('render results name the exact plugins used', async () => {
  const r = await renderDocument(fence('chem', 'H2O') + '`san: e4`', { notations: createNotationRegistry() });
  assert.deepEqual(r.notationPlugins.sort((a, b) => a.id.localeCompare(b.id)), [{ id: 'chem', version: '1', formats: ['chem'] }, { id: 'chess', version: '1', formats: ['chess', 'pgn'] }]);
});

test('invalid notation is refused visibly with a diagnostic, never half-trusted', async () => {
  const cases = [
    [fence('chess', '@colour red\ne4'), /unknown attribute @colour/],
    [fence('chess', 'e4 e4'), /illegal move "e4"/],
    [fence('chess', '@fen 8/8/8/8/8/8/8/8 w - - 0 1'), /FEN refused/],
    [fence('chords', 'Am x0221'), /expected 6 strings/],
    [fence('drums', 'HH | xyz |'), /unknown stroke/],
    [fence('staff', 'H4'), /cannot read note/],
    [fence('srt', 'no cues here'), /no cues found/],
    [fence('chem', '@caption a\n@caption b\nH2O'), /duplicate attribute/],
    ['`san: Zz9`', /not a SAN move/],
  ];
  for (const [source, pattern] of cases) {
    const r = await renderDocument(source, { notations: createNotationRegistry() });
    assert.ok(r.diagnostics.some((d) => pattern.test(d)), `${source} → ${r.diagnostics}`);
    assert.doesNotMatch(r.html, /class="notation (chess|chords|drums|staff|srt|chem)"/);
  }
  const partial = await renderDocument(fence('pgn', '1. e4 e5 2. Ke3'), { notations: createNotationRegistry() });
  assert.match(partial.html, /<span class="illegal">Ke3<\/span>/);
  assert.ok(partial.diagnostics.some((d) => /Ke3/.test(d)));
});

test('notation markers cannot be forged by other trees', async () => {
  // A host-registered plugin that tries to emit unknown adapter markers is refused at render time.
  const plugins = { evil: { formats: ['evil'], interactive: [], load: async () => ({ plugin: { id: 'evil', formats: ['evil'], version: '1', render: () => ({ name: 'div', attributes: { 'data-notation': 'drums" onclick="x()', style: 'color:red' }, children: [{ name: 'iframe', attributes: {}, children: [] }] }) } }) } };
  const r = await renderDocument(fence('evil', 'x'), { notations: createNotationRegistry({ plugins }) });
  assert.match(r.html, /Unsupported notation adapter marker/);
  assert.doesNotMatch(r.html, /onclick|style=|<iframe/);
});

test('fence header parsing is strict and bounded', () => {
  assert.deepEqual(splitHeader('@bpm 90\n@caption Hi there\nHH | x |', ['bpm', 'caption']), { attributes: Object.assign(Object.create(null), { bpm: '90', caption: 'Hi there' }), body: 'HH | x |' });
  assert.throws(() => splitHeader('@caption ' + 'x'.repeat(301), ['caption']), /300 characters/);
  assert.equal(splitHeader('e4 @not-a-header', ['caption']).body, 'e4 @not-a-header');
});

test('scanNotations finds fence languages and inline prefixes only', async () => {
  const { parseDocument } = await import('../src/content/markdoc-ragbaz.js');
  const { ast } = parseDocument(fence('chem', 'H2O') + '\nText `san: e4` and `plain`.');
  const found = scanNotations(ast);
  assert.deepEqual([...found.formats], ['chem']);
  assert.deepEqual([...found.inline], ['san']);
});

// Host adapters (demo), with a minimal DOM double.
const marker = (format, source, connected = true) => {
  const node = { dataset: { notation: format }, children: [], parentElement: null, appended: [] };
  node.parentElement = { querySelector: () => ({ content: { textContent: source } }) };
  return node;
};
const root = (markers) => ({ isConnected: true, querySelectorAll: () => markers, contains: (m) => markers.includes(m) });

test('lazy notation host loads nothing for static pages and shares modules', async () => {
  let loads = 0, mounts = 0, disposals = 0;
  const shared = async () => { loads++; return { mount: () => { mounts++; return () => disposals++; } }; };
  const host = createLazyNotationHost({ adapters: { srt: shared, vtt: shared } });
  assert.equal(await host.mount(root([])), 0);
  assert.equal(loads, 0);
  const page = root([marker('srt', '1'), marker('vtt', '2'), marker('drums', '3')]);
  assert.deepEqual(notationTargets(page, { srt: shared, vtt: shared }).map((t) => t.source), ['1', '2']);
  assert.equal(await host.mount(page), 2);
  assert.equal(await host.mount(page), 0, 'already mounted markers are skipped');
  await host.dispose(page);
  assert.deepEqual({ loads, mounts, disposals }, { loads: 1, mounts: 2, disposals: 2 });
});

test('a disposed generation never mounts a late adapter', async () => {
  let release, mounts = 0;
  const host = createLazyNotationHost({ adapters: { drums: () => new Promise((r) => { release = r; }) } });
  const page = root([marker('drums', 'HH | x |')]);
  const pending = host.mount(page);
  await Promise.resolve();
  await host.dispose(page);
  release({ mount: () => { mounts++; } });
  assert.equal(await pending, 0);
  assert.equal(mounts, 0);
});
