// CodeMirror 6 adapter for the editor-neutral Markdoc core (plan milestone M2).
// Thin by design: syntax highlighting is the only grammar here; lint, completion
// and folding call ../markdoc-language. Source text is never rewritten.
import { StateField } from '@codemirror/state';
import { foldService, syntaxHighlighting, HighlightStyle, Language, LanguageSupport, defineLanguageFacet } from '@codemirror/language';
import { linter } from '@codemirror/lint';
import { autocompletion } from '@codemirror/autocomplete';
import { parser as markdownParser, GFM } from '@lezer/markdown';
import { tags as t } from '@lezer/highlight';
import { analyze, notationDiagnostics, complete, editorSchema } from '../markdoc-language/index.js';
import { markdocTags } from './syntax.js';
import { markdocHover, markdocPalette, renderDocs } from './docs-ui.js';

export { markdocTags } from './syntax.js';
export { openInsertPalette, renderDocs, markdocHover, markdocPalette } from './docs-ui.js';

// Markdown + GFM + Markdoc tags straight from @lezer/markdown. @codemirror/lang-markdown
// would also pull in HTML/CSS/JavaScript highlighters for embedded code.
export const markdocLanguage = new Language(defineLanguageFacet({ commentTokens: { block: { open: '<!--', close: '-->' } } }), markdownParser.configure([GFM, markdocTags]), [], 'markdoc');

/** Analysis of the current document, recomputed only when the text changes. */
export function analysisField(schema) {
  return StateField.define({
    create: state => analyze(state.doc.toString(), schema),
    update: (value, tr) => (tr.docChanged ? analyze(tr.state.doc.toString(), schema) : value),
  });
}

/** Lint source: Markdoc diagnostics at once, notation diagnostics after their plugins load. */
export function markdocLintSource(schema, field, { notations = true } = {}) {
  return async view => {
    const analysis = view.state.field(field);
    const all = notations ? [...analysis.diagnostics, ...await notationDiagnostics(analysis, schema)] : analysis.diagnostics;
    const length = view.state.doc.length;
    return all.map(d => ({ from: Math.min(d.from, length), to: Math.min(Math.max(d.to, d.from), length), severity: d.severity, message: d.message, source: d.source, ...(d.code ? { markClass: `cm-markdoc-${d.code.replace(/[^\w-]/g, '-')}` } : {}) }));
  };
}

const KIND = { tag: 'type', attribute: 'property', notation: 'namespace' };
/** Completion source mapping the core's options to CodeMirror completions. */
export function markdocCompletionSource(schema) {
  return context => {
    const result = complete(context.state.doc.toString(), context.pos, schema);
    if (!result) return null;
    return { from: result.from, to: result.to, options: result.options.map(o => ({ label: o.label, type: KIND[o.kind] ?? 'text', detail: o.detail, ...(o.apply ? { apply: o.apply } : {}), ...(o.info ? { info: () => renderDocs(o.info) } : {}) })) };
  };
}

export const markdocHighlightStyle = HighlightStyle.define([
  { tag: t.processingInstruction, color: 'var(--markdoc-tag-mark, #7a6a52)' },
  { tag: t.tagName, color: 'var(--markdoc-tag-name, #5b4a8a)', fontWeight: '600' },
  { tag: t.attributeName, color: 'var(--markdoc-attribute, #2f6b5b)' },
  { tag: [t.string, t.literal], color: 'var(--markdoc-string, #8a4b2a)' },
  { tag: t.variableName, color: 'var(--markdoc-variable, #2a5f8a)' },
]);

/**
 * Everything for a CodeMirror editor: Markdown with Markdoc tags, highlighting,
 * lint, completion and folding for the ragbaz dialects and notation plugins.
 * @param {{ schema?: object, notations?: boolean, lintDelay?: number }} [options]
 */
export function markdocRagbaz({ schema = editorSchema(), notations = true, lintDelay = 400 } = {}) {
  const field = analysisField(schema);
  return [
    new LanguageSupport(markdocLanguage),
    syntaxHighlighting(markdocHighlightStyle),
    field,
    linter(markdocLintSource(schema, field, { notations }), { delay: lintDelay }),
    autocompletion({ override: [markdocCompletionSource(schema)] }),
    markdocHover(schema),
    markdocPalette(schema),
    foldService.of((state, lineStart, lineEnd) => {
      const fold = state.field(field).folds.find(f => f.from >= lineStart && f.from <= lineEnd);
      return fold && fold.to > fold.from ? { from: fold.from, to: fold.to } : null;
    }),
  ];
}
