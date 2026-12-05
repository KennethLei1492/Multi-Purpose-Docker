# Architecture

## Build graph

```
 fetch ──► oss-cad-suite (/opt/oss-cad-suite, pinned by date)  ─┐
       ──► verible       (/opt/verible)                        ─┤
       ──► code-server   (/opt/code-server)                    ─┤
 ghcr.io/astral-sh/uv ──► uv, uvx                               ─┤
                                                                 │ COPY --from
 ubuntu:24.04 (or BASE_IMAGE=nvidia/cuda:...-ubuntu24.04)        │
   └─► base ─────────────────────────────────────────────────────┘
         │  apt toolchain, gh, Node 24, user `dev`, /opt/venv (Python 3.12),
         │  requirements/base.txt, prebuilt-ai pipeline, pnpm, Claude Code
         ├─► banking    install-target.sh banking
         ├─► hwsec      + OSS CAD Suite + Verible, install-target.sh hwsec
         └─► hackathon  install-target.sh hackathon
                └─► full  + OSS CAD Suite + Verible, install-target.sh banking hwsec hackathon
```

## Runtime layout

| Path | Owner | Purpose |
|------|-------|---------|
| `/workspace` | dev | your code, bind-mounted from `./workspace` |
| `/home/dev` | dev | named volume `mpd-home`: caches, editor settings, PlatformIO/Arduino downloads |
| `/opt/venv` | dev | Python 3.12 environment (first on `PATH`) |
| `/opt/mpd` | dev | scripts, requirements, templates, helper binaries |
| `/opt/prebuilt-ai-technique-models` | dev | pipeline source and examples (installed into the venv) |
| `/opt/oss-cad-suite`, `/opt/verible` | root | EDA tools (last on `PATH` so they never shadow system tools or the venv Python) |
| `/opt/npm-global`, `/opt/rust` | dev | npm global CLIs, rustup/cargo |

Everything user-level is owned by `dev`, so `pip install`, `npm i -g`, `cargo
install` and `install-target.sh` work at runtime without root. `dev` also has
password-less `sudo` for apt during a hackathon.

## Process model

`tini` is PID 1 → `entrypoint.sh` loads `/workspace/.env.container` if present →
executes the command. The default compose command `mpd-workspace` starts
JupyterLab (8888) and code-server (8443) with a shared token.

## Sidecars (docker-compose profiles)

| Service | Profiles | Why a sidecar |
|---------|----------|---------------|
| postgres:17 | banking, hack, full | stateful; versioned separately |
| redis:7 | banking, hack, full | caching / queues for demos (and the pipeline's redis backend) |
| ollama | edge-ai, full | local LLMs without bloating images |
| openroad/orfs | hwsec, full | official OpenROAD build (ADR-002) |

## Extending

* New competition: add `requirements/<name>.txt`, a `case` branch in
  `scripts/install-target.sh`, a stage in the `Dockerfile`, a suite in
  `scripts/smoke-test.sh`, and a matrix entry in CI.
* GPU: `--build-arg BASE_IMAGE=nvidia/cuda:12.8.1-cudnn-runtime-ubuntu24.04
  --build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cu128`.
* arm64 (Apple Silicon): download stages map `TARGETARCH`; amd64 is the
  CI-tested architecture.
