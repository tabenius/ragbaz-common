# Notation plugins for markdoc-ragbaz

Typesetting for specialist notations, written as ordinary fenced blocks and
rendered to static, allowlisted HTML/SVG. Each discipline is a small plugin
module; a host enables plugins, and each plugin's module is imported only
when a document actually uses one of its fence languages.

```js
import { renderDocument } from '@ragbaz/common/content/markdoc-ragbaz';
import { createNotationRegistry } from '@ragbaz/common/content/notation';
import '@ragbaz/common/content/notation/styles.css';

const notations = createNotationRegistry();           // all built-ins; or { enabled: ['chess', 'chem'] }
const { html, usedNotations } = await renderDocument(source, { notations });
```

`options.notations` must be a registry; reuse one across renders so loaded
modules are cached. `markdoc-ragbaz.js` does not import the notation layer, so
bundles that never create a registry (such as the standalone reader) contain
none of it. Without `notations`, fences stay inert `<pre><code>` as before.

## Built-in plugins

| Plugin | Fences | Inline | Attributes | Notes |
|---|---|---|---|---|
| `chess` | `chess`, `pgn` | `` `san: Nf3` `` | chess: `@fen @flip @highlight @caption`; pgn: `@fen @final @caption` | Every move is replayed through `src/chess/engine.js`; the first illegal move stops validation visibly. A comment holding only `#` places a diagram. `[%clk]` times are shown. |
| `chem` | `chem` | `` `chem: H2SO4` `` | `@caption` | Counts, `^2+` charges, `*` hydrate dot, `->`, `<=>`, `->[Δ]` conditions. |
| `chords` | `chords` | — | `@strings @caption` | `Am x02210 x02310` (name, frets, optional fingering); comma form `0,7,6,7,8,x` for high frets. |
| `drums` | `drums` | — | `@bpm @resolution @signature @caption` | `HH \| x-x-o- \|`; strokes `x X g o f -`. Interactive: playback adapter. |
| `staff` | `staff` | — | `@clef @time @caption` | `C4 F#4:8 Bb3:2. r:4 \| ... \|\|`. One melodic line, no beams/ties/key signatures. |
| `graph` | `graph` | — | `@caption` | `A -> B : label`, `A <-> B`, `A -- B`. ≤ 40 nodes; use the cytoscape visualization profile for data graphs. |
| `subtitles` | `srt`, `vtt`, `subtitles` | — | `@max-cps @caption` | Timed table with overlap and reading-speed warnings. Only `<i> <b> <u>` survive in cue text. Interactive: scrub player. |
| `comic` | `comic` | — | `@columns @caption` | `> caption`, `[scene]`, `Name: line`, `Name: (thought)`, `---` between panels. Text only. |

Attributes are leading `@name value` lines inside the fence. Unknown or
duplicate attributes are refused, because Markdoc fence annotations are refused
by this dialect.

## Plugin contract

A registry descriptor is host code:

```js
{ formats: ['chem'], inline: ['chem'], interactive: [], load: () => import('./chem.js') }
```

The loaded module exports `plugin` (or `default`):

```js
{ id, version, formats, attributes: { [format]: [names] },
  render(format, body, attributes, { diagnose }) → tree,
  renderInline?(prefix, text, { diagnose }) → tree }
```

Trees are `{ name, attributes, children }`. The renderer re-checks every
element and attribute against its allowlists, so a plugin cannot emit
scripts, styles, event handlers, links or unknown elements. Throwing
(`Notation refused: …`) produces a visible refusal and a diagnostic; calling
`diagnose(message)` reports a problem while keeping a partial rendering
(used for a game score that stops at an illegal move).

The registry copies and freezes descriptors, and refuses unknown plugin ids,
conflicting formats, interactive formats outside a plugin's formats, formats
that collide with visualization profiles, and loaded modules whose `id`,
`version`, exact `formats`, attribute map or inline handler do not match their
descriptor. Documents can never name a module or URL. Plugin modules are
trusted host code: the allowlists limit what they emit, not what they execute.

### Budgets

Source size is bounded by the document limit, but one line can expand into a
lot of output, so rendering is budgeted (`NOTATION_LIMITS`): 20,000 elements
and 200,000 characters per block, 80,000 elements and 800,000 characters per
document. Chess also caps a block at 600 half-moves and 16 placed diagrams.
Exceeding a budget refuses that block visibly with a diagnostic; earlier blocks
still render. Plugins stay off unless a host passes a registry.

### Semantic contract (optional, implemented for chess)

A plugin may add a semantic model beside `render`. The members come as a set,
checked when the module loads:

```js
model: { schema: 'ragbaz.notation.chess/1', scope: { [format]: 'what validation checks and does not' } },
parse(format, body, attributes) → model,   // bounded plain JSON carrying `schema`
validate?(model) → [{ code, severity: 'error'|'warning'|'info', message, location? }],
describe?(model) → { title?, summary, counts },
renderStatic(model, { format }) → tree,     // output identical to `render`
exportData?(model) → { schema, … },
capabilities?: [{ capability, level: 'require'|'degrade', scope: 'screen'|'print'|'all', reason, fallback? }],
```

For a plugin with a model, rendering is parse → validate → renderStatic: an
`error` diagnostic refuses the block, a `warning` renders it with a diagnostic.
`registry.analyze(format, source)` runs parse, validate and describe without
producing markup, for hosts that need what a block asserts. Capabilities use
Fragment's vocabulary (`CAPABILITIES`); drums and subtitles declare
`interaction: degrade`, because their static output is complete.

The chess model (`ragbaz.notation.chess/1`) holds positions as FEN and squares
as names: the start position, every ply (SAN, from/to, resulting FEN, clock,
elapsed time and source when the PGN records them), comments, variations,
diagram markers, tags, result, final position and the first illegal move, if
any. `exportData` returns the moves, positions and a PGN that replays to the
same final position; `complete: false` marks a game cut short by an illegal
move. Validation scope is stated per format: legality of moves from the stated
start, not who played, when, or whether the result is true.

### Identities for build reports

`renderDocument` returns `notationPlugins: [{ id, version, formats, model?,
capabilities? }]` for the plugins that actually rendered, and `notationBlocks`
with one record per fence: `{ index, format, plugin, version, model, scope,
outcome: 'rendered'|'partial'|'refused', sourceSHA256 }`. Records carry
identities and digests, never source text. Build reports include both when a
host enabled notations, so a publication manifest can record exactly which
code typeset which bytes (see PR #31's release model).

## Interactive adapters (host side)

For `interactive` formats the static figure is still complete. The renderer
adds an inert `<div data-notation="format">` and a `<template
data-notation-spec="format">` holding the fence source as text. A host can
enhance them with `demo/markdoc-ragbaz/lazy-notations.js`:

```js
import { createLazyNotationHost } from './lazy-notations.js';
const adapters = createLazyNotationHost();
await adapters.mount(paper);   // imports only the adapters this page needs
await adapters.dispose(paper); // before replacing the manuscript
```

Adapters re-parse the template source with the same plugin parser and build
their controls with DOM APIs (no `innerHTML`). Drum audio only starts from a
click. Controls and the subtitle screen are hidden in print.

The portable standalone reader is unchanged and does not enable notations; it
keeps its frozen single-file runtime. Enabling notations there is a separate,
reviewable change (bundle size, licence gates, reproducible hashes).

## Chess clock

`src/chess/` holds library-free rules and timing used by the `chess` plugin
and by the demo clock:

- `engine.js` — FEN, legal moves (perft-tested), SAN/UCI/figurine parsing.
- `pgn.js` — tokenizer, validated replay, export with `[%clk] [%emt] [%src]`.
- `clock.js` — `createChessClock({ now })`, a pure state machine: Fischer,
  Bronstein or no increment; plain clock or rule-checked move log; rituals
  (handshake, touch-move, SHA-256 seal, arbiter claims) recorded in the PGN.
  The host calls `tick()` from its own frame loop. Snapshots are frozen
  copies. The seal is a digest of the finished scoresheet, not an arbiter
  signature or verified provenance; a digest computed for a game that was
  reset, taken back or reconfigured meanwhile is discarded.
- Rule scope: checkmate, stalemate, threefold repetition (en passant counted
  only when a legal capture exists) and the 50-move rule as automatic claims,
  flag fall, resignation and agreed draws. A flag against a bare king draws;
  other insufficient-material cases, dead positions and the automatic
  fivefold/75-move rules are not implemented.
- `agents.js` — weak reference agents (random, greedy, feed) for exercising
  the clock; not chess engines.

`demo/chess-clock/` is a host page: board with arrow-key and hjkl
navigation, scoresheet export as a `pgn` fence, and an opt-in demo bridge. When
enabled it opens `BroadcastChannel('ragbaz-chess:<match>')` with a random
128-bit match id; every message must carry `protocol: 'ragbaz-chess/1'` and
that `match`, and malformed or foreign envelopes are ignored without a reply.
An embedding parent is used only if the host sets `EMBED_ORIGIN`, and then only
that origin is posted to or heard. The bridge has no authority of its own:
every message goes through the clock's checks and only sides set to "Bridge"
accept remote moves. It is unauthenticated (anyone on the origin with the match
id can send moves) and must not be reused as an agent protocol.
