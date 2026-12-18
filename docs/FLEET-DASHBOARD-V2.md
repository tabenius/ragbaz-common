# Fleet dashboard v2

The opt-in `fleet-dashboard` projection and `fleet-dashboard-widget` renderer
accept versioned snapshots, OCI inspection reports, CycloneDX SBOMs, the
existing evidence-inspector contract, Akka doctor and SLSA reports, and
RebSync CI-output verification reports. Existing v1 widgets remain compatible.

The CI snapshot explicitly pairs the source and local mirror; requested and
observed commits remain distinct. Freshness uses each observation, not merely
the collection timestamp. A missing, unsupported or unavailable observation
is not a failure. A successful mismatched commit never qualifies the request.

OCI uses the existing common validator. SBOM and provenance graphs render
only explicit relationships, with unresolved references counted. The graph
is an accessible bounded edge list, not a fully interactive graph engine.
Host-provided kernel and OCI runtime requirements do not imply they are
shipped in a builder. Inventory is not runner availability. RebSync reports
exact-manifest local verification; they make no remote recovery claim.

The portable Markdoc button prepares static `ragbaz.document/1` source with
no network resources, custom execution or active provider links. Review
disclosure before copying or sharing. No automatic save/publication.

Hosts own authorization and may pass a bounded document set. The file picker
reads only explicit local selection (2 MiB, 64 files, 256 documents), and
clears on unmount. No network or storage is used by the renderer.

## Substrate declarations

The shared `ragbaz.substrate-report/1` schema and strict runtime validator accept
only bounded producer/adapter identifiers, explicit booleans, configuration
state (nullable), range mode and a nullable decimal-string u64 size limit.
No free-form paths, URLs, credentials or identity fields are accepted.
The report is an implementation declaration, *not* an observation of health,
permission, durability or successful independent recovery. False means not
guaranteed; null limit is unspecified, not unlimited. The validator additionally
checks unique adapter IDs and the exact u64 ceiling. Fleet projects it alongside
CI and preservation evidence without treating the declaration as test evidence.
