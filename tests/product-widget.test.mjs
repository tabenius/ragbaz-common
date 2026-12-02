import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProduct, productRepositoryId, renderProductCard } from '../src/widgets/product.js';
import { renderDocument } from '../src/content/markdoc-ragbaz.js';

const record = {
  schema: 'ragbaz.product/1', id: 'ragbaz-repo-example', title: 'Example <script>', subtitle: 'A sample product',
  description: 'Works both in a browser and as a package.', maturity: 'beta', license: 'GPL-3.0-only',
  links: [
    { kind: 'hosted', label: 'Open app', url: 'https://example.test/' },
    { kind: 'download', label: 'Download package', url: 'https://example.test/app.deb', sha256: 'a'.repeat(64) },
  ],
  installation: [{ command: 'echo "<demo>"' }], gettingStarted: [{ text: 'Open it.' }],
};

test('both GitHub owners collapse to the repository ID with unsafe names refused', () => {
  assert.equal(productRepositoryId('RAGBAZ/Example'), productRepositoryId('tabenius/example'));
  assert.throws(() => productRepositoryId('external/example'));
  assert.throws(() => productRepositoryId('tabenius/example..secret'));
});

test('hosted and downloadable records render safe links, hashes and literal commands', () => {
  const clean = normalizeProduct(record);
  const html = renderProductCard(clean, { showHashes: true, openInstallation: true });
  assert.match(html, /Example &lt;script&gt;/);
  assert.match(html, /data-product-copy hidden/);
  assert.match(html, /<details class="ragbaz-product-instructions" open>/);
  assert.match(html, /echo &quot;&lt;demo&gt;&quot;/);
  assert.match(html, /SHA-256/);
  assert.throws(() => normalizeProduct({ ...record, links: [{ kind: 'hosted', label: 'Unsafe', url: 'javascript:alert(1)' }] }));
  assert.throws(() => normalizeProduct(record, 'ragbaz-repo-another'));
  assert.doesNotThrow(() => normalizeProduct({ ...record, links: [{ kind: 'hosted', label: 'Web', url: 'https://example.test' }] }));
});

test('Markdoc resolves products supplied by the host and makes unknown IDs inert', async () => {
  const source = '{% product id="ragbaz-repo-example" /%}';
  const allowed = await renderDocument(source, { products: { [record.id]: record } });
  assert.match(allowed.html, /data-product-id="ragbaz-repo-example"/);
  assert.match(allowed.html, /Example &lt;script&gt;/);
  const missing = await renderDocument(source);
  assert.match(missing.html, /Product unavailable/);
  assert.doesNotMatch(missing.html, /data-product-id=/);
  const refused = await renderDocument('{% product id="ragbaz-repo-example" url="https://elsewhere.test" /%}', { products: { [record.id]: record } });
  assert.doesNotMatch(refused.html, /data-product-id=/);
});
