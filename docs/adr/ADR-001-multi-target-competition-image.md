# ADR-001: One Dockerfile, multiple build targets, for three competitions

**Status:** Accepted
**Date:** 2026-12-05
**Deciders:** Kenneth Lei (owner)

## Context

One reusable development environment must cover three very different events
(details in [`../competitions/REQUIREMENTS.md`](../competitions/REQUIREMENTS.md)):

| Event | Dominant workload | Heavy dependencies |
|-------|-------------------|--------------------|
| AI Banking Hackathon | Business-led teams building a working banking app; LLM + data science + compliance | Python ML stack, LLM SDKs, Postgres |
| GhostGate @ IEEE HOST 2027 | Agentic hardware-trojan insertion / formal assurance / remediation on RTL and netlists | ~3 GB open-source EDA toolchain (Yosys, SBY, Verilator, solvers), OpenROAD |
| PennApps XXVII | 36-hour general hackathon: web, mobile, edge AI, hardware prototypes | Node, Rust, Go, Java, PyTorch, microcontroller toolchains |

Forces:

* **Breadth vs size.** The union of all three is 12–15 GB. A banking team member
  on hotel Wi-Fi in Hanoi should not have to pull an EDA toolchain.
* **Time pressure.** Two of the three have live builds (Hanoi, 36 h at Penn);
  everything must already be installed and working offline.
* **GhostGate submits containers.** Tracks 2 and 3 require an *agent container*,
  so the hardware environment must also be a clean base image to build from.
* **Dependency conflicts.** One Python environment for everything raises the odds
  of resolver conflicts (e.g. OpenCV flavours, numpy pins).
* **Host reality.** The owner's machine is Windows 11 without Docker installed yet;
  the image must be buildable in CI and pullable as a prebuilt image.

## Decision

Build **one multi-stage `Dockerfile` with five build targets** on an Ubuntu 24.04
base, built and smoke-tested in GitHub Actions and published to GHCR:

```
              ┌──────────────┐
              │    base      │  Ubuntu 24.04, Python 3.12 venv (uv), Node 24, git/gh,
              │              │  JupyterLab, code-server, Claude Code, LLM SDKs,
              │              │  prebuilt-ai-technique-models pipeline
              └──────┬───────┘
       ┌─────────────┼──────────────┬───────────────┐
┌──────▼─────┐ ┌─────▼──────┐ ┌─────▼──────┐ ┌──────▼──────┐
│  banking   │ │   hwsec    │ │ hackathon  │ │    full     │
│ fintech/ML │ │ GhostGate  │ │  PennApps  │ │ all of them │
└────────────┘ └────────────┘ └────────────┘ └─────────────┘
```

* Each target is installed by **one script** (`scripts/install-target.sh <name>...`)
  reading **one requirements file per target**, so `full` is literally
  `install-target.sh banking hwsec hackathon` — no duplicated package lists.
* Large prebuilt binaries (OSS CAD Suite, Verible) are fetched in **separate
  download stages** and `COPY --from`-ed, so they are cached independently and
  never re-downloaded when Python requirements change.
* Services (Postgres, Redis, Ollama, OpenROAD) run as **docker-compose sidecars**
  behind profiles, not inside the image.
* Interactive work environments (shell, JupyterLab, VS Code in the browser,
  Streamlit/Gradio, SSH-less dev-container attach) are all inside every target.

## Options Considered

### Option A: One monolithic image

| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | 12–15 GB pull for every user, every event |
| Scalability | Poor — every new tool grows everyone's image |
| Team familiarity | High |

**Pros:** one tag, nothing to choose.
**Cons:** huge pulls; one resolver for every package; a GhostGate agent container
based on it would carry gigabytes of irrelevant web/ML tooling (cost is scored
in Tracks 2 and 3).

### Option B: Three separate Dockerfiles / repos

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium (three files drift apart) |
| Cost | Small images |
| Scalability | Medium |
| Team familiarity | High |

**Pros:** minimal images.
**Cons:** shared base (LLM SDKs, editors, the AI pipeline) is copied three times
and drifts; no "everything" option for a team that enters several events.

### Option C (chosen): One multi-stage Dockerfile with targets + compose sidecars

| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium — one file, one install script, five targets |
| Cost | Pull only what you need (base ≈ 2.5 GB, banking ≈ 5 GB, hwsec ≈ 6 GB, hackathon ≈ 7 GB, full ≈ 12 GB, estimated) |
| Scalability | Good — new event = new requirements file + case branch |
| Team familiarity | Standard Docker/BuildKit feature |

**Pros:** shared layers, single source of truth, `full` for multi-event teams,
`hwsec` doubles as the GhostGate agent-container base.
**Cons:** BuildKit required; `full` still large; target names must be learned.

### Option D: Dev Container features / Nix

| Dimension | Assessment |
|-----------|------------|
| Complexity | High for business-side teammates |
| Cost | Small, composable |
| Scalability | Excellent |
| Team familiarity | Low |

**Pros:** precise composition.
**Cons:** unfamiliar to most hackathon teammates; EDA bundles are not packaged
as features; the GhostGate organizers themselves ship a plain Docker image.

## Trade-off Analysis

The real tension is **pull size vs. one-stop convenience**. Option C keeps the
convenience (`full`) while letting each event pay only for what it uses. It also
contains dependency conflicts to the target that needs the conflicting package,
and the hwsec target stays close to the organizers' own GhostGate image
(same named tools), which matters because Track 2/3 agents are scored on cost
and must run inside the organizers' harness.

## Consequences

* **Easier:** pick a target per event; build an agent container `FROM` hwsec;
  add a fourth competition by adding a requirements file.
* **Harder:** CI must build five targets (handled by a matrix with cache).
* **Revisit:**
  * When the GhostGate harness interface is published (8 Jan 2027), align
    `templates/ghostgate/agent` with it.
  * When the AI Banking Hackathon names its no-code platform, add its CLI/SDK.
  * Python version (3.12) once torch/LiteRT wheels for 3.13+ are routine.

## Action Items

1. [x] Write `Dockerfile` with `base`, `banking`, `hwsec`, `hackathon`, `full` targets
2. [x] Write `scripts/install-target.sh` and `requirements/*.txt`
3. [x] Compose file with `banking`, `hack`, `hwsec`, `edge-ai` profiles
4. [x] CI matrix build + per-target smoke tests + GHCR publish
5. [ ] Re-pin OSS CAD Suite / Verible / code-server dates before each event
6. [ ] Update GhostGate agent template after the 8 Jan 2027 practice package
