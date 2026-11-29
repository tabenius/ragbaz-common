# Portable source exchange (experimental v1)

This first executable slice of the publication foundation bridges the existing
Pieces v1/v2 file formats without adopting their capability links, identity,
history or supplied reading HTML. The public API is
`@ragbaz/common/content/source-exchange`.

`importPiecesSource(text)` accepts the existing strict file envelope and
returns only title, source and theme. `exportPiecesSource(draft)` emits the
existing v1 source-only envelope. A v2 reading copy is validated for shape
and size, then discarded, never executed. Consumers must treat the returned
draft as untrusted, unsaved, private content and perform their own consent,
format validation, and authorization checks before saving or publication.
Source-only import does not promise V1 rendering parity for arbitrary Markdoc.

`createSourceBundle(draft)` creates an experimental source-only envelope:
`{schema:"ragbaz.source-bundle/v1",piece:{title,source,theme},sourceIntegrity:{algorithm:"sha-256",digest,bytes}}`.
`readSourceBundle(text)` verifies its source bytes before returning a draft.
Exact UTF-8 source is hashed (CRLF, BOM, and Unicode normalization are preserved;
unpaired UTF-16 surrogates are refused). Limits match the current Pieces
exchange: 128 KiB source, 200 UTF-16 code units title, 2 MiB optional HTML,
3 MiB serialized JSON. This is an integrity descriptor for source bytes only;
it does not cover the title/theme or authenticate the sender. Never expose a
private source hash through an unauthorized index.

JSON is parsed using the host JSON parser; duplicate keys are not detected.
No canonical JSON serialization, revision identifier, signature, projection,
release, grant, or trust protocol is established by this slice. Do not use
the envelope as a publication authorization, permanent revision ID, or
replacement for RBQ, Fragment or Mouseion contracts. The full revision and
projection contracts require explicit source identity and authority decisions
and independent adapter fixtures. No production consumer is enabled here.

Tests: `node --test tests/source-exchange.test.mjs`.
