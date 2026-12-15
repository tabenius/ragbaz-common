import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../scripts/build-site.mjs';
import { AREAS } from '../site/content.mjs';

const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('the packages site builds, runs every example and covers every CAM export', async () => {
  const out = await mkdtemp(join(tmpdir(), 'site-test-'));
  try {
    const files = await buildSite(out);
    const cam = Object.keys(pkg.exports).filter((k) => k.startsWith('./cam/')).map((k) => k.slice('./cam/'.length));
    for (const m of cam) assert.ok(files.includes(`packages/common/cam/${m}/index.html`), `a page for cam/${m}`);
    for (const a of AREAS) assert.ok(files.includes(`packages/common/${a.slug}/index.html`), `a page for ${a.slug}`);
    assert.ok(files.includes('packages/index.html') && files.includes('packages/assets/playground.js') && files.includes('packages/assets/site.css'));
    // The README links to these pages.
    const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
    for (const [, path] of readme.matchAll(/https:\/\/ragbaz\.cc\/(packages\/[a-z/-]*[a-z])/g)) assert.ok(files.includes(`${path}/index.html`), `README links to ${path}, which is built`);
    for (const f of files.filter((x) => x.endsWith('.html'))) {
      const html = await readFile(join(out, f), 'utf8');
      // Nothing is loaded from another origin: scripts and styles are same-origin.
      for (const [, src] of html.matchAll(/<(?:script|link)[^>]+(?:src|href)="([^"]+)"/g)) assert.match(src, /^\/packages\//, `${f}: ${src}`);
      assert.doesNotMatch(html, /<iframe|@import|fonts\.googleapis/, f);
      if (f.includes('/cam/')) assert.match(html, /Planning aid\./, `${f} carries the safety notice`);
    }
    const plasma = await readFile(join(out, 'packages/common/cam/plasma/index.html'), 'utf8');
    assert.match(plasma, /<svg[^>]+role="img"/, 'the example drew its toolpath');
    assert.match(plasma, /&quot;pierces&quot;: 4/, 'and printed its summary');
    const job = await readFile(join(out, 'packages/common/cam/job/index.html'), 'utf8');
    assert.match(job, /SHA-256 differs/, 'a tampered program is refused on the page');
    assert.deepEqual(await buildSite(out), files, 'the same files on a second build');
    const again = await readFile(join(out, 'packages/common/cam/plasma/index.html'), 'utf8');
    assert.equal(again, plasma, 'deterministic');
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
