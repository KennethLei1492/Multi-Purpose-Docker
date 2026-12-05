# How this image was designed: the prebuilt-ai pipeline applied to the build

The request was to "utilize the
[prebuilt-ai-technique-models](https://github.com/KennethLei1492/prebuilt-ai-technique-models)
pipeline to break down the workflow and reason through the building process".
That repository defines one flow shared by its six models:

```
request ─► Cache (exact → semantic → coalesce)
        ─► Complexity router ── simple ──► Pipeline RAG
                              └ complex ─► Task Decomposition (DAG)
                                              │ waves
                                              ▼
                                        Parallelization
                                              │ per sub-task
                                              ▼
                                   Pipeline RAG (Hybrid Retrieval as Retriever)
        ─► Synthesis ─► Answer Verification (gate: below threshold → NEEDS_REVIEW)
        ─► Store (result + evidence + trace back into the cache)
```

Each stage below is applied to the engineering task of building this image,
with what was actually done in this session. The full transcript is in
[`/chat-log`](../../chat-log); the machine-readable plan is
[`task_graph.json`](task_graph.json).

---

## Stage 0: Cache (reuse before building)

| Cache layer | What was reused instead of rebuilt |
|-------------|------------------------------------|
| Exact | The GhostGate CFP says the organizers ship a Docker image with **Verilator, Yosys, cocotb, SymbiYosys, OpenROAD**; the hwsec target reuses that exact tool list |
| Semantic | YosysHQ **OSS CAD Suite** already bundles about 20 of the needed EDA tools; the official `openroad/orfs` image already solves OpenROAD; `ghcr.io/astral-sh/uv` ships `uv` |
| Coalesce | One `install-target.sh` and one requirements file per target; `full` resolves all three in a single resolver call |
| Build cache | Download stages are separate, so a requirements change never re-downloads 722 MB of EDA tools; CI uses BuildKit's GHA cache per target |

## Stage 1: Complexity router

The request spans 3 competitions × (environments + tools), plus documentation,
log export and publishing, with conflicting size/coverage constraints. More
than 15 dependent sub-tasks → **complex → Task Decomposition**.

## Stage 2: Task Decomposition (DAG)

```
Wave 1  (independent research, in parallel)
  R1 AI Banking Hackathon page   R2 GhostGate page + CFP PDF
  R3 PennApps page               R4 pipeline repo README + API
Wave 2  D1 requirements → tooling map      D2 pin install sources/versions
Wave 3  A1 ADR-001 targets   A2 ADR-002 EDA sourcing   A3 ADR-003 environments
Wave 4  B1 Dockerfile + install script + requirements   B2 templates
        B3 compose + devcontainer                         B4 CI
Wave 5  V1 local verification   V2 CI verification   S1 docs + chat log + push
```

**Re-plans on failure:** the first research pass could not read the GhostGate
tracks from the PDF, so the PDF was read directly. The OpenROAD `.deb` URL
could not be pinned, so ADR-002 moved OpenROAD to a sidecar.

## Stage 3: Parallelization

Wave 1 ran as parallel research agents whose reports were reduced into
`REQUIREMENTS.md`; version pinning was one fan-out over six sources. In the
image, the same idea appears as BuildKit parallel download stages and a
five-target CI matrix. The GhostGate agent template uses a bounded thread pool
over threat-model clauses, following the pipeline's Executor pattern.

## Stage 4: Pipeline RAG per sub-task (evidence first)

Every tool is cited to a source in [`verification_matrix.md`](verification_matrix.md).
Grading the evidence changed decisions:

| Evidence | Grade | Effect |
|----------|-------|--------|
| GhostGate CFP p.1 names the toolchain | Strong | hwsec built around exactly those tools |
| GhostGate CFP p.2: Track 2 scores only mutation-confirmed properties | Strong | `mcy` treated as required |
| Banking page: no-code platform with GitHub import/export | Strong | git + `gh` in base; plain GitHub-friendly Python starter |
| Banking page: platform name not given | Missing, so abstain | No platform SDK guessed; listed as a revisit item |
| PennApps: only the Sustainability track is described | Partial | Tooling derived from track names and "apps, games, AI tools, hardware prototypes" |
| GhostGate HTML says release "January 8, 2026" | Contradicted by the CFP timeline | Recorded as 8 Jan 2027, discrepancy noted |
| OpenROAD release assets did not render | Insufficient | No `.deb` pinned; sidecar instead |

## Stage 5: Synthesis

The synthesized answer is the repository: `Dockerfile` (5 targets), one install
script, requirements per target, three templates, compose, CI and ADRs.

## Stage 6: Answer Verification (the gate)

1. **Claim-level grounding:** `verification_matrix.md` maps requirement → tool → source.
2. **Static checks:** `bash -n` on every script, `py_compile` on every template,
   YAML parse of compose and workflow; in CI also hadolint, shellcheck and
   `docker compose config`.
3. **Code execution (local):** the pipeline was installed and the banking
   `policy_qa.py` ran offline through Pipeline RAG + Answer Verification
   (`status: success`, citing `aml_policy`). Running the banking template end to
   end **caught a real defect**: the synthetic fraud rate was 0.8 % and the
   model scored ROC-AUC 0.50. After fixing the generator and regularizing the
   model, AUC was 0.83–0.85 on 20k rows across seeds.
4. **Code execution in Docker (CI):** `scripts/smoke-test.sh <target>` runs real
   workflows in each built image: clean-design proof PASS, **trojaned design
   FAIL**, equivalence PASS/FAIL, cocotb regression, agent certify/quarantine;
   banking data → model → API → PII redaction → grounded Q&A; torch → ONNX →
   ONNX Runtime; a Rust build. A target is pushed to GHCR only if its smoke
   test passes.

**Gate status at publish time:** Docker is not installed on the authoring
machine, so level 4 runs in GitHub Actions on push. Until that run is green the
image is `NEEDS_REVIEW`.

## Stage 7: Store

* Result: this repository and the images
  `ghcr.io/kennethlei1492/multi-purpose-docker:{base,banking,hwsec,hackathon,full}`.
* Evidence: `docs/competitions/REQUIREMENTS.md`, `verification_matrix.md`.
* Trace: the session transcript in `chat-log/`.
* Invalidation: when a source changes (GhostGate practice package on
  8 Jan 2027, the banking platform name, PennApps track details), re-derive the
  dependent ADRs and requirements files. Each ADR's "Revisit" section lists the triggers.
