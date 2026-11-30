// Editor-neutral Markdoc language support for the ragbaz dialects and notation
// plugins (docs/MARKDOC-EDITOR-PLAN.md, milestone M1). No DOM, no editor types:
// CodeMirror, Monaco or a language server adapt these plain results.
export { editorSchema, markdocConfig, languageServerModule } from './schema.js';
export { analyze, notationDiagnostics, ANALYSIS_LIMITS } from './analyze.js';
export { complete, hover, insertables } from './complete.js';
export { TAG_DOCS, NOTATION_DOCS } from './docs.js';
export { lineIndex, lineRange } from './positions.js';
