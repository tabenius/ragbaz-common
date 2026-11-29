# Publication foundation — proposed fleet contract

Status: review proposal, 2026-11-29. Extends [Artifact Library Direction](ARTIFACT-LIBRARY-DIRECTION.md), [Collection View](COLLECTION-VIEW.md), and Fragment. No migration, new service, or publication authority is implied by adoption of this document.

## Ownership and layers

- Common owns portable schemas, semantic rendering, shared security primitives and conformance fixtures, not account databases or product policy.
- An authoring host owns draft revisions and editing grants; a publication host owns its explicit release decisions and audience; a preservation host owns its replicas. None inherits the others' authority.
- The current account authority may be used by relying services via authenticated, audience-bound delegation. Independent identities and pseudonyms remain separate unless deliberately bound by verified consent.
- Existing transport and evidence protocols remain authoritative in their owning projects. Use adapters, not replacement identifiers or new signing formats by default.

## Proposed minimum publication exchange

The first exchange is a bounded manifest describing an immutable revision, with a source-scoped artifact identifier, exact byte digests, media types, sizes, optional parent revision references and rendering identity. A release is a separate record binding a revision to an authorized projection, audience, policy version, decision maker and decision time. A projection has its own digest and includes only approved bytes and metadata. A manifest or label never grants access. A source-only import creates a new private unsaved draft unless explicitly saved. No automatic promotion of claims, keys, access links or provenance.

Keep raw bytes and canonical manifest bytes available for verification; do not silently normalize Unicode or line endings. Specify canonical serialization and versioned signature domain separation before interoperable signing. Avoid a new manifest digest scheme where an existing protocol already owns the digest. An attestation reference identifies the issuing authority and exact subject; verified signature, factual claim, trust, scope, and revocation remain distinct.

## Disclosure decisions

Use explicit allowlisting for a public projection. Unknown classifications and missing grants are denied. Private objects, identifiers, search snippets, dependencies, alternate locales, generated outputs and sidecars must not appear in public bundles, indexes or caches. A separately authorized projection can contain selected excerpts and redactions; never use a client-side hiding mechanism as confidentiality. Renderers receive only the authorized graph, with a fresh policy check at export, download, search, preview and replication. Private caches are isolated; no public content-addressed endpoint can retrieve private bytes merely by hash. Encrypted objects are separately stored and only exposed to authorized recipients; plaintext must not be transmitted to a service promising recipient-only encryption.

## Minimum acceptance gates

1. One synthetic source-only bundle round-trips between two independent adapters without changing exact bytes; no credential or publication state travels.
2. An authorized release binds the exact revision, policy and projection; changing the revision invalidates approval. Unauthorized users cannot discover restricted objects even indirectly.
3. Public build inputs exclude restricted content, including translated and rendered variants; test both source and final Worker asset inventory, and alternate hosts/routes.
4. Provenance references remain inspectable offline, with stale/unknown trust state explicit. Signature validity is not factual truth.
5. Import/export works without the cloud service. No host is required for reading portable copies. A failed import or stale write cannot overwrite an existing revision.

## Incremental adoption

First document ownership and existing contracts; then implement the smallest adapter pair and negative fixtures. Reuse current authenticated storage rather than create a new vault unless a demonstrated trust boundary requires it. Next add explicitly reviewed publication projections, then encrypted replication and collaboration. Maintain existing capability URLs and legacy formats until an opt-in migration has verified parity. Keep product-specific routes, deployment details, real content and confidential operational inventories outside this public package.

Open decisions: canonical manifest compatibility, release projection representation, key recovery, licensing, federation trust roots, and how to identify an equivalent source across explicit migrations. Do not infer these from shared filenames, user emails, or matching hashes.

## Executable pilot slices

[Source exchange](SOURCE-EXCHANGE.md) and [private publication review binding](PUBLICATION-REVIEW.md) are additive experiments. Neither changes release authority or establishes a fleet-wide revision identity.
