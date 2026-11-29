// Notation plugin registry with lazy loading. The host decides which plugins
// exist and are enabled; a document only names fence languages. A plugin
// module is imported the first time a document actually uses one of its
// formats, and never because of a URL or attribute inside the document.
import { el, splitHeader } from './tree.js';

/** Built-in plugins. `formats` are fence languages, `inline` are prefixes of
 * inline code spans (e.g. `chem: H2O`). `interactive` formats may be enhanced
 * by a host adapter after mount; their static rendering is always complete. */
export const NOTATION_PLUGINS = Object.freeze({
  chess: Object.freeze({ formats: ['chess', 'pgn'], inline: ['san'], interactive: [], load: () => import('./chess.js') }),
  chem: Object.freeze({ formats: ['chem'], inline: ['chem'], interactive: [], load: () => import('./chem.js') }),
  chords: Object.freeze({ formats: ['chords'], inline: [], interactive: [], load: () => import('./chords.js') }),
  drums: Object.freeze({ formats: ['drums'], inline: [], interactive: ['drums'], load: () => import('./drums.js') }),
  staff: Object.freeze({ formats: ['staff'], inline: [], interactive: [], load: () => import('./staff.js') }),
  graph: Object.freeze({ formats: ['graph'], inline: [], interactive: [], load: () => import('./graph.js') }),
  subtitles: Object.freeze({ formats: ['srt', 'vtt', 'subtitles'], inline: [], interactive: ['srt', 'vtt', 'subtitles'], load: () => import('./subtitles.js') }),
  comic: Object.freeze({ formats: ['comic'], inline: [], interactive: [], load: () => import('./comic.js') }),
});

export const NAME = /^[a-z][a-z-]{0,30}$/;

/** Render budgets. Source bytes are bounded by the document limit, but one
 * source line can expand into many elements (e.g. repeated diagram markers),
 * so output is budgeted per block and per document. Exceeding a budget is a
 * visible refusal, never a silent truncation. */
export const NOTATION_LIMITS = Object.freeze({ blockNodes: 20_000, blockText: 200_000, documentNodes: 80_000, documentText: 800_000 });

export function createNotationBudget(limits = NOTATION_LIMITS) {
  let nodes = 0, text = 0;
  return {
    /** Count a rendered tree against the budgets; throws a refusal when over. */
    charge(tree, label) {
      let n = 0, t = 0;
      const stack = [tree];
      while (stack.length) {
        const node = stack.pop();
        if (typeof node === 'string') { t += node.length; continue; }
        if (!node || typeof node !== 'object') continue;
        if (++n > limits.blockNodes) throw new Error(`Notation refused: ${label} block exceeds ${limits.blockNodes} elements`);
        for (const value of Object.values(node.attributes || {})) t += String(value).length;
        if (t > limits.blockText) throw new Error(`Notation refused: ${label} block exceeds ${limits.blockText} characters of output`);
        for (const child of node.children || []) stack.push(child);
      }
      if ((nodes += n) > limits.documentNodes || (text += t) > limits.documentText) throw new Error(`Notation refused: document notation budget exceeded (${limits.documentNodes} elements, ${limits.documentText} characters)`);
      return { nodes: n, text: t };
    },
    used: () => ({ nodes, text }),
  };
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** Copy and validate a descriptor so later mutation of the caller's object
 * cannot change what the registry trusts. */
function descriptor(id, d) {
  const list = (value, name) => {
    if (value === undefined) return Object.freeze([]);
    if (!Array.isArray(value) || value.length > 16 || value.some((x) => typeof x !== 'string' || !NAME.test(x)) || new Set(value).size !== value.length) throw new Error(`Invalid notation plugin descriptor: ${id}.${name}`);
    return Object.freeze([...value]);
  };
  if (!NAME.test(id) || !d || typeof d !== 'object' || typeof d.load !== 'function') throw new Error(`Invalid notation plugin descriptor: ${id}`);
  const formats = list(d.formats, 'formats'), inline = list(d.inline, 'inline'), interactive = list(d.interactive, 'interactive');
  if (!formats.length && !inline.length) throw new Error(`Invalid notation plugin descriptor: ${id} declares no formats`);
  if (interactive.some((f) => !formats.includes(f))) throw new Error(`Invalid notation plugin descriptor: ${id}.interactive must be among its formats`);
  return Object.freeze({ formats, inline, interactive, load: d.load });
}

/** Host-owned registry. `enabled` is `true` (all) or a list of plugin ids;
 * `plugins` may add host plugins with the same descriptor shape. Plugin code
 * is trusted host code: the renderer's allowlists limit what it can emit, but
 * they are not a sandbox for the module itself. */
export function createNotationRegistry({ enabled = true, plugins = NOTATION_PLUGINS } = {}) {
  const ids = enabled === true ? Object.keys(plugins) : enabled;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string' || !Object.prototype.hasOwnProperty.call(plugins, id))) throw new Error(`Unknown notation plugin: ${[].concat(ids).filter((id) => !Object.prototype.hasOwnProperty.call(plugins, id)).join(', ')}`);
  const table = new Map(ids.map((id) => [id, descriptor(id, plugins[id])]));
  const byFormat = new Map(), byInline = new Map(), cache = new Map();
  for (const [id, d] of table) {
    for (const f of d.formats) { if (byFormat.has(f)) throw new Error(`Conflicting notation format: ${f}`); byFormat.set(f, id); }
    for (const p of d.inline) { if (byInline.has(p)) throw new Error(`Conflicting inline notation: ${p}`); byInline.set(p, id); }
  }

  async function load(id) {
    if (!cache.has(id)) {
      const d = table.get(id);
      cache.set(id, Promise.resolve().then(d.load).then((module) => {
        const plugin = module?.plugin || module?.default;
        // The loader is host code, but the module must still match its descriptor exactly.
        const ok = plugin && plugin.id === id && typeof plugin.version === 'string' && typeof plugin.render === 'function'
          && Array.isArray(plugin.formats) && sameSet(plugin.formats, d.formats)
          && (!d.inline.length || typeof plugin.renderInline === 'function')
          && Object.entries(plugin.attributes || {}).every(([f, names]) => d.formats.includes(f) && Array.isArray(names) && names.every((x) => NAME.test(x)));
        if (!ok) throw new Error(`Notation plugin ${id} does not match its descriptor`);
        const attributes = Object.freeze(Object.fromEntries(Object.entries(plugin.attributes || {}).map(([f, names]) => [f, Object.freeze([...names])])));
        return Object.freeze({ id, version: plugin.version, formats: d.formats, attributes, interactive: d.interactive, render: plugin.render, ...(plugin.renderInline ? { renderInline: plugin.renderInline } : {}) });
      }).catch((error) => { cache.delete(id); throw error; }));
    }
    return cache.get(id);
  }

  return {
    createBudget: (limits) => createNotationBudget(limits),
    scan: (ast) => scanNotations(ast),
    inlineNotation: (content) => inlineNotation(content),
    renderFence: (plugin, format, source, options) => renderNotationFence(plugin, format, source, options),
    renderInline: (plugin, prefix, text, options) => renderNotationInline(plugin, prefix, text, options),
    formats: () => [...byFormat.keys()],
    inlinePrefixes: () => [...byInline.keys()],
    pluginFor: (format) => byFormat.get(format) || null,
    loaded: () => [...cache.keys()],
    /** Load only the plugins needed for the given formats and inline prefixes. */
    async resolve({ formats = [], inline = [] } = {}) {
      const wanted = new Set([...formats].map((f) => byFormat.get(f)).concat([...inline].map((p) => byInline.get(p))).filter(Boolean));
      const entries = await Promise.all([...wanted].map(async (id) => [id, await load(id)]));
      const modules = new Map(entries);
      return {
        fence: (format) => (byFormat.has(format) ? modules.get(byFormat.get(format)) || null : null),
        inline: (prefix) => (byInline.has(prefix) ? modules.get(byInline.get(prefix)) || null : null),
      };
    },
  };
}

const INLINE = /^([a-z][a-z-]{0,30}):\s+(.+)$/s;
/** Parse `prefix: text` inline code. */
export const inlineNotation = (content) => { const m = INLINE.exec(String(content ?? '')); return m ? { prefix: m[1], text: m[2] } : null; };

/** Which formats and inline prefixes a parsed Markdoc AST uses. Pure. */
export function scanNotations(ast) {
  const formats = new Set(), inline = new Set();
  const visit = (node) => {
    if (node.type === 'fence' && typeof node.attributes?.language === 'string') formats.add(node.attributes.language);
    if (node.type === 'code') { const m = inlineNotation(node.attributes?.content); if (m) inline.add(m.prefix); }
    for (const child of node.children || []) visit(child);
  };
  visit(ast);
  return { formats, inline };
}

/** Render a fence through its plugin and wrap it in a consistent figure.
 * Interactive formats additionally carry an inert marker and their source in a
 * template, for a host adapter; the static tree stays the complete reading. */
export function renderNotationFence(plugin, format, source, { diagnose = () => {}, budget = createNotationBudget() } = {}) {
  const { attributes, body } = splitHeader(source, plugin.attributes?.[format] || []);
  const tree = plugin.render(format, body, attributes, { diagnose });
  budget.charge(tree, format);
  const interactive = plugin.interactive.includes(format)
    ? [el('div', { 'data-notation': format }, []), el('template', { 'data-notation-spec': format }, [source])]
    : [];
  return el('figure', { class: `notation ${format}` }, [...(tree.name === 'figure' ? tree.children : [tree]), ...interactive]);
}

export function renderNotationInline(plugin, prefix, text, { diagnose = () => {}, budget = createNotationBudget() } = {}) {
  if (typeof plugin.renderInline !== 'function') throw new Error(`Notation plugin ${plugin.id} has no inline form`);
  const tree = el('span', { class: `notation-inline ${prefix}` }, [plugin.renderInline(prefix, String(text).slice(0, 400), { diagnose })]);
  budget.charge(tree, prefix);
  return tree;
}
