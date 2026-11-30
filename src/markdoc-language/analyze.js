// Editor-neutral analysis of a Markdoc document: diagnostics, tags, fences and
// folding ranges, using only Markdoc's public API (as the official language
// server does). Synchronous and side-effect free; notation checks are separate
// and async because plugins load lazily.
import Markdoc from '@markdoc/markdoc';
import { TOKENIZER_DEFAULTS } from '../content/markdoc.js';
import { checkDiagnostics } from '../content/notation/index.js';
import { lineIndex, lineRange } from './positions.js';
import { markdocConfig } from './schema.js';

export const ANALYSIS_LIMITS = Object.freeze({ bytes: 1_000_000, diagnostics: 500 });
const SEVERITY = { critical: 'error', error: 'error', warning: 'warning', info: 'info', debug: 'info' };

export function analyze(source, schema) {
  const text = String(source ?? '');
  if (new TextEncoder().encode(text).length > ANALYSIS_LIMITS.bytes) {
    return { diagnostics: [{ from: 0, to: 0, severity: 'error', code: 'document-too-large', message: 'Document exceeds 1 MB; analysis skipped.', source: 'markdoc' }], tags: [], fences: [], folds: [] };
  }
  const index = lineIndex(text);
  const ast = Markdoc.parse(new Markdoc.Tokenizer(TOKENIZER_DEFAULTS).tokenize(text));
  const tags = [], fences = [], folds = [];
  const formats = new Map(schema.notations.flatMap(n => n.formats.map(format => [format, n.id])));

  for (const node of ast.walk()) {
    const lines = node.lines ?? [];
    if (!lines.length) continue;
    if (node.type === 'tag') {
      const opening = lineRange(index, lines[0], node.inline ? `{% ${node.tag}` : undefined);
      const closing = lines.length >= 4 ? lineRange(index, lines[2]) : null;
      tags.push({ name: node.tag, inline: !!node.inline, from: opening.from, to: closing ? closing.to : opening.to, attributes: { ...node.attributes } });
      if (!node.inline && lines.length >= 4 && lines[2] - 1 > lines[0]) folds.push({ from: index.end(lines[0]), to: index.end(lines[2] - 1) });
    } else if (node.type === 'fence') {
      const [first, last] = [lines[0], lines[lines.length - 1]];
      const language = node.attributes.language ?? '';
      fences.push({
        language, plugin: formats.get(language) ?? null, attributes: { ...node.attributes },
        from: index.start(first), to: index.end(Math.max(first, last - 1)),
        contentFrom: index.start(first + 1), contentTo: index.end(Math.max(first, last - 2)),
        content: node.attributes.content ?? '',
      });
      if (last - 2 > first) folds.push({ from: index.end(first), to: index.end(last - 2) });
    }
  }

  const seen = new Set();
  const diagnostics = [];
  for (const error of Markdoc.validate(ast, markdocConfig(schema))) {
    const line = error.location?.start?.line ?? error.lines?.[0] ?? 0;
    const key = `${line}:${error.error.id}:${error.error.message}`;
    if (seen.has(key) || diagnostics.length >= ANALYSIS_LIMITS.diagnostics) continue;
    seen.add(key);
    const tagName = /'([\w-]+)'/.exec(error.error.message)?.[1];
    const range = lineRange(index, line, tagName ? `{% ${tagName}` : undefined);
    diagnostics.push({ ...range, severity: SEVERITY[error.error.level] ?? 'error', code: error.error.id, message: error.error.message, source: 'markdoc' });
  }
  return { diagnostics, tags, fences, folds };
}

/**
 * Validate notation blocks with their (lazily loaded) plugins. Plugin
 * diagnostics carry domain locations (e.g. a chess ply), so they are attached
 * to the whole block, with the location kept for display.
 */
export async function notationDiagnostics(analysis, schema, { load = id => schema.notations.find(n => n.id === id)?.load() } = {}) {
  const out = [];
  for (const fence of analysis.fences) {
    if (!fence.plugin) continue;
    let plugin;
    try { const module = await load(fence.plugin); plugin = module?.default ?? module?.plugin ?? module; }
    catch { out.push({ from: fence.from, to: fence.to, severity: 'warning', code: 'notation.unavailable', message: `The ${fence.plugin} notation could not be loaded.`, source: fence.plugin }); continue; }
    if (typeof plugin?.parse !== 'function' || typeof plugin?.validate !== 'function') continue;
    try {
      const model = plugin.parse(fence.language, fence.content, fence.attributes);
      for (const d of checkDiagnostics(plugin.validate(model))) {
        out.push({ from: fence.from, to: fence.to, severity: d.severity, code: d.code, message: d.message, source: fence.plugin, ...(d.location ? { location: d.location } : {}) });
      }
    } catch (error) {
      out.push({ from: fence.from, to: fence.to, severity: 'error', code: `${fence.plugin}.refused`, message: String(error?.message ?? error).slice(0, 300), source: fence.plugin });
    }
  }
  return out;
}
