export const PRODUCT_SCHEMA = 'ragbaz.product/1';
export const PRODUCT_ID = /^ragbaz-repo-[a-z0-9][a-z0-9._-]{0,89}$/;
const REPO = /^(ragbaz|tabenius)\/([a-z0-9][a-z0-9._-]{0,89})$/i;
const LINK_KINDS = ['download', 'hosted', 'pwa', 'source', 'docs', 'checksums', 'repository'];
const RELEASE_MATURITY = ['experimental', 'alpha', 'beta', 'stable'];
const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const text = (value, max) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000b-\u001f]/u.test(value)) throw Error('Invalid product text');
  return value.trim();
};
const list = (value, max) => {
  if (!Array.isArray(value) || value.length > max) throw Error('Invalid product list');
  return value;
};

export function productRepositoryId(repository) {
  const match = typeof repository === 'string' && REPO.exec(repository);
  if (!match || match[2].includes('..') || match[2].endsWith('.')) throw Error('Unsupported RAGBAZ repository');
  return 'ragbaz-repo-' + match[2].toLowerCase();
}

/** Accept authored data only. Project named fields into the published view. */
export function normalizeProduct(value, expectedId = value?.id) {
  if (!value || value.schema !== PRODUCT_SCHEMA || !PRODUCT_ID.test(expectedId) || value.id !== expectedId) throw Error('Invalid product identity');
  if (!RELEASE_MATURITY.includes(value.maturity)) throw Error('Invalid product maturity');
  const links = list(value.links, 20).map(link => {
    if (!link || !LINK_KINDS.includes(link.kind)) throw Error('Invalid product link kind');
    const url = new URL(text(link.url, 480));
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('Product links require HTTPS');
    const sha256 = link.sha256;
    if (sha256 !== undefined && (link.kind !== 'download' || !/^[a-f0-9]{64}$/.test(sha256))) throw Error('Invalid download hash');
    return { kind: link.kind, label: text(link.label, 130), url: url.href,
      ...(link.platform ? { platform: text(link.platform, 72) } : {}), ...(sha256 ? { sha256 } : {}) };
  });
  const steps = name => list(value[name] ?? [], 12).map(step => {
    if (!step || (!step.text && !step.command)) throw Error('Invalid instruction');
    return { ...(step.text ? { text: text(step.text, 600) } : {}), ...(step.command ? { command: text(step.command, 1400) } : {}) };
  });
  return { schema: PRODUCT_SCHEMA, id: expectedId, title: text(value.title, 120), subtitle: text(value.subtitle, 160),
    description: text(value.description, 1200), maturity: value.maturity, license: text(value.license, 80),
    links, installation: steps('installation'), gettingStarted: steps('gettingStarted') };
}

export function renderProductLinks(links, { showHashes = false } = {}) {
  if (!links.length) return '';
  return '<ul class="ragbaz-product-links">' + links.map(link =>
    '<li><a href="' + esc(link.url) + '" rel="noopener noreferrer">' + esc(link.label) + '</a>' +
      (link.platform ? '<span>' + esc(link.platform) + '</span>' : '') +
      (showHashes && link.sha256 ? '<details><summary>SHA-256</summary><code>' + esc(link.sha256) + '</code></details>' : '') +
    '</li>').join('') + '</ul>';
}

function instructions(name, steps, open = false) {
  if (!steps.length) return '';
  return '<details class="ragbaz-product-instructions"' + (open ? ' open' : '') + '><summary>' + name + '</summary><ol>' + steps.map(step =>
    '<li>' + (step.text ? '<p>' + esc(step.text) + '</p>' : '') + (step.command ?
    '<div class="ragbaz-terminal-command ragbaz-terminal-command-block"><div class="ragbaz-command-line"><pre><code class="ragbaz-command-text">' +
    esc(step.command) + '</code></pre><button type="button" class="ragbaz-copy-button" data-product-copy hidden>Copy</button></div><span class="ragbaz-product-copy-status" role="status"></span></div>' : '') + '</li>').join('') + '</ol></details>';
}

/** Render the same data-only product card in Markdoc, static HTML and operator previews. */
export function renderProductCard(value, { showHashes = false, includeSource = true, openInstallation = false } = {}) {
  const p = normalizeProduct(value);
  return '<article class="ragbaz-product-card" data-product-id="' + esc(p.id) + '"><header><h2>' + esc(p.title) + '</h2><p class="ragbaz-product-subtitle">' +
    esc(p.subtitle) + '</p></header><dl class="ragbaz-product-meta"><div><dt>Maturity</dt><dd>' + esc(p.maturity) +
    '</dd></div><div><dt>License</dt><dd>' + esc(p.license) + '</dd></div></dl><p>' + esc(p.description) + '</p>' +
    renderProductLinks(p.links.filter(link => includeSource || link.kind !== 'source'), { showHashes }) +
    instructions('Installation', p.installation, openInstallation) + instructions('Getting started', p.gettingStarted) + '</article>';
}
