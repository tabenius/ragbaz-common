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

The registry refuses unknown plugin ids, conflicting formats, formats that
collide with visualization profiles, and loaded modules whose `id`/`formats`
do not match their descriptor. Documents can never name a module or URL.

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
  The host calls `tick()` from its own frame loop.
- `agents.js` — weak reference agents (random, greedy, feed) for exercising
  the clock; not chess engines.

`demo/chess-clock/` is a host page: board with arrow-key and hjkl
navigation, scoresheet export as a `pgn` fence, and a transport-neutral bridge
(`BroadcastChannel('ragbaz-chess')` or the embedding page) where external
agents send `{ragbaz:'chess', type:'move', side, move}` and receive snapshots.
The bridge has no authority of its own: every message goes through the clock's
checks, and only sides set to "Bridge" accept remote moves. It is a demo
transport, not an authenticated agent protocol.
