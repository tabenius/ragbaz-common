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
// Candidate fingerprints from CI 46711705073 after the engine split.
// A separate CI step must establish non-script equivalence to f6c8f39.
// Re-frozen 2026-12-10 for the product-card tag (#45, d087223) and the
// cut-plan visualization profile (src/cam/plasma.js). All five outputs were
// rebuilt at 6c50de9 (last green main, reproducing the previous fingerprints),
// d6b1ec8 and this branch: outside <script> elements they are byte-identical
// in every theme. The runtime grew by 3 693 bytes on main (widgets/product.js
// and its Markdoc tag) and by 13 655 bytes here (cam/plasma.js and the
// cut-plan branch of visualizations.js, plus 76 bytes of minifier renaming in
// unchanged modules), per the esbuild metafile of each build.
// Re-frozen for G-code arc fitting in cam/plasma.js: against fb7d52d the
// non-script bytes are identical and the runtime grew by 19 bytes, all in
// cam/plasma.js (the arc fitter itself is tree-shaken out of the reader).
// Re-frozen for the lead-in neighbour check in cam/plasma.js: against 7f944d2
// the non-script bytes are identical in all five themes and the runtime grew
// by 700 bytes, the check itself (cam/nest.js is not in the reader bundle).
// Re-frozen for tip-up handling (cam/plasma.js planner and the cut-plan figure
// in content/visualizations.js): against 03f0f83 the non-script bytes are
// identical in all five themes and the runtime grew by 1 647 bytes.
// Re-frozen for the crossing penalty in the cut order (cam/plasma.js): against
// 789aa95 the non-script bytes are identical in all five themes and the
// runtime grew by 24 bytes.
// Re-frozen for opt-in rapid routing (routeRapids in cam/plasma.js, routed
// rapids in the cut-plan figure): against 4e477e5 the non-script bytes are
// identical in all five themes and the runtime grew by 1 652 bytes.
const expected = {
  'markdoc-ragbaz-sci-tufte': 'c6338d9165ac3e560758f1a584356868de261ea55af67c3197c17dbb0f684852',
  heartfulness: 'b0f168f623791ddcac0b79287e7c9add312093d9e5c65fa2e96c20ab11856189',
  'aether-prima-materia': '167e2034be05ef4d5c8993ebd804def79a986664243030c0befce2f8e2817c3b',
  'aether-sun-and-moon': '65c5aed7f1d095d6aa4898cb225866ca5c391764f1219ff3d337888127adaa8e',
  'aether-blackening': 'fd6dd8682e5630d7720d8beb13eb03bfc6f0e341ac26d08d35b0187d7d29230a',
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
