# Publication review binding — experimental v1

This additive contract extends the source-only exchange. It is a **private**
review-store record, not a public projection manifest, release, grant,
signature, or portable artifact identity. In particular, publishing the revision
digest could disclose or correlate private source material. Do not deliver this
record to readers or put it in a public index.

A host supplies exact immutable revision bytes (its own existing revision
manifest or source package), the already selected projection files, a policy
version and an opaque audience identifier. The implementation copies bytes
before any asynchronous operation, hashes each file and the revision with
SHA-256, and sorts file descriptors by case-sensitive ASCII path. Revision
bytes include any metadata that needs to be reviewed. The host must bind
external dependencies in its revision and ensure the actual delivered bytes
and media types are those checked.

The projection is intentionally separate from the revision. No source text,
private identifiers, omitted-file listing, key or authority travels with
the public files merely because a review exists. The implementation cannot
detect confidential content within a selected file, execute a policy, or
determine whether a reviewer was entitled to approve. The host must build
the authorized projection, retain exact bytes immutably, authenticate and
record the explicit decision, check current grants and revocation, and
compare against the trusted stored record at release. Never use a record
supplied by an untrusted requester as evidence of approval.

API: `@ragbaz/common/content/publication-review`, exports
`capturePublicationReview` and `matchesPublicationReview`.
The latter checks exact structured equality, including the policy and audience,
and returns false on malformed or mismatched input. No signature or canonical
JSON scheme is introduced. A match is not authorization.

This small prototype accepts explicit Uint8Array inputs (not shared buffers);
combined revision and projection bytes are limited to 8 MiB, 64 projection
files, conservative portable ASCII paths (no case-insensitive duplicates
or file/directory conflicts), bare lowercase media types and bounded policy
tokens. It is not a streaming archive importer or arbitrary filesystem writer.
The caller must bound transport input and avoid concurrent mutation at delivery.

Tests: `node --test tests/publication-review.test.mjs`.
Future work: source-scoped identities, integration with existing Mouseion
manifest and Nostoi claims, separate public projection manifests, immutable
storage adapters and independent host acceptance tests. No production service
or automatic publication is enabled.
