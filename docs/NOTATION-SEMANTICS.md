# Notation plugins as a semantic layer — proposal

Status: proposal, 2026-11-29, for review alongside PR #30 (notation plugins) and
PR #31 (publication foundation). Steps 2–4 of the sequence below are now
implemented additively (chess model, capabilities, per-block provenance);
see docs/NOTATION.md. The rest remains a proposal. It
answers the RAGBAZ Library handoff's request to evaluate a semantic plugin
contract against what already exists, before building anything.

## What exists today (implemented, PR #30)

| Stage | Current form | Where |
|---|---|---|
| Discovery | Host registry; fence language → plugin id; lazy `import()` | `notation/index.js` |
| Parse | Per plugin, internal: `parsePGN`, `parseDrums`, `parseCues`, `parseGraph`… | each plugin |
| Semantic validation | Chess replays every move through the rules engine; others check structure | each plugin |
| Diagnostics | `throw` = visible refusal; `diagnose()` = partial render with a warning | `renderNotationFence` |
| Static render | Element tree → renderer allowlists → HTML/SVG | `plugin.render` |
| Budgets | Per block and per document, plus per-plugin work caps | `NOTATION_LIMITS` |
| Interactive enhancement | Inert marker + source template; host adapters load lazily | `lazy-notations.js`, Dash players |
| Provenance | `notationPlugins: [{id, version, formats}]` in results and build reports | `renderDocument`, build report |

What is missing is a **separate semantic model**: parsing and validation are
fused with rendering, so a host cannot ask "what does this block assert?"
without rendering it, and a model cannot be exported or attested.

## Proposed contract, mapped onto the current one

The handoff's sketch — `parse → validate → describe → renderStatic → exportData`
plus declared capabilities — fits the current registry if added as **optional
members of the same plugin object**, with today's `render` kept as the
compatibility path:

```js
{
  id, version, formats, attributes,              // unchanged
  model: { schema: 'ragbaz.notation.chess/1' },  // semantic model identity
  parse(format, body, attributes) → model,       // pure, bounded, no output
  validate(model) → Diagnostic[],                // scope stated per plugin
  describe(model) → { title?, summary, counts }, // safe, small metadata
  renderStatic(model, context) → tree,           // = today's render, on a model
  exportData?(model) → { schema, data },         // portable, JSON-compatible
  capabilities: [{ capability, level, scope, reason }],
  render(format, body, attributes, ctx) → tree,  // kept; defined as parse+validate+renderStatic
}
```

Rules that keep this conservative:

- **Validation scope is declared, not implied.** Chess "validate" means legal
  moves from the stated start; it does not adjudicate disputed results or check
  that a game was actually played. A rendering result is not a verification
  result, and neither is an attestation.
- **Diagnostics are data.** `{ code, severity, message, location }`, with
  location as a line/column in the fence or a model path. They must not echo
  private text into build reports beyond what the author's own source contains;
  reports for public projections are computed on the projection's bytes only.
- **Models are bounded JSON.** The same limits as Fragment's authoring profile
  (finite numbers, safe integers, depth, size); no functions or references to
  external resources.
- **`exportData` is optional** and versioned by `model.schema`. For chess the
  natural exports already exist (PGN, FEN per position); for subtitles, the cue
  list; for drums, the step matrix.

## Compatibility with existing contracts

- **Fragment capability constraints.** Fragment already defines
  `capability ∈ {color, monochrome, portrait, landscape, mouse, touch, keyboard,
  animation, interaction, internet, storage}` with `require | degrade` and a
  scope. Notation plugins should declare in that vocabulary rather than invent
  one: drums `interaction: degrade` (static grid is complete), subtitles
  `interaction: degrade`, chess/chem/chords/staff/graph/comic none. Audio has
  no Fragment capability today; propose adding `audio` to Fragment rather than
  defining it here.
- **Visualization profiles** (`visualizations.js`) already follow parse →
  fallback table → static SVG → optional adapter. They are the same shape;
  converging means giving visualizations the same `model.schema`, budgets and
  identities, not merging the two registries. Format names must stay disjoint
  (already enforced).
- **Replicad / Three.js / business charts / evidence inspector** are
  host-owned adapters over validated data. They fit as `interactive` adapters
  of a semantic plugin; their privileged execution (CAD kernels, WebGL) stays
  outside the plugin and outside authored documents.
- **Standalone and offline readers** keep static output and original source,
  so a future reader without any runtime can still inspect a document. They do
  not enable notations today; enabling them is a separate, reviewed change
  (bundle size, licence gates, reproducible hashes).
- **Build reports / PR #31 / Nostoi.** `notationPlugins` is the first field.
  The next ones, when the model exists: `model.schema`, per-block output digest
  and validation scope. Evidence and attestations stay in Nostoi's formats; a
  build report references them, it does not become a second evidence system.

## Disclosure

A notation block is part of whatever projection contains it. A plugin receives
only the authorized projection's source, never the full revision, and its
diagnostics, `describe` metadata, exported data and adapter templates are
derived from that projection only. Interactive adapter templates carry the
block source; a projection that omits a block must omit its template too —
already true because both come from the same fence.

## Suggested sequence (Claude's scope in the proposed split)

1. Land PR #30 with the review fixes (done on the branch) and keep plugins
   opt-in in every host.
2. Add `parse`/`validate`/`renderStatic` to the chess plugin first, with a
   `ragbaz.notation.chess/1` model and structured diagnostics; keep `render`.
3. Add Fragment-vocabulary `capabilities` to all plugins; propose `audio` in
   Fragment.
4. Extend build reports with per-block `model.schema`, output digest and
   validation scope; test that public-projection reports never contain
   restricted text.
5. One synthetic artifact (e.g. a chess study for the DetCordon pilot's
   training material) through Pieces authoring → render → export → offline
   reading, coordinated with PR #31's adapter pair.

Open questions for the reviewers: whether models should be addressable as
Fragment components; where `audio` belongs; and whether visualization profiles
should adopt `model.schema` in the same release or later.
