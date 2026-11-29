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

const NAME = /^[a-z][a-z-]{0,30}$/;

/** Host-owned registry. `enabled` is `true` (all) or a list of plugin ids;
 * `plugins` may add host plugins with the same descriptor shape. */
export function createNotationRegistry({ enabled = true, plugins = NOTATION_PLUGINS } = {}) {
  const ids = enabled === true ? Object.keys(plugins) : enabled;
  if (!Array.isArray(ids) || ids.some((id) => !Object.prototype.hasOwnProperty.call(plugins, id))) throw new Error(`Unknown notation plugin: ${[].concat(ids).filter((id) => !plugins[id]).join(', ')}`);
  const byFormat = new Map(), byInline = new Map(), cache = new Map();
  for (const id of ids) {
    const d = plugins[id];
    if (!NAME.test(id) || typeof d.load !== 'function') throw new Error(`Invalid notation plugin descriptor: ${id}`);
    for (const f of d.formats || []) { if (!NAME.test(f) || byFormat.has(f)) throw new Error(`Conflicting notation format: ${f}`); byFormat.set(f, id); }
    for (const p of d.inline || []) { if (!NAME.test(p) || byInline.has(p)) throw new Error(`Conflicting inline notation: ${p}`); byInline.set(p, id); }
  }

  async function load(id) {
    if (!cache.has(id)) {
      cache.set(id, Promise.resolve().then(plugins[id].load).then((module) => {
        const plugin = module.plugin || module.default;
        // The loader is host code, but the module must still match its descriptor.
        if (!plugin || plugin.id !== id || typeof plugin.render !== 'function' || (plugin.formats || []).some((f) => !plugins[id].formats.includes(f))) throw new Error(`Notation plugin ${id} does not match its descriptor`);
        return Object.freeze({ ...plugin, interactive: plugins[id].interactive || [] });
      }).catch((error) => { cache.delete(id); throw error; }));
    }
    return cache.get(id);
  }

  return {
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
export function renderNotationFence(plugin, format, source, { diagnose = () => {} } = {}) {
  const { attributes, body } = splitHeader(source, plugin.attributes?.[format] || []);
  const tree = plugin.render(format, body, attributes, { diagnose });
  const interactive = plugin.interactive.includes(format)
    ? [el('div', { 'data-notation': format }, []), el('template', { 'data-notation-spec': format }, [source])]
    : [];
  return el('figure', { class: `notation ${format}` }, [...(tree.name === 'figure' ? tree.children : [tree]), ...interactive]);
}

export function renderNotationInline(plugin, prefix, text, { diagnose = () => {} } = {}) {
  if (typeof plugin.renderInline !== 'function') throw new Error(`Notation plugin ${plugin.id} has no inline form`);
  return el('span', { class: `notation-inline ${prefix}` }, [plugin.renderInline(prefix, text, { diagnose })]);
}
