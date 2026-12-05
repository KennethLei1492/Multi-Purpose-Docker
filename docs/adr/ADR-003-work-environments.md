# ADR-003: Work environments inside the container

**Status:** Accepted
**Date:** 2026-12-05
**Deciders:** Kenneth Lei (owner)

## Context

Users range from business-side banking teammates (who want a browser UI) to
hardware engineers (terminal + waveform viewer) to hackers who live in VS Code.
The owner develops on Windows 11.

## Decision

Every target ships the same set of environments, started on demand:

| Environment | How to reach it | Port |
|-------------|-----------------|------|
| Shell (bash, tmux, vim/nano) | `docker compose run --rm <target>` | — |
| **JupyterLab** | `mpd-workspace` (default compose command) | 8888 |
| **VS Code in the browser** (code-server) | `mpd-workspace` | 8443 |
| **VS Code Dev Containers / Docker extension attach** | `.devcontainer/devcontainer.json` | — |
| Streamlit / Gradio / FastAPI demo apps | run inside, ports pre-mapped | 8501 / 7860 / 8000 |
| Frontend dev servers (Vite / Next.js) | run inside, ports pre-mapped | 5173 / 3000 |
| **Claude Code** CLI + LLM SDKs | `claude`, Python/Node SDKs | — |
| Waveforms (GTKWave/Surfer) | X11/WSLg forwarding, or Surfer web build | — |

Security defaults: published ports bind to **127.0.0.1** only; JupyterLab and
code-server require a token/password (from `.env`, otherwise generated at start
and printed); the container runs as non-root user `dev` (UID 1000) with
password-less sudo for installing extras during a hackathon.

## Options Considered

| Option | Verdict |
|--------|---------|
| Only a shell | Too hostile for business-side banking teammates |
| JupyterHub | Multi-user overhead not needed for a 1–6 person team |
| **JupyterLab + code-server + devcontainer (chosen)** | Covers notebook, IDE and native-VS-Code users with ~300 MB |

## Consequences

* One command (`docker compose up banking`) gives a teammate a browser IDE.
* Exposing beyond localhost (e.g. sharing at a venue) is a deliberate change of
  the port bindings in `docker-compose.yml`, documented in `docs/USAGE.md`.
