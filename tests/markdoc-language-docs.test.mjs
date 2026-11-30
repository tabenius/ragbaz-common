import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NOTATION_PLUGINS, createNotationRegistry, renderNotationFence } from '../src/content/notation/index.js';
import { editorSchema, analyze, notationDiagnostics, hover, insertables, TAG_DOCS, NOTATION_DOCS } from '../src/markdoc-language/index.js';
import { referenceMarkdown } from '../tools/markdoc-reference.mjs';

const schema = editorSchema();
const FENCE = /^```([\w-]+)\n([\s\S]*?)```\n?$/;

test('every dialect tag and notation plugin is documented with at least one example', () => {
  for (const [name, tag] of Object.entries(schema.tags)) {
    assert.ok(TAG_DOCS[name], `docs for tag ${name}`);
    assert.ok(tag.summary && tag.docs && tag.examples?.length, `summary, docs and an example for ${name}`);
  }
  for (const id of Object.keys(NOTATION_PLUGINS)) {
    const d = NOTATION_DOCS[id];
    assert.ok(d?.summary && d.docs && d.examples?.length, `summary, docs and an example for notation ${id}`);
  }
  assert.deepEqual(Object.keys(TAG_DOCS).sort(), Object.keys(schema.tags).sort(), 'no docs for unknown tags');
  assert.deepEqual(Object.keys(NOTATION_DOCS).sort(), Object.keys(NOTATION_PLUGINS).sort(), 'no docs for unknown notations');
});

test('every notation example renders through the registry without diagnostics', async () => {
  const registry = createNotationRegistry();
  for (const [id, d] of Object.entries(NOTATION_DOCS)) for (const example of d.examples) {
    const [, format, body] = FENCE.exec(example.source) ?? [];
    assert.ok(format && NOTATION_PLUGINS[id].formats.includes(format), `${id}/${example.title} is a ${id} fence`);
    const plugin = (await registry.resolve({ formats: [format] })).fence(format);
    const notes = [];
    renderNotationFence(plugin, format, body.replace(/\n$/, ''), { diagnose: message => notes.push(message) });
    assert.deepEqual(notes, [], `${id}/${example.title}`);
    const diagnostics = await notationDiagnostics(analyze(example.source, schema), schema);
    assert.deepEqual(diagnostics.filter(x => x.severity !== 'info'), [], `${id}/${example.title} editor diagnostics`);
  }
});

test('every tag example validates with the editor schema', () => {
  for (const [name, d] of Object.entries(TAG_DOCS)) for (const example of d.examples) {
    assert.deepEqual(analyze(example.source, schema).diagnostics, [], `${name}/${example.title}`);
  }
});

test('hover and the insert palette expose the same documentation', () => {
  const callout = hover('{% callout kind="note" %}', 5, schema);
  assert.equal(callout.summary, TAG_DOCS.callout.summary);
  assert.equal(hover('```pgn\n', 4, schema).docs, NOTATION_DOCS.chess.docs);
  assert.equal(hover('plain words', 3, schema), null);
  const entries = insertables(schema);
  assert.equal(entries.length, Object.keys(TAG_DOCS).length + Object.keys(NOTATION_DOCS).length);
  assert.ok(entries.every(e => e.examples.length && e.summary));
});

test('docs/MARKDOC-REFERENCE.md is generated from the same documentation and up to date', async () => {
  assert.equal(await readFile(new URL('../docs/MARKDOC-REFERENCE.md', import.meta.url), 'utf8'), referenceMarkdown(schema));
});
