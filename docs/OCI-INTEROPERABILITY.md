# Portable OCI inspection profile (alpha)

Source: Pieces reconciliation PR #32 at 2a463f9013b4a4515f0783caf62f33cbad64ebc5; original feature at 8d7f8953ad2d61b624d240ec4ca43afed8167676. The two modules are source transplants, not generated output. Tests are transplanted with import paths adjusted. Rebekah's ragbaz.oci-inspection/v1 report stays the interoperability format.

- `@ragbaz/common/content/oci-inspection`: bounded read-only projection of an untrusted report. The reported integrity is not local proof. No mutation actions.
- `@ragbaz/common/content/oci-layout-browser`: extracted layout input (File-like objects, Web Crypto); independently verifies indexed image manifests/config/layers and local subject associations. SHA-256 only; bounded browser profile, not a general OCI engine. No network, execution or persistence.
- Hosts must retain explicit file selection, limits, authorization and disclosure. Do not fetch a registry or unpack arbitrary archives from these functions. Unknown payloads stay inert.

## Fleet boundaries

Artifacts produces original OCI manifest/blob bytes and detached SBOM/provenance; use the inspector as an independent consumer, not as the producer's authority. RebSync preserves exact original bytes through domain-scoped CAS and reconstruction recipes; OCI digest is not a recipe digest or an ACL. Unit-core exposes verified digest/range access and capabilities; OCI's sha256: wire prefix must be explicitly decoded at that boundary. Pieces owns the UI, consent and persistence; Mouseion publication is separate. WeftMark verification evidence does not grant authorization.

A consumer must pin reviewed common source and verify the resulting build; never dynamically fetch executable inspector code. Keep the existing Pieces compatibility paths until source equality, tests and deployed CSP/offline behavior are confirmed. Next: producer conformance vectors, exact OCI layout round trip, adversarial cross-host fixtures, ORAS qualification. No claim of signature verification, registry compliance, durable recovery or release authorization.
