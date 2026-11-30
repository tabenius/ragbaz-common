// Editor-neutral analysis of a Markdoc document: diagnostics, tags, fences and
// folding ranges, using only Markdoc's public API (as the official language
// server does). Synchronous and side-effect free; notation checks are separate
// and async because plugins load lazily.
import Markdoc from '@markdoc/markdoc';
import { TOKENIZER_DEFAULTS } from '../content/markdoc.js';
import { analyzeNotation, createNotationRegistry, renderNotationFence } from '../content/notation/index.js';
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
 * Validate notation blocks through the notation registry (the renderer's own
 * path: `@attribute` header lines, budgets, semantic models), loading only the
 * plugins this document uses. Plugin diagnostics carry domain locations (for
 * example a chess ply), so they are attached to the whole block. Plugins with a
 * semantic model also contribute their `describe()` summary as an info note.
 */
export async function notationDiagnostics(analysis, schema, { registry = createNotationRegistry({ enabled: schema.notations.map(n => n.id) }) } = {}) {
  const fences = analysis.fences.filter(fence => fence.plugin);
  if (!fences.length) return [];
  let resolved;
  try { resolved = await registry.resolve({ formats: [...new Set(fences.map(fence => fence.language))] }); }
  catch { return fences.map(fence => ({ from: fence.from, to: fence.to, severity: 'warning', code: 'notation.unavailable', message: `The ${fence.plugin} notation could not be loaded.`, source: fence.plugin })); }
  const out = [];
  for (const fence of fences) {
    const plugin = resolved.fence(fence.language);
    const at = { from: fence.from, to: fence.to, source: fence.plugin };
    const source = fence.content.replace(/\n$/, '');
    try {
      if (plugin.model) {
        const result = analyzeNotation(plugin, fence.language, source);
        for (const d of result.diagnostics) out.push({ ...at, severity: d.severity, code: d.code, message: d.message, ...(d.location ? { location: d.location } : {}) });
        if (result.description?.summary) out.push({ ...at, severity: 'info', code: `${fence.plugin}.summary`, message: [result.description.title, result.description.summary].filter(Boolean).join(': ') });
      } else {
        renderNotationFence(plugin, fence.language, source, { diagnose: message => out.push({ ...at, severity: 'warning', code: `${fence.plugin}.warning`, message: String(message).slice(0, 300) }) });
      }
    } catch (error) {
      out.push({ ...at, severity: 'error', code: `${fence.plugin}.refused`, message: String(error?.message ?? error).slice(0, 300) });
    }
  }
  return out;
}
