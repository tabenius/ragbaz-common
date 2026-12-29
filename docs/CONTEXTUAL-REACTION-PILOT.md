# CR-02 / CR-04 — contextual reaction prototype integration

**Proposed · 2026-12-29. Docs only.** Canonical design: [artifacts CR-00](https://github.com/tabenius/artifacts/blob/draft/contextual-reaction-pilot/doc/plans/CONTEXTUAL-REACTION.md) ([draft review](https://github.com/tabenius/artifacts/pull/90)). Do not maintain a second ontology here.

The first component candidate is an opt-in, transport-neutral reaction model with bounded pure reduction: input observation + versioned permissible context -> proposed interpretation(s), disposition and explanation. Authority and effect execution remain with host/product. Treat semantically ambiguous or stale context as uncertainty, not an instruction. Require safe validation, explicit unknowns, no credentials and no access checks inferred from content. No auto-collection, medical labels, inferred emotional state or human/agent scoring. Agent measures concern operational and epistemic integrity.

## Implementation proposal (not started)

- Review `schemas/`, Fragment JS/Rust capability evaluators, collection-view and provenance shapes, and open [Infini Canvas #73](https://github.com/tabenius/ragbaz-common/pull/73). Avoid conflicting changes; coordinate with #73 owner before touching demo.
- New draft schema + small data-only validator/reducer module and synthetic fixtures, after CR-Q1/Q2/Q6 decisions. Proposed paths `schemas/reaction-proposal.v0.schema.json`, `src/reaction/`, `tests/reaction.test.mjs`; actual paths subject to review. Keep product-neutral, no network/credential dependence or automatic effects. Additive export only; update README/PROVENANCE and schema index if implemented.
- Pure rule-first replay with fixed inputs; optionally later accept an explicitly attributed model interpretation as untrusted evidence. Unknown semantics refuse/defer; no implicit privilege, no execution of document data, bounded memory and queue size. Select the smallest set of event variants from canonical pilot.
- Expose inspectable event relations using existing Markdoc/static graph and Infini-Canvas adapter; preserve fallback, print, offline, keyboard arrows and hjkl (not in text input), ESC, reduced motion and opt-in loading. Rendering never consumes raw sensitive context.
- Later parity across JS and Rust only after external consumer needs it; compare fixtures rather than duplicate logic silently. Browser, native egui, terminal and agent consumers share data, not renderer state.

## Acceptance

Offline npm test using synthetic fixtures; malformed/oversize input, unknown kinds, revoked/stale context, replay, duplicate operation, cross-scope visibility, bounded recursion, cancellation, conflict and explicit correction. No unauthorized side effect, no raw capture, no leakage. Test existing exports unchanged and static reading copy if renderer disabled. Integrate with existing host authority adapters only under separately reviewed tasks.

Frog unavailable in draft-writing environment; no lock claimed. No code change, implementation, migration, telemetry or release authorized by this handoff. Next: review canonical questions and reconcile scope with active canvas PR.
