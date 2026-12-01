import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';
import { prepareStandaloneAssets } from '../scripts/build-markdoc-ragbaz.mjs';
import { buildStandaloneBytes } from '../demo/markdoc-ragbaz/standalone.js';
import { buildMetaDocument } from '../scripts/build-markdoc-ragbaz-sci-tufte.mjs';

const fixture = '# Portable fixture\n\nExact **åäö** words.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n<script>window.INJECTED=true</script>\n';
// Frozen after the deliberate 2026-10-26 Chart.js/Cytoscape.js adapter and
// scientific-identifier links and reading-copy reconciliation. Earlier equivalence was
// checked against 0fdff6e before the SVG work. Re-frozen 2026-11-29 for the
// opt-in notation hook in markdoc-ragbaz.js: outside the embedded runtime script
// the five outputs are byte-identical to fa47a24; the runtime grew by the ~2.4 KB
// hook (review fixes included) and carries no notation plugin code.
// Re-frozen again for per-block notation provenance: same comparison against
// 1762f2f (merged #30), non-script bytes identical, runtime grew by the hook only.
// Re-frozen for the opt-in lab marker; separate baseline CI compares non-script
// output and authored source against the exact preceding main commit.
const expected = {
  'markdoc-ragbaz-sci-tufte': '682a2a75dec73851582349bf7b9d0739bfdde7b9a806f7cda17d113944cfc162',
  heartfulness: 'fd78be3a1a7716a2ddb8d5431f31792861c6a2554e360adc513a5b2a900f6d1b',
  'aether-prima-materia': 'a3d51ab55f3721b619274198904a3fa11aaeb074621c645f8faa1fba6a192d92',
  'aether-sun-and-moon': '5db24d7bcf25b2f3265c5156846f3a7a7e0f7c6fe8ea68715d7344d2677af7b6',
  'aether-blackening': '11021c5a6a0a5ca2151c06b965c081de9a31d67a961bfff30730c75417482aa9',
};
const base = JSON.parse(await readFile(new URL('../demo/markdoc-ragbaz/registry.json', import.meta.url), 'utf8'));

test('prepared renderer matches frozen outputs and browser-bundled execution in all five themes', async () => {
  const assets = await prepareStandaloneAssets();
  const bundle = await build({ entryPoints: [new URL('../demo/markdoc-ragbaz/standalone.js', import.meta.url).pathname], bundle: true, write: false, metafile: true, format: 'esm', platform: 'browser', target: ['es2022'], minify: true, legalComments: 'inline' });
  assert(!Object.keys(bundle.metafile.inputs).some(path => /node_modules\/(?:@esbuild|esbuild)\//.test(path)));
  const workerModule = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
  const mismatches = [];
  for (const [id, hash] of Object.entries(expected)) {
    const config = { ...base, metaDocument: { id, version: 1 }, policy: { ...base.policy, origins: [] } };
    const options = { sourceBytes: new TextEncoder().encode(fixture), config, assets };
    const result = await buildStandaloneBytes(options), portable = await workerModule.buildStandaloneBytes(options);
    const actualHash = createHash('sha256').update(result.html).digest('hex');
    if (actualHash !== hash) mismatches.push({ id, expected: hash, actual: actualHash });
    assert.equal(portable.html, result.html);
    assert.equal(result.payload.source, fixture);
    assert(!result.html.includes('<script>window.INJECTED=true</script>'));
    assert(!config.dialects?.['injected-registry']);
  }
  assert.deepEqual(mismatches, [], 'Frozen portable snapshots changed; review each template before accepting');
});
test('portable boundary refuses malformed bytes, host tuples and unprepared assets', async () => {
  const assets = await prepareStandaloneAssets();
  const options = { sourceBytes: new TextEncoder().encode('# Safe'), config: base, assets };
  await assert.rejects(buildStandaloneBytes({ ...options, sourceBytes: new Uint8Array([255]) }));
  await assert.rejects(buildStandaloneBytes({ ...options, sourceBytes: new Uint8Array(1_000_001) }), /byte limit/);
  await assert.rejects(buildStandaloneBytes({ ...options, assets: {} }), /prepared/);
  await assert.rejects(buildStandaloneBytes({ ...options, config: { ...base, skeleton: 'authored-code' } }), /surface tuple/);
  await assert.rejects(buildStandaloneBytes({ ...options, config: { ...base, policy: { origins: ['http://evil.example'] } } }), /HTTPS origins/);
});
test('packaged surfaces accept only explicit trusted host network policy without changing defaults', async t => {
  const directory = await mkdtemp(join(process.env.RAGBAZ_TEST_TMP || tmpdir(), 'portable-meta-policy-'));
  t.after(() => rm(directory, {recursive:true}));
  const policy = {origins:[],timeout:8000};
  const built = await buildMetaDocument({output:directory,template:'heartfulness',policy});
  assert.deepEqual(built.built.payload.config.policy,policy);
  assert.deepEqual(base.policy.origins,['https://raw.githubusercontent.com']);
  await assert.rejects(buildMetaDocument({output:directory,policy:{origins:['http://evil.example']}}),/HTTPS origins/);
});
