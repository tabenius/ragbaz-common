import test from 'node:test';
import assert from 'node:assert/strict';
import { editorSchema, analyze, notationDiagnostics, complete, languageServerModule } from '../src/markdoc-language/index.js';

const schema = editorSchema();
const src = '# T\n\n{% callout kind="note" colour="red" %}\nInside.\n{% /callout %}\n\n```pgn\n1. e4 e5 2. Qx7\n```\n';

test('analyze: located Markdoc diagnostics, folds and notation fences', () => {
  const a = analyze(src, schema);
  assert.deepEqual(a.diagnostics.map(d => [d.code, src.slice(d.from, d.from + 10)]), [['attribute-undefined', '{% callout']]);
  assert.equal(a.folds.length, 2);
  assert.deepEqual(a.fences.map(f => f.plugin), ['chess']);
});

test('notation diagnostics come from the lazily loaded plugin', async () => {
  const d = await notationDiagnostics(analyze(src, schema), schema);
  assert.equal(d[0].code, 'chess.illegal-move'); assert.deepEqual(d[0].location, { ply: 3 });
});

test('completion: tags, attributes, notation fences', () => {
  assert.equal(complete('{% cal', 6, schema).options[0].label, 'callout');
  assert.deepEqual(complete('{% callout kind="x" t', 21, schema).options.map(o => o.label), ['title']);
  assert.ok(complete('```ch', 5, schema).options.some(o => o.label === 'chess'));
});

test('schema exports for the official language server', () => {
  assert.match(languageServerModule(schema), /"callout": \{ description: .*attributes: \{ "kind": \{ type: String \}/);
});
