# Fleet CI observations

The widgets consume the existing Artifacts Forge contract at
`Forge/contracts/forge-ci.v1.schema.json` and Akka's unsigned in-toto/SLSA
build and act provenance. This is a conservative presentation projection,
not a schema validator, signature verifier or authorization check.

- CI run: provider, repository, workflow, exact commit and status/conclusion.
- Placement: GitHub/local/both; configuration is not a run.
- Forge: capabilities (not permissions), mirror match and reported restoration.
- Artifacts: declared object/byte totals, SBOM/provenance references; no storage URI.
- Akka: target, mode, reported outcome, timestamps, output count, reported image digest.

Use `mountFleetObservations(root, documents)` for host-authorized observations
or `mountFleetFilePicker(root)` for local JSON selected by the user. Both
return a cleanup function; load lazily and unmount on logout/navigation.
File picker accepts up to 64 files / 2 MiB / 256 documents, no network,
persistence, execution, dispatch, downloads or signing. It accepts arrays
of documents as printed by Forge observe. The renderer deliberately omits
diagnostic reason text, output keys, URLs, credential references, recipes
and source locations. Host authorization and sanitization are still required.
Do not infer a passed run from absence, or restoration from an SBOM.

For Forge/Artifacts, generate or select a local report; Akka emits
`/out/provenance.slsa.json`. Dash and Rebekah can share these source files,
pinned and reviewed; no automatic remote fetch. Live feeds, permission-gated
dispatch, artifact download and independently verified integrity are separate
implementation milestones.
