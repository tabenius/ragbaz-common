// Build the pages under ragbaz.cc/packages from site/content.mjs.
//
//   node scripts/build-site.mjs [--out dist/site]
//
// Writes <out>/packages/index.html, one page per package, area and module,
// the stylesheet and the playground script. Every example is run against
// this checkout, with `@ragbaz/common/...` imports resolved through this
// package's own exports, and its output is printed on the page. The pages
// load nothing from other origins.
import { mkdir, writeFile, readFile, rm, mkdtemp } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { build } from 'esbuild';
import { SITE, PACKAGES, AREAS } from '../site/content.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** Prose: escape, then `code` and [text](url) only. */
const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+|\/[^)\s]*)\)/g, (_, t, u) => `<a href="${u}">${t}</a>`);
const para = (list = []) => list.map((p) => `<p>${inline(p)}</p>`).join('\n');
const gh = (path) => `${SITE.repo}/blob/${SITE.branch}/${path}`;
// Links without a trailing slash: ragbaz.cc serves /packages/common/cam from
// packages/common/cam/index.html and redirects the slashed form.
const url = (...parts) => [SITE.base, ...parts.filter(Boolean)].join('/');

/** Run an example module; imports of this package resolve to its own files. */
async function runExample(code, scratch, name) {
  const resolved = code.replace(/from '(@ragbaz\/common(?:\/[^']*)?)'/g, (_, spec) => {
    const key = spec === pkg.name ? '.' : `.${spec.slice(pkg.name.length)}`;
    const target = pkg.exports[key];
    if (typeof target !== 'string') throw new Error(`${name}: ${spec} is not an export of ${pkg.name}`);
    return `from '${pathToFileURL(join(root, target)).href}'`;
  });
  const file = join(scratch, `${name}.mjs`);
  await writeFile(file, resolved);
  const { show } = await import(pathToFileURL(file).href);
  if (!show || typeof show !== 'object') throw new Error(`${name}: the example must export \`show\``);
  return show;
}

const shownCode = (code) => code.split('\n// show\n')[0].trim();

function layout({ title, description, crumbs, body, safety = false, script = '' }) {
  const trail = crumbs.map(([label, href], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a>`)).join(' <span class="sep">/</span> ');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · RAGBAZ packages</title>
<meta name="description" content="${esc(description)}">
<link rel="stylesheet" href="${SITE.base}/assets/site.css">
</head>
<body>
<header class="top"><a class="brand" href="/">RAGBAZ</a><nav aria-label="Breadcrumb">${trail}</nav></header>
<main>
${safety ? `<p class="notice" role="note"><strong>Planning aid.</strong> Check every program on your own machine, torch and material before cutting. Keep fume extraction, eye protection and a fire watch: nothing here replaces those.</p>\n` : ''}${body}
</main>
<footer><p>Open source from RAGBAZ · <a href="${SITE.repo}">${esc(SITE.repo.replace('https://', ''))}</a> · ${esc(PACKAGES[0].license)} · Every example on these pages is run when the pages are built.</p></footer>
${script}
</body>
</html>
`;
}

function renderShow(show) {
  const out = [];
  if (show.svg) out.push(`<figure class="figure">${show.svg}</figure>`);
  if (show.json !== undefined) out.push(`<pre class="out"><code>${esc(JSON.stringify(show.json, null, 2))}</code></pre>`);
  if (show.text) out.push(`<pre class="out"><code>${esc(show.text)}</code></pre>`);
  return out.join('\n');
}

export async function buildSite(outDir) {
  const out = resolve(outDir);
  const scratch = await mkdtemp(join(tmpdir(), 'ragbaz-site-'));
  const pages = new Map();
  const put = (path, html) => pages.set(path, html);
  try {
    const p = PACKAGES[0];
    // /packages/
    put('packages/index.html', layout({
      title: 'Packages', description: 'Open source building blocks from RAGBAZ.',
      crumbs: [['packages', url()]],
      body: `<h1>Packages</h1>
<p class="lede">Open source building blocks from RAGBAZ. Each one is small, deterministic and usable on its own. Read the code, run the examples, and tell us what you build.</p>
<ul class="cards">${PACKAGES.map((x) => `<li class="card"><h2><a href="${url(x.slug)}">${esc(x.name)}</a></h2><p>${inline(x.summary)}</p><p class="meta"><span class="tag">${esc(x.status)}</span> <span class="tag">${esc(x.license)}</span> <a href="${SITE.repo}">source</a></p></li>`).join('')}</ul>
<h2>Get involved</h2>
<p>Found a bug, cut something with it, or want a module for your machine? <a href="${SITE.repo}/issues">Open an issue</a> or a pull request. Every page here is built from the repository, and its examples run on each build, so a fix to a module and to its page travel together.</p>
<p class="muted">More packages will follow here as they are split out and documented.</p>`,
    }));
    // /packages/common/
    put(`packages/${p.slug}/index.html`, layout({
      title: p.name, description: p.summary,
      crumbs: [['packages', url()], [p.slug, url(p.slug)]],
      body: `<h1>${esc(p.name)}</h1>
<p class="lede">${inline(p.summary)}</p>
<h2>Install</h2>
<p>It is not published on npm yet. Install it from Git, and pin a commit for anything that matters:</p>
${p.install.map((c) => `<pre><code>${esc(c)}</code></pre>`).join('\n')}
<p>Modules are imported by path, with no build step, for example <code>import { nestParts } from '@ragbaz/common/cam/nest'</code>.</p>
<h2>Areas</h2>
<ul class="cards">${AREAS.map((a) => `<li class="card"><h3><a href="${url(p.slug, a.slug)}">${esc(a.title)}</a></h3><p>${inline(a.summary)}</p>${a.modules.length ? `<p class="meta">${a.modules.map((m) => `<a href="${url(p.slug, a.slug, m.slug)}"><code>${esc(m.slug)}</code></a>`).join(' ')}</p>` : ''}</li>`).join('')}</ul>`,
    }));
    for (const a of AREAS) {
      const areaCrumbs = [['packages', url()], [p.slug, url(p.slug)], [a.slug, url(p.slug, a.slug)]];
      const steps = a.steps ? `<h2>The workflow</h2><ol class="steps">${a.steps.map(([t, d, m]) => `<li><h3><a href="${url(p.slug, a.slug, m)}">${esc(t)}</a></h3><p>${inline(d)}</p></li>`).join('')}</ol>` : '';
      const mods = a.modules.length ? `<h2>Modules</h2><table><thead><tr><th>Module</th><th>Import</th><th>What it does</th></tr></thead><tbody>${a.modules.map((m) => `<tr><td><a href="${url(p.slug, a.slug, m.slug)}">${esc(m.title)}</a></td><td><code>${esc(m.import)}</code></td><td>${inline(m.summary)}</td></tr>`).join('')}</tbody></table>` : '';
      const docs = a.docs ? `<h2>Read more</h2><ul>${a.docs.map((d) => `<li><a href="${gh(d)}"><code>${esc(d)}</code></a></li>`).join('')}</ul>` : '';
      const playground = a.slug === 'cam' ? `<h2 id="playground">Playground</h2>
<p>Edit the cut profile or the process and the plan updates as you type. Everything runs in your browser; nothing is sent anywhere.</p>
<div id="playground-root" class="playground" data-ready="false"><p class="muted">Loading the playground…</p></div>` : '';
      put(`packages/${p.slug}/${a.slug}/index.html`, layout({
        title: a.title, description: a.summary, crumbs: areaCrumbs, safety: a.safety,
        body: `<h1>${esc(a.title)}</h1>\n<p class="lede">${inline(a.summary)}</p>\n${para(a.intro)}\n${steps}\n${playground}\n${mods}\n${docs}`,
        script: a.slug === 'cam' ? `<script type="module" src="${SITE.base}/assets/playground.js"></script>` : '',
      }));
      for (const m of a.modules) {
        const show = await runExample(m.example, scratch, `${a.slug}-${m.slug}`);
        put(`packages/${p.slug}/${a.slug}/${m.slug}/index.html`, layout({
          title: m.title, description: m.summary, safety: a.safety,
          crumbs: [...areaCrumbs, [m.slug, url(p.slug, a.slug, m.slug)]],
          body: `<h1>${esc(m.title)}</h1>
<p class="lede">${inline(m.summary)}</p>
<pre><code>import … from '${esc(m.import)}';</code></pre>
${para(m.body)}
<h2>Example</h2>
<pre class="code"><code>${esc(shownCode(m.example))}</code></pre>
<h3>What it returned</h3>
${renderShow(show)}
<h2>Limits</h2>
<p>${inline(m.limits)}</p>
<p class="meta"><a href="${gh(m.source)}">Source: <code>${esc(m.source)}</code></a> · <a href="${gh(m.doc)}">Reference: <code>${esc(m.doc)}</code></a></p>`,
        }));
      }
    }
    // Assets: the stylesheet and the playground bundle (CAM modules included).
    put('packages/assets/site.css', await readFile(join(root, 'site/style.css'), 'utf8'));
    const bundle = await build({ entryPoints: [join(root, 'site/playground.js')], bundle: true, write: false, format: 'esm', platform: 'browser', target: ['es2022'], minify: true, legalComments: 'inline' });
    put('packages/assets/playground.js', bundle.outputFiles[0].text);
    for (const [path, content] of pages) {
      await mkdir(dirname(join(out, path)), { recursive: true });
      await writeFile(join(out, path), content);
    }
    return [...pages.keys()].sort();
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--out');
  const outDir = i > 0 ? process.argv[i + 1] : join(root, 'dist/site');
  const written = await buildSite(outDir);
  console.log(`${written.length} files in ${outDir}`);
}
