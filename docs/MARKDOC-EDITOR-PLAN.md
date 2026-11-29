# Markdoc editing: plan for a CodeMirror-first, editor-neutral code base

Status: plan, 2026-11-30. Nothing here is implemented yet.

## Goal

Source-first editing of our Markdoc dialects (`markdoc-ragbaz` profiles, report@1,
research-paper extensions, notation plugins) with highlighting, completion,
inline diagnostics and folding. CodeMirror 6 comes first (Pieces V2, readers);
the same logic must later serve VS Code, Monaco or a ProseMirror view without a
rewrite, and must stay in step with upstream Markdoc with little effort.

The source text stays authoritative. Formatting is never applied automatically.

## What the relevant projects teach

| Project | Lesson we keep | What we avoid |
|---|---|---|
| [markdoc/language-server](https://github.com/markdoc/language-server) (official, MIT, active) | Every feature is built on Markdoc's **public API**: `Markdoc.parse` (AST with line locations), `Markdoc.validate` (errors with ids, levels and locations), `Markdoc.format`, and the schema's `tags`/`attributes`/`matches`. Completion is a few regexes over the text before the cursor plus schema lookups. Features are small independent plugins (completion, validation, folding, formatting, symbols, links). | Its LSP/Node transport inside the browser. |
| [krist7599555/codemirror-lang-markdoc](https://github.com/krist7599555/codemirror-lang-markdoc) (no licence; read only) | `{% … %}` tokenizing can start from Liquid's shape; lint and completion plug into `@codemirror/lint` and `@codemirror/autocomplete`. | Copying code (no licence); a Liquid grammar is not Markdoc's attribute syntax. |
| [segphault/codemirror-rich-markdoc](https://github.com/segphault/codemirror-rich-markdoc) (MIT, 2023) | Optional hybrid view: hide Markdown syntax with a class, render tags as block widgets, source remains the truth. | Its Markdoc 0.2 rendering code. |
| [kalfian/minimal-cms](https://github.com/kalfian/minimal-cms) (no licence; read only) | A source⇄WYSIWYG round trip must keep unknown tags as opaque atoms, and it still drifts (soft breaks, emphasis markers). | A WYSIWYG-first design. |
| Keystatic `fields.markdoc` (MIT) | Mature ProseMirror mapping for a possible later visual view. | Its UI kit (removed from Pieces V2 for weight). |
| `@redocly/markdoc` 0.7.x | The ecosystem forks. | Depending on a fork; we track upstream `@markdoc/markdoc`. |

## Architecture

```
ragbaz-common
  src/markdoc-language/          editor-neutral core (pure functions, no DOM)
    schema.js                    one Markdoc Config from the dialect registry
    analyze.js                   parse + validate + notation diagnostics + folds + tag spans
    complete.js                  tag / attribute / value / variable completion
    positions.js                 line/column <-> offset, UTF-16 aware
  src/markdoc-codemirror/        CodeMirror 6 adapter (thin)
    syntax.js                    @lezer/markdown extension for {% %} tags
    lint.js, complete.js, fold.js, theme.js, rich.js (optional hybrid view)
  tools/markdoc-schema-export.mjs  writes a schema module for the official language server
```

### 1. Core (`markdoc-language`): the only place that knows Markdoc

- **One schema, generated.** `schema(profile)` builds a Markdoc `Config`
  (`tags`, `nodes`, `variables`, `functions`) from `BUILTIN_REGISTRY` and the
  notation plugin registry. The same object is exported as an ESM module for
  `markdoc.config.json`, so VS Code (official server) and the browser validate
  identically.
- **`analyze(source, profile)`** returns plain data shaped like LSP but with
  offsets: `{ diagnostics[{from, to, severity, code, message, source}], folds[{from, to}],
  tags[{name, from, to, attributes}], outline[] }`. It calls `Markdoc.parse` and
  `Markdoc.validate` only, then each notation block's `validate()` (structured
  diagnostics already exist since PR #32) mapped back to source offsets.
- **`complete(source, offset, profile)`** ports the official server's completion
  cases (tag names after `{%`, closing tags, attribute names, `matches` values),
  plus `$variables`, functions and notation formats from the registry.
- **No formatting by default.** `format()` wraps `Markdoc.format` for an explicit
  command only.
- Every function is synchronous and side-effect free, so it can run in a Web
  Worker, in Node (tests, CLI, LSP) or in the page.

### 2. CodeMirror adapter: thin and replaceable

- **Highlighting** is the one piece Markdoc's API cannot supply incrementally, so
  it is a small `@lezer/markdown` extension recognising block and inline
  `{% name attr=… /%}` / `{% /name %}`, strings, numbers, `$variables`, function
  calls and `{% … %}` annotations. Kept deliberately small (target < 200 lines).
- **Lint** (`@codemirror/lint`), **completion** (`@codemirror/autocomplete`) and
  **folding** (`foldService`) call the core; analysis is debounced and can move to
  a Worker for 128 KiB sources.
- **Rich view** (later, optional): decorations in the spirit of
  codemirror-rich-markdoc; notation blocks render through their existing static
  renderer as widgets. Toggleable; never rewrites source.
- Dependencies: `@codemirror/{state,view,language,lint,autocomplete,commands}`,
  `@lezer/markdown`, `@markdoc/markdoc`. All MIT; no UI kit.

### 3. Other editors later, same core

- **VS Code**: official `@markdoc/language-server` with our exported schema; add
  our notation diagnostics either as a small companion server built on the core
  or upstream as a plugin if the server accepts one.
- **Monaco**: providers (`registerCompletionItemProvider`, markers, folding) call
  the core directly; no LSP needed in the browser.
- **ProseMirror/Tiptap**: tags as atom nodes carrying their exact source text;
  only for an optional visual view.

## Plugins and their documentation inside the editor

Lazy-loaded parts (notation plugins, visualization profiles, interactive
adapters) already register through a host registry: fence language → plugin id,
loaded with `import()` (`notation/index.js`, `lazy-notations.js`). The editor uses
that same registry, so a plugin added once is fully integrated without editor
changes.

- **Self-describing descriptors, loaded eagerly; code loaded lazily.** Each
  registry entry gains a small static `editor` block next to its id and formats:
  `summary`, `docs` (a short Markdoc page: purpose, syntax, limits), `examples`
  (insertable source snippets), `attributes` (schema with `matches` values) and
  `formats`. Descriptors are tiny and ship with the core; the plugin module is
  imported only when a document contains its fence or tag, or when the author
  opens its documentation.
- **Completion with documentation.** Opening a fence or a `{%` tag offers every
  registered notation and tag; each item shows its summary, and the detail pane
  renders its `docs` page with the shared renderer. Accepting inserts the first
  example as a snippet with tab stops.
- **Hover and diagnostics link to docs.** Hovering a fence language, tag or
  attribute shows its documentation; every plugin diagnostic carries a `code`
  that links to the matching section of that plugin's docs.
- **Live semantic help after lazy load.** Once a plugin is loaded, `describe()`
  feeds a small inline summary (for example "chess: 41 plies, White to move,
  checkmate") and `validate()` feeds located diagnostics; notation blocks can
  show a static preview widget through `renderStatic`.
- **Insert palette.** One command lists all registered parts grouped by family
  (notations, visualizations, CAD, agreements) with their docs and examples, so
  authors discover features without leaving the source.
- **One documentation source.** The same `docs` pages generate the published
  reference (`docs/NOTATION.md` and the dialect reference), the VS Code hover text
  through the exported schema, and the in-editor help. A test fails when a
  registered plugin lacks docs or an example, or when an example does not
  validate cleanly.
- **Budget-aware.** Loading a plugin respects the existing per-plugin and
  per-document rendering budgets; documentation and examples never execute
  authored code.

## Staying in sync with Markdoc

1. **Public API only.** No forked parser; the core uses the functions the official
   server uses. Highlighting is the single hand-written grammar.
2. **Conformance test for the grammar.** For every corpus file, the tag spans the
   Lezer extension finds must equal the tag spans in `Markdoc.parse`'s AST. A
   Markdoc syntax change fails this test instead of silently mis-highlighting.
3. **Pinned, and probed ahead.** `@markdoc/markdoc` stays exactly pinned (renderer
   uses 0.5.10). A weekly job installs the latest upstream release and runs the
   whole corpus; a failure opens a task instead of breaking authors.
4. **Corpus.** Our dialect fixtures (sci/Tufte, report@1, research paper,
   Heartfulness, Aether), every notation plugin's fixtures, plus edge cases taken
   from upstream's own tests and issues.
5. **Track the official server.** Completion cases and folding semantics are
   ported with a reference to the upstream commit they follow; re-check on its
   releases.
6. **Data-driven dialects.** New tags or attributes land in the registry once and
   appear in completion, validation and VS Code without editor changes.

## Integration with Pieces V2

The V2 editor already isolates storage behind an adapter. Add a matching
**source-editor slot**: `PiecesLabs` takes an optional editor component; the
default stays a `<textarea>`, Pieces and Dash pass the CodeMirror adapter. Same
labels, same 128 KiB limit, same "Previewing never uploads" rule.

## Milestones

| | Scope | Done when |
|---|---|---|
| M1 | Core: `schema`, `analyze`, `complete`, positions; schema export for VS Code | Node tests over the corpus; official server loads the exported schema |
| M2 | CodeMirror adapter: syntax, lint, completion, folding | Conformance test green; browser test; bundle < 250 KB gzip with CodeMirror |
| M3 | Pieces V2 editor slot uses it (Dash + pieces.ragbaz.cc) | V2 browser suites pass with the CodeMirror editor |
| M4 | Plugin descriptors with docs and examples; completion detail, hover, insert palette; lazy plugin load; inline diagnostics and `describe()` summaries; optional Worker | Every registered plugin has docs and a valid example (test); chess/chem fixtures show located errors; 128 KiB source stays responsive |
| M5 | Optional rich view; VS Code companion for notation diagnostics | Toggle never alters bytes (round-trip test) |

## Risks

- Markdoc's AST carries line locations, not columns, for some nodes; the
  position layer must tolerate line-only locations (as the official server does).
- Very large documents: full re-parse per change; debounce and Worker cover it.
- Licences: three useful references have no licence. Use them for ideas only.
