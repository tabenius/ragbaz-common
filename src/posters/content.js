// Canonical poster copy matrix (ported from ragbaz-design-system). Single source.
export default {
 "date": "2026-09-19",
 "audiences": {
  "tech": "Engineering",
  "sales": "Sales",
  "mgmt": "Leadership",
  "research": "Research"
 },
 "verbosity": [
  "verbose",
  "terse",
  "minimal"
 ],
 "modes": [
  "color",
  "print"
 ],
 "total": "07",
 "products": [
  {
   "slug": "ragbaz",
   "index": "01",
   "name": "RAGBAZ",
   "name_class": "name name--mono",
   "system": "ragbaz.cc",
   "category": "Product Line",
   "url": "https://ragbaz.cc",
   "qr": "ragbaz.svg",
   "audiences": {
    "tech": {
     "tagline": "Deterministic runtimes with an audit trail built in.",
     "oneliner": "Governed agentic runtimes, proven by evidence.",
     "desc": "A studio of small, composable systems — a governance gate, a containment sandbox, a multi-agent ledger, a skill runner, a self-hosted runtime image. Loopback-only, least-privilege, reproducible from source.",
     "desc_terse": "Composable systems for governed agentic work: gate, sandbox, ledger, runner, runtime.",
     "proof": "7 products · Nix / OCI reproducible · loopback-only by default",
     "features": [
      "governance",
      "containment",
      "evidence",
      "runtime",
      "simulation"
     ]
    },
    "sales": {
     "tagline": "The proof layer for agentic software.",
     "oneliner": "Sell trust — every action leaves evidence.",
     "desc": "When buyers ask 'can you prove the AI did the right thing?', RAGBAZ answers with signed evidence packs, human hold points, and containment they can verify themselves. One studio, a full governance-to-runtime story.",
     "desc_terse": "One studio, a full governance-to-runtime story buyers can verify themselves.",
     "proof": "EU AI Act aligned · from €25 / mo per agent · pilot-ready",
     "features": [
      "policy-gate",
      "evidence-packs",
      "containment",
      "pilots",
      "pricing-tiers"
     ]
    },
    "mgmt": {
     "tagline": "Bounded autonomy, without slowing delivery.",
     "oneliner": "Adopt agents with the risk controls attached.",
     "desc": "RAGBAZ lets teams put AI agents to work while keeping decisions traceable, autonomy bounded, and compliance evidence ready for audit — so innovation and governance ship together.",
     "desc_terse": "Agents at work with traceable decisions, bounded autonomy, and audit-ready evidence.",
     "proof": "EU AI Act · ISO/IEC 42001 & 23894 themes · tamper-evident",
     "features": [
      "risk-control",
      "compliance",
      "audit-ready",
      "oversight",
      "roi"
     ]
    },
    "research": {
     "tagline": "Reproducible runtimes, verifiable evidence.",
     "oneliner": "Determinism and provenance as first-class outputs.",
     "desc": "A testbed for governed autonomy: deterministic replay, tamper-evident provenance, independently verifiable evidence packs, and containment instrumented for boundary-traversal analysis — built from pinned sources.",
     "desc_terse": "A testbed for governed autonomy: deterministic replay, provenance, verifiable evidence.",
     "proof": "deterministic replay · Ed25519-signed manifests · pinned builds",
     "features": [
      "reproducible",
      "provenance",
      "deterministic-replay",
      "evidence",
      "instrumented"
     ]
    }
   }
  },
  {
   "slug": "ephor",
   "index": "02",
   "name": "Ephor",
   "name_class": "name",
   "system": "ragbaz / ephor",
   "category": "Governance · EU AI Act",
   "url": "https://ragbaz.cc/ai-governance",
   "qr": "ephor.svg",
   "audiences": {
    "tech": {
     "tagline": "A policy-as-code gate for every agent action.",
     "oneliner": "Typed action gates with tamper-evident audit.",
     "desc": "MCP ingress, typed action gates, identity + RBAC, and human approval paths — each decision written to a tamper-evident audit chain and exported as an independently verifiable evidence pack, signed with Ed25519 or a PKCS#11 HSM.",
     "desc_terse": "MCP ingress, typed gates, RBAC, human approval — each decision on a tamper-evident chain.",
     "proof": "Ed25519 / PKCS#11 signing · fail-closed · MCP-native",
     "features": [
      "policy-gate",
      "audit-chain",
      "identity+rbac",
      "human-approval",
      "manifest-signer"
     ]
    },
    "sales": {
     "tagline": "Prove your AI is under control.",
     "oneliner": "Turn 'is it compliant?' into a signed yes.",
     "desc": "Ephor gives buyers what procurement asks for: bounded autonomy, operator hold points, and evidence packs they can verify without trusting you. Priced per agent, pilot-ready today.",
     "desc_terse": "Bounded autonomy, operator hold points, and buyer-verifiable evidence — priced per agent.",
     "proof": "€25–250 / mo per agent · pilot-ready · buyer-verifiable",
     "features": [
      "buyer-verifiable",
      "hold-points",
      "pilot-ready",
      "per-agent",
      "procurement"
     ]
    },
    "mgmt": {
     "tagline": "Bounded autonomy under the EU AI Act.",
     "oneliner": "Traceable decisions, operator hold points, audit-ready.",
     "desc": "A policy-as-code control plane for agentic systems that need traceable decisions and human oversight. It supports conformity work against the EU AI Act, ISO/IEC 42001 and 23894 — it does not certify a deployment by itself.",
     "desc_terse": "Traceable decisions and human oversight, aligned to EU AI Act and ISO/IEC 42001 / 23894.",
     "proof": "EU AI Act · 17-control crosswalk · human-in-the-loop",
     "features": [
      "eu-ai-act",
      "oversight",
      "risk-control",
      "audit-ready",
      "conformity"
     ]
    },
    "research": {
     "tagline": "Evidence packs you can verify independently.",
     "oneliner": "Governance decisions as verifiable artifacts.",
     "desc": "Every gated action produces normalized evidence bound to a clean commit, chained with a verifiable hash, and signed. The connector fails closed on any denial, hold, transport error, or malformed response.",
     "desc_terse": "Normalized, hash-chained, signed evidence per action; the connector fails closed.",
     "proof": "hash-chained evidence · fail-closed connector · reproducible",
     "features": [
      "evidence-packs",
      "hash-chain",
      "fail-closed",
      "provenance",
      "signing"
     ]
    }
   }
  },
  {
   "slug": "detcordon",
   "index": "03",
   "name": "DetCordon",
   "name_class": "name name--tight",
   "system": "ragbaz / detcordon",
   "category": "Containment · Malware Analysis",
   "url": "https://detcordon.ragbaz.cc",
   "qr": "detcordon.svg",
   "audiences": {
    "tech": {
     "tagline": "Firecracker isolation with a hypervisor-level tracer.",
     "oneliner": "Detonate in a microVM; trace from below the guest.",
     "desc": "A DetectionOnly WAF tap feeds Firecracker or Docker backends while a hypervisor-hidden, DOM K+1 tracer reads guest memory and watches code-path boundary traversal — no in-guest agent, no covert channels, encrypted evidence off the box.",
     "desc_terse": "WAF tap → Firecracker / Docker; a hypervisor-hidden tracer watches boundary traversal, no in-guest agent.",
     "proof": "Firecracker microVMs · K+1 memory tracer · minimal kernel code",
     "features": [
      "waf-tap",
      "firecracker",
      "hypervisor-tracer",
      "boundary-detection",
      "evidence-sink"
     ]
    },
    "sales": {
     "tagline": "Analyze malware without letting it out.",
     "oneliner": "Containment-first sandboxing buyers can trust.",
     "desc": "DetCordon detonates samples in hardware-isolated microVMs and hands back encrypted, tamper-evident provenance — a white- and blue-hat analysis platform, tiered from self-hosted to managed production.",
     "desc_terse": "Detonate in isolated microVMs; get encrypted, tamper-evident provenance. Self-hosted to managed.",
     "proof": "self-hosted · managed pilot · managed production tiers",
     "features": [
      "containment-first",
      "isolation",
      "provenance",
      "tiers",
      "managed"
     ]
    },
    "mgmt": {
     "tagline": "Malware analysis with containment you can attest.",
     "oneliner": "Bounded blast radius, evidence you can show auditors.",
     "desc": "A containment-first analysis platform for defensive and research use: hardware-isolated detonation, encrypted evidence provenance, and a detection-only posture — no offensive tooling, no covert exfiltration paths.",
     "desc_terse": "Hardware-isolated detonation and encrypted provenance, detection-only for defensive use.",
     "proof": "detection-only · encrypted provenance · defensive posture",
     "features": [
      "blast-radius",
      "attestable",
      "defensive",
      "provenance",
      "compliance"
     ]
    },
    "research": {
     "tagline": "Observe malware from K+1, below the guest.",
     "oneliner": "Boundary-traversal detection via a hidden hypervisor tracer.",
     "desc": "DetCordon instruments code-path boundary traversal from a hypervisor-hidden DOM K+1 tracer — reading guest memory without an in-guest agent, on a deliberately minimal kernel surface, one level up via Firecracker. Evidence is encrypted and provenance-bound; no covert channels.",
     "desc_terse": "Hypervisor-hidden K+1 tracer reads guest memory and detects boundary traversal on a minimal kernel surface.",
     "proof": "hidden K+1 tracer · minimal kernel · Firecracker substrate",
     "features": [
      "k+1-tracer",
      "memory-reader",
      "boundary-detection",
      "minimal-kernel",
      "no-covert-channels"
     ]
    }
   }
  },
  {
   "slug": "weftmark",
   "index": "04",
   "name": "WeftMark",
   "name_class": "name name--tight",
   "system": "ragbaz / weftmark",
   "category": "Control Plane · Multi-Agent",
   "url": "https://ragbaz.cc/#p-weftmark",
   "qr": "weftmark.svg",
   "audiences": {
    "tech": {
     "tagline": "A ledger for scope, lineage, evidence, and review.",
     "oneliner": "Change Sets with Git lineage and evidence, ledgered.",
     "desc": "Local Change Sets carry semantic claims, Git lineage, evidence, review and handoff. Read-only adapters observe six code forges plus ACP; forge state is never mutated. A dependency-free tablet / phone review surface ships in-box.",
     "desc_terse": "Change Sets with claims, Git lineage, evidence and review; read-only adapters for six forges + ACP.",
     "proof": "6 forge adapters (read-only) · ACP runtime · Kanban projection",
     "features": [
      "change-sets",
      "git-lineage",
      "evidence",
      "review+handoff",
      "board-projection"
     ]
    },
    "sales": {
     "tagline": "Answer 'is this ready to merge?' with a record.",
     "oneliner": "Vendor-neutral: sits over the forge you already use.",
     "desc": "WeftMark gives teams one auditable answer to who changed what, why they were allowed to, and whether it is ready — vendor-neutral, read-only over GitHub, GitLab, Gitea, Forgejo, Bitbucket, or Azure DevOps.",
     "desc_terse": "One auditable answer to who changed what and whether it's ready — over any major forge.",
     "proof": "vendor-neutral · read-only over 6 forges · no lock-in",
     "features": [
      "vendor-neutral",
      "auditable",
      "no-lock-in",
      "review",
      "handoff"
     ]
    },
    "mgmt": {
     "tagline": "Merge readiness you can explain.",
     "oneliner": "Accountability for multi-agent software work.",
     "desc": "When many agents can write code at once, WeftMark keeps the record that makes it accountable: scope, lineage, evidence, review, and a clear merge / release-readiness signal — without replacing your tooling.",
     "desc_terse": "Scope, lineage, evidence, review and merge-readiness — accountability without replacing tooling.",
     "proof": "merge-readiness signal · audit trail · tool-agnostic",
     "features": [
      "accountability",
      "readiness",
      "audit-trail",
      "oversight",
      "governance"
     ]
    },
    "research": {
     "tagline": "Causality and provenance for agent work.",
     "oneliner": "Explainable authorization and change provenance.",
     "desc": "A vendor-neutral ledger recording why a worker was permitted to change something, what changed, and what evidence supports it — with claim semantics, Git lineage, and machine-readable capability facts guarding public claims.",
     "desc_terse": "Explainable authorization, change provenance, and claim semantics with machine-readable facts.",
     "proof": "claim semantics · assurance / facts.json · causality history",
     "features": [
      "provenance",
      "causality",
      "claim-semantics",
      "evidence",
      "reproducible"
     ]
    }
   }
  },
  {
   "slug": "sylvae",
   "index": "05",
   "name": "Sylvae",
   "name_class": "name",
   "system": "ragbaz / sylvae",
   "category": "Skill Runner",
   "url": "https://ragbaz.cc/#p-sylvae",
   "qr": "sylvae.svg",
   "audiences": {
    "tech": {
     "tagline": "One SKILL.md, five backends, one evidence log.",
     "oneliner": "Dispatch skills across Ollama, Claude, Codex, OpenCode, API.",
     "desc": "Load a SKILL.md-format skill and run it against Ollama, Claude Code, Codex, OpenCode, or the Anthropic API. --backend auto routes on the skill's declared tier; four of the five backends reuse CLIs you're already logged into.",
     "desc_terse": "Run a SKILL.md skill across five backends; --backend auto routes on the declared tier.",
     "proof": "5 backends · tier-based routing · no key for 4 of 5",
     "features": [
      "skill-loader",
      "backend-router",
      "auto-tier",
      "evidence-log",
      "cli-reuse"
     ]
    },
    "sales": {
     "tagline": "Run your prompts anywhere, without new bills.",
     "oneliner": "Reuse the AI logins you already pay for.",
     "desc": "Sylvae spans four agent families without any single vendor's credentials being required — so teams standardize on portable skills instead of locking into one model provider, and keep a durable record of every run.",
     "desc_terse": "Portable skills across four agent families, no vendor lock-in, every run recorded.",
     "proof": "no vendor lock-in · reuses existing logins · portable skills",
     "features": [
      "portable",
      "no-lock-in",
      "cost-aware",
      "evidence-log",
      "standardize"
     ]
    },
    "mgmt": {
     "tagline": "Portable AI skills, on the accounts you control.",
     "oneliner": "Standardize agent work; avoid provider lock-in.",
     "desc": "A portable runner that keeps AI work reproducible and vendor-neutral: define skills once, route them to the right backend by cost tier, and keep a durable evidence record for every run.",
     "desc_terse": "Define skills once, route by cost tier, keep an evidence record — vendor-neutral.",
     "proof": "vendor-neutral · cost-tier routing · durable records",
     "features": [
      "vendor-neutral",
      "cost-control",
      "reproducible",
      "evidence",
      "governance"
     ]
    },
    "research": {
     "tagline": "Reproducible skill runs with durable evidence.",
     "oneliner": "Compare backends under one skill, on the record.",
     "desc": "Sylvae runs a single SKILL.md against five heterogeneous backends and logs each run as a durable evidence record — a substrate for reproducible evaluation and cross-backend comparison of the same task.",
     "desc_terse": "One skill, five backends, each run a durable evidence record — for reproducible evaluation.",
     "proof": "cross-backend comparison · durable evidence · reproducible",
     "features": [
      "reproducible",
      "cross-backend",
      "evidence-log",
      "evaluation",
      "portable"
     ]
    }
   }
  },
  {
   "slug": "rebekah",
   "index": "06",
   "name": "Rebekah",
   "name_class": "name",
   "system": "ragbaz / rebekah",
   "category": "Self-Hosted Runtime · OCI",
   "url": "https://github.com/tabenius/rebekah",
   "qr": "rebekah.svg",
   "audiences": {
    "tech": {
     "tagline": "Four services, one image, isolated and fail-closed.",
     "oneliner": "Nix-built OCI supervising OpenCode, Ollama, Sylvae, WeftMark.",
     "desc": "A dockerTools layered image runs a tini / setpriv supervisor: each service gets its own uid + gid and a 0750 state dir, binds loopback only, and runs with cleared groups and no-new-privs. Governance is a fail-closed Ephor / KAGP connector.",
     "desc_terse": "tini / setpriv supervisor; per-uid services, 0750 state, loopback-only, fail-closed governance.",
     "proof": "5 caps only · per-service isolation · reproducible from Nix",
     "features": [
      "nix-built",
      "per-service-isolation",
      "loopback-only",
      "least-privilege",
      "fail-closed"
     ]
    },
    "sales": {
     "tagline": "Governed agentic dev, on your own metal.",
     "oneliner": "A self-hosted, air-gappable agent workbench.",
     "desc": "Rebekah packages a governed agentic workbench as one reproducible image customers run themselves — no data leaves their infrastructure, governance is on by default, and the whole thing is auditable from source.",
     "desc_terse": "A governed agent workbench in one self-hosted image — data stays on the customer's metal.",
     "proof": "self-hosted · air-gap capable · governance on by default",
     "features": [
      "self-hosted",
      "air-gap",
      "data-residency",
      "governed",
      "reproducible"
     ]
    },
    "mgmt": {
     "tagline": "Agentic tooling without sending data out.",
     "oneliner": "Sovereign, governed, reproducible by construction.",
     "desc": "A self-hosted runtime that keeps agentic development inside your boundary: services isolated from one another, secrets injected at runtime only, governance fail-closed — reproducible from pinned sources for audit.",
     "desc_terse": "Agentic dev inside your boundary: isolated services, runtime-only secrets, fail-closed governance.",
     "proof": "data-residency · secrets never in image · auditable",
     "features": [
      "sovereign",
      "data-residency",
      "governed",
      "auditable",
      "reproducible"
     ]
    },
    "research": {
     "tagline": "A reproducible, least-privilege agent testbed.",
     "oneliner": "Deterministic image; isolation you can inspect.",
     "desc": "Rebekah is a reproducible OCI image built with Nix: a minimal-privilege supervisor, per-service isolation guarded by tests, and a fail-closed governance connector — a controlled substrate for studying supervised multi-service agents.",
     "desc_terse": "A Nix-reproducible, least-privilege, test-guarded substrate for supervised multi-service agents.",
     "proof": "reproducible build · isolation tests · fail-closed connector",
     "features": [
      "reproducible",
      "least-privilege",
      "test-guarded",
      "isolation",
      "fail-closed"
     ]
    }
   }
  },
  {
   "slug": "vbaz",
   "index": "07",
   "name": "v-BAZ",
   "name_class": "name",
   "system": "ragbaz / v-baz",
   "category": "Virtualization Host",
   "url": "https://github.com/tabenius/v-BAZ",
   "qr": "vbaz.svg",
   "audiences": {
    "tech": {
     "tagline": "Alpine + KVM + Firecracker + Kata on ZFS, from Windows.",
     "oneliner": "Boot a lean hypervisor host from the Windows Boot Manager.",
     "desc": "v-BAZ repartitions from inside Windows using distinctive GPT type GUIDs, stages Alpine netboot + rEFInd (optionally Secure-Boot signed via a MOK), and lands KVM / libvirt / QEMU / Firecracker / Docker / containerd / Kata on a ZFS guest pool. No USB stick.",
     "desc_terse": "From Windows: GPT-tagged partitions, signed rEFInd, Alpine + KVM / Firecracker / Kata on a ZFS pool.",
     "proof": "GPT-GUID scoped · Secure-Boot via MOK · ZFS guest pool",
     "features": [
      "kvm",
      "firecracker",
      "kata",
      "zfs-pool",
      "secure-boot"
     ]
    },
    "sales": {
     "tagline": "A microVM lab beside Windows, no new hardware.",
     "oneliner": "Turn a spare partition into a hypervisor host.",
     "desc": "v-BAZ stands up a real KVM / Firecracker / Kata host on a machine you already have, picked at power-on next to Windows — the fast path to a microVM and container isolation lab without buying a server.",
     "desc_terse": "A real KVM / Firecracker / Kata host on existing hardware, chosen at boot next to Windows.",
     "proof": "no new hardware · dual-boot · microVM-ready",
     "features": [
      "low-cost",
      "dual-boot",
      "microvm-lab",
      "isolation",
      "substrate"
     ]
    },
    "mgmt": {
     "tagline": "An isolation substrate on existing machines.",
     "oneliner": "Stand up microVM capability without capex.",
     "desc": "v-BAZ converts spare capacity on Windows machines into an isolation-capable virtualization host — the substrate under containment and microVM work — with disk changes scoped by GPT type so Windows is never touched.",
     "desc_terse": "Spare Windows capacity becomes an isolation host; disk changes scoped so Windows is untouched.",
     "proof": "no capex · Windows-safe scoping · alpha software",
     "features": [
      "low-capex",
      "substrate",
      "isolation",
      "windows-safe",
      "alpha"
     ]
    },
    "research": {
     "tagline": "A substrate for microVM and hypervisor study.",
     "oneliner": "KVM, Firecracker, and Kata on one ZFS host.",
     "desc": "A lean Alpine host purpose-built as a substrate for VM-isolated containers, Firecracker microVMs, and full KVM guests — the layer DetCordon's hypervisor-hidden tracer runs one level above, with all guest state on ZFS.",
     "desc_terse": "A lean Alpine substrate for Kata, Firecracker, and KVM — the layer DetCordon traces one level above.",
     "proof": "Firecracker + Kata + KVM · ZFS snapshots · lean host",
     "features": [
      "substrate",
      "firecracker",
      "kata",
      "zfs",
      "reproducible"
     ]
    }
   }
  }
 ]
};
