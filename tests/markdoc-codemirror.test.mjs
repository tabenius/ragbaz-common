import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Markdoc from '@markdoc/markdoc';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import { TOKENIZER_DEFAULTS } from '../src/content/markdoc.js';
import { editorSchema } from '../src/markdoc-language/index.js';
import { markdocRagbaz, analysisField, markdocLintSource, markdocCompletionSource } from '../src/markdoc-codemirror/index.js';

const schema = editorSchema();
const fixture = [
  '---', 'title: Fixture', '---', '# Shapes', '',
  '{% callout kind="note" title="A {% fake %} inside a string" %}', 'Body with {% source ref="r1" /%} inline and {% $user %} and `{% code %}`.', '{% /callout %}', '',
  '```', '{% not-a-tag %}', '```', '',
  '{% figure title=$caption %}', '', 'Text', '', '{% /figure %}', '',
].join('\n');
const corpus = [
  'demo/business-plan/publication-fixture.md', 'demo/markdoc-ragbaz/aether/blackening.md', 'demo/markdoc-ragbaz/aether/prima-materia.md',
  'demo/markdoc-ragbaz/aether/sun-and-moon.md', 'demo/markdoc-ragbaz/heartfulness/starter.md', 'demo/markdoc-ragbaz/meta/starter.md',
  'demo/markdoc-ragbaz/pieces-three-cad-showcase.md', 'demo/markdoc-ragbaz/three-cad-example.md',
];

function editorTagNames(text) {
  const state = EditorState.create({ doc: text, extensions: markdocRagbaz({ schema, notations: false }) });
  const tree = ensureSyntaxTree(state, state.doc.length, 5000);
  const names = [];
  tree.iterate({ enter: node => { if (node.name === 'MarkdocTagName') names.push(state.sliceDoc(node.from, node.to)); } });
  return names;
}
function markdocTagNames(text) {
  // Every opening and closing tag Markdoc parses, in document order; variables are not tags.
  // Known, documented divergence: Markdoc also processes tags inside fenced code
  // (fence `process` defaults to true); the editor grammar leaves fence bodies as
  // code, so those are validated by Markdoc but not highlighted. Exclude only them.
  const names = [];
  for (const token of new Markdoc.Tokenizer(TOKENIZER_DEFAULTS).tokenize(text)) {
    if (token.type === 'fence') continue;
    for (const t of token.children ?? [token]) if (t.type === 'tag_open' || t.type === 'tag_close' || t.type === 'tag') names.push(t.meta?.tag);
  }
  return names.filter(Boolean);
}

test('conformance: CodeMirror finds exactly the tags Markdoc parses', async () => {
  for (const [name, text] of [['fixture', fixture], ...await Promise.all(corpus.map(async path => [path, await readFile(new URL('../' + path, import.meta.url), 'utf8')]))]) {
    assert.deepEqual(editorTagNames(text), markdocTagNames(text), name);
  }
});

test('highlighting nodes: names, attributes, strings, variables; nothing inside code', () => {
  const state = EditorState.create({ doc: fixture, extensions: markdocRagbaz({ schema, notations: false }) });
  const seen = {};
  ensureSyntaxTree(state, state.doc.length, 5000).iterate({ enter: n => { if (n.name.startsWith('Markdoc')) (seen[n.name] ??= []).push(state.sliceDoc(n.from, n.to)); } });
  assert.deepEqual(seen.MarkdocAttributeName, ['kind', 'title', 'ref', 'title']);
  assert.ok(seen.MarkdocString.includes('"A {% fake %} inside a string"'), 'string containing {% stays one string');
  assert.ok(seen.MarkdocVariable.includes('$user') && seen.MarkdocVariable.includes('$caption'));
  assert.ok(!seen.MarkdocTagName.includes('code') && !seen.MarkdocTagName.includes('not-a-tag'), 'code spans and fences are not tags');
});

test('lint, completion and folding through CodeMirror', async () => {
  const doc = '{% callout colour="red" %}\nInside.\n{% /callout %}\n\n```pgn\n1. e4 e5 2. Qx7\n```\n{% cal';
  const field = analysisField(schema);
  const state = EditorState.create({ doc, extensions: [markdocRagbaz({ schema }), field] });
  const lint = await markdocLintSource(schema, field)({ state });
  // An unfinished `{% cal` (no `%}`) is plain text to Markdoc, so it is not an error yet.
  assert.deepEqual(lint.map(d => d.message).sort(), ['Chess: illegal or unreadable move "Qx7" at 2.', "Invalid attribute: 'colour'", 'White – Black: 2 half-moves, result *; validation stopped at an illegal move'].sort());
  assert.equal(lint.find(d => d.message.startsWith('White')).severity, 'info', 'describe() summary is an info note');
  const result = markdocCompletionSource(schema)(new CompletionContext(state, doc.length, true));
  assert.equal(result.options[0].label, 'callout'); assert.equal(result.options[0].apply, 'callout %}');
  assert.equal(state.field(field).folds.length, 2);
});
