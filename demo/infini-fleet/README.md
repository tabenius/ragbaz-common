# RAGBAZ · Two views of the fleet

A portable example piece for [Infini-canvas](https://github.com/tabenius/artifacts/blob/ed5bd85f3519484c83945b1c93d1b6b6ba4d5409/doc/plans/INFINI-CANVAS.md). [Download the interactive copy](fleet.html) using GitHub’s **Download raw file** button, then open it locally. [Inspect the graph data](fleet.json).

## Branch room · offline multi-agent mind mapping

[Download mindmap.html](mindmap.html) with **Download raw file** and open it locally.
No server, sudo or browser extension needed. The v-BAZ / Crostini example is
illustrative, not evidence that agents ran or agreed.

1. Choose **New map**, name your root and **Save map**. Give each participant
   the same branches.json. For another session, choose New map then Merge JSON.
2. Select a card or pick a parent in the sidebar. Add proposals, questions,
   challenges, evidence or decisions. Names are self-declared, not authentication.
3. Save each copy separately. Merge returned copies and save the combined result.
   Changes are in memory until downloaded. Keep originals for recovery.
4. **Export Infini** creates a view-only mindmap.json for the authorized
   `{% infini src="mindmap.json" view="0" /%}` attachment path. Review all labels
   and names before sharing. Neither export sends data anywhere.

Agent interchange: `{"schema":"ragbaz.infini.branches.v1","nodes":[...]}`.
Append a node such as `{"id":"review1","parent":"client","agent":"Reviewer","kind":"Question","idea":"What survives disconnection?"}`
to the example. For a new map use an existing parent ID and a fresh unique ID.
IDs start with an ASCII letter, then letters, digits, underscores or hyphens
(48 characters total). Agent and idea limits are 32 and 96 UTF-16 units.
One Root has a null parent. Identical records deduplicate. Conflicting IDs,
disconnected branches, cycles and different roots reject the entire merge.
Unknown fields are discarded. Limit: 200 nodes, 256 KiB per input.
The editor records disagreements; it does not dispatch jobs or adjudicate them.
Use arrows/hjkl, +/− and 0 on the canvas. Escape leaves text input.

## Keyboard and appearance

The standalone viewer starts with the map focused. Click a toolbar button or card to return focus to the visible map. Embedded copies wait for interaction. Tab moves through controls normally.

| Key | Action |
|---|---|
| 1 / 2 | Storage / Products |
| H J K L or arrows | Pan left, down, up, right |
| + or = / − | Zoom in / out |
| F / Esc | Toggle fullscreen / exit fullscreen |
| 0 / R | Fit original frame / reset positions and view |
| N | Focus node picker. Use arrows, then Enter to return to the map. |

Controls fade after 2.4 seconds. Move the pointer, tap or tab to a control to reveal them. Blocked fullscreen requests use a viewport-sized fallback.
| T | Cycle Gruvbox Dark, Solarized Light and Monochrome Paper |

The viewer uses [RAGBAZ fragment palettes](https://github.com/tabenius/ragbaz-common/blob/0340a1f47acaa90eb737fdef3f87f0175e076137/packages/fragment/themes.json). The initial light or dark choice follows your device. A manual selection is saved locally when available. Moving cards changes only this tab.

Browser regression coverage runs in `tests/infini-canvas.test.mjs`.

## 01 · Storage and data models

![Four storage and verification lanes](storage.svg)

- **Pieces** (Document revision, Body + attachment refs) → **Export** (Selected representation, Markdoc + media) → **Private store** (Versioned objects, Per-viewer grants) → **Reading copy** (Projected by common, SVG + text alternative)
- **Git repository** (Frog repo identity, Refs + committed bytes) → **rbq Git layer** (Bundle manifest, Base + prerequisites) → **Dash / R2** (Source namespace, Chunks + manifests) → **Fresh restore** (RebSync verification, Compare refs + fsck)
- **Mneme** (Curated assertion, Origin + validity) → **Scope filter** (User, team or repo, Review + authorization) → **Encrypted replica** (Proposed rbq transfer, Revision + tombstone) → **Dash recall** (Authorized projection, Explain conflicts)
- **Rebekah / Frog** (Run + task, Policy input from Ephor) → **WeftMark** (Change set evidence, Explicit bindings) → **Nostoi** (Audit chain, Check trusted head) → **Review** (Operator decision, Record freshness)

Only the Git route was exercised against emulated R2 in [RebSync #69](https://github.com/tabenius/rebsync/pull/69) and [Dash #68](https://github.com/RAGBAZ/ragbaz-dash/pull/68). The other lanes illustrate possible compositions. An audit event can reference a digest without storing the underlying document.

## 02 · Products and terminology

![Four functional groups with three products each](products.svg)

Groups are editorial. Repository namespaces indicate code stewardship. Roles describe responsibilities, without implying legal ownership or reporting lines. Terms include metaphors and related concepts, not interchangeable identifiers.

| Product | Repository or directory | Vocabulary | Role |
|---|---|---|---|
| Pieces | [tabenius/pieces.ragbaz](https://github.com/tabenius/pieces.ragbaz) | Piece · document | Authors compose documents and control sharing. Attachments have their own rights. |
| ragbaz-common | [tabenius/ragbaz-common](https://github.com/tabenius/ragbaz-common) | Markdoc · renderer | Component authors maintain notation contracts, lazy renderers and accessible reading copies. |
| Dash | [RAGBAZ/ragbaz-dash](https://github.com/RAGBAZ/ragbaz-dash) | Dashboard · projection | Operators inspect authorized views, approve pairings and mediate repository access. |
| Frog | [tabenius/frog](https://github.com/tabenius/frog) | Task · assignment | Project maintainers bind work to repository identities and assign tasks. |
| Rebekah | [tabenius/rebekah](https://github.com/tabenius/rebekah) | Run · workspace | Operators coordinate agents, execution environments and review. |
| WeftMark | [tabenius/WeftMark](https://github.com/tabenius/WeftMark) | Weft · woven lineage | Reviewers connect change sets to provenance and evidence. |
| Ephor | [tabenius/BAZ.AI-Governance](https://github.com/tabenius/BAZ.AI-Governance) | Overseer · Glither | Policy owners define constraints and human review. Ephor is the working fleet name here. |
| Nostoi | [tabenius/nostoi](https://github.com/tabenius/nostoi) | Returns · chain head | Auditors verify chain consistency against a trusted head. Integrity alone cannot prove truth. |
| Mneme | [tabenius/mneme](https://github.com/tabenius/mneme) | Memory · assertion | Knowledge curators preserve attribution, uncertainty and conflicting claims. |
| rbq / RebSync | [tabenius/rebsync](https://github.com/tabenius/rebsync) | RBQ · CLI / engine | Device owners select, transfer and restore snapshots. rbq is the command-line interface. |
| Artifacts | [tabenius/artifacts](https://github.com/tabenius/artifacts) | Collection · package | Maintainers preserve shared plans, contracts and qualification examples. |
| Forge | [tabenius/artifacts/tree/main/Forge](https://github.com/tabenius/artifacts/tree/main/Forge) | Workshop · CI | Builders organize runs and observations. Forge lives within the artifacts repository. |
