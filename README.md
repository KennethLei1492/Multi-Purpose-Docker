# Multi-Purpose Docker

One Docker image definition with build targets for three 2027 competitions:

| Target | Competition | What's inside (highlights) |
|--------|-------------|----------------------------|
| `banking` | [The AI Banking Hackathon](https://thebankingacademy.com/the-ai-banking-hackathon) (finals 26–27 May 2027, Hanoi) | XGBoost/LightGBM/SHAP, fairlearn, Presidio PII redaction, ChromaDB/FAISS, Stripe/Plaid/ISO 20022 libs, Postgres + Redis sidecars, banking starter |
| `hwsec` | [GhostGate, Hardware Hacking Competition @ IEEE HOST 2027](https://host.conferences.computer.org/2027/hardware-hacking-competition/) (3–6 May 2027) | Yosys, SymbiYosys, eqy, mcy, Verilator, Icarus, GTKWave, SMT solvers, Verible, cocotb, pyslang, OpenROAD sidecar, trojan/assurance starter + agent container |
| `hackathon` | [PennApps XXVII](https://pennapps.com/) (5–7 Feb 2027) | Node 24, Rust, Go, Java, PyTorch, ONNX Runtime, LiteRT, Ultralytics, PlatformIO, arduino-cli, Vercel/Firebase/Wrangler/Supabase CLIs |
| `full` | All of the above | Everything |
| `ai` | Your own use, **local build only** | The private [Advanced-AI-Technique-Models](docs/adr/ADR-004-local-ai-models-target.md) pipeline in a local web app: live steps, several prompts at once, prompt log, project memory; one click with `Start-AI.cmd`; model calls on your Claude Max plan |
| `base` | Shared by all | Ubuntu 24.04, Python 3.12 (uv), JupyterLab, VS Code in the browser (code-server), Claude Code, Anthropic/OpenAI/Gemini/LiteLLM SDKs, the [prebuilt-ai-technique-models](https://github.com/KennethLei1492/prebuilt-ai-technique-models) pipeline |

## Quick start

Prerequisite: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (WSL 2 backend on Windows).

```powershell
git clone https://github.com/KennethLei1492/Multi-Purpose-Docker.git
cd Multi-Purpose-Docker
copy .env.example .env          # add API keys if you have them (all optional)
docker compose --profile banking up      # or: hwsec | hack | full
```

Then open **JupyterLab** at <http://localhost:8888> and **VS Code** at
<http://localhost:8443>. The token is printed in the logs, or set
`WORKSPACE_TOKEN` in `.env`. Your files live in `./workspace`.

Inside the container:

```bash
mpd-info                 # list every installed tool and version
mpd-new banking          # or ghostgate | pennapps: copy a starter project
mpd-prefetch             # cache boards and model weights for offline live builds
```

Build locally instead of pulling: `.\tools\build.ps1 -Target hwsec`, or
`docker buildx build --target hwsec -t mpd:hwsec .`

## Advanced AI models: one click

Double-click **`Start-AI.cmd`**. It starts Docker Desktop, builds the local `ai` image from your private
Advanced-AI-Technique-Models clone, signs Claude Code in to your Max plan the first time, and opens the app at
<http://localhost:7860>. The page is laid out like Obsidian: a file tree of conversations and projects, tabs of
notes with properties and callouts, live steps, an outline and a graph view. Prompt as you normally would: jobs run on
the server with live steps, several at once, builds use every CPU core, and every prompt is logged with the model that
answered. `.\Start-AI.cmd -CreateShortcut` puts an **AI Models** button on the desktop, and
`.\Start-AI.cmd -PowerMode BestPerformance` lets a laptop's CPU run at full speed while plugged in.
Details: [docs/USAGE.md](docs/USAGE.md#2a-advanced-ai-models-one-click-then-prompt). Why it is local-only:
[ADR-004](docs/adr/ADR-004-local-ai-models-target.md).

## Repository map

```
Dockerfile                 5 targets (ADR-001); download stages for EDA tools
scripts/install-target.sh  single source of truth for what each target adds
scripts/smoke-test.sh      real per-competition workflows used as the CI gate
scripts/bin/               mpd-workspace, mpd-info, mpd-new, mpd-prefetch
requirements/              base, banking, hwsec, hackathon, torch
templates/                 banking, ghostgate, pennapps starters
docker-compose.yml         workspaces + postgres, redis, ollama, openroad sidecars; `ai` (local build)
ai/                        the AI web app (FastAPI server, job engine, web/ front end), mpd-ai launcher, smoke test
Start-AI.cmd               one-click start for the `ai` target (tools/start-ai.ps1)
.devcontainer/             VS Code "Reopen in Container"
.github/workflows/         lint, 5-target matrix build, smoke test, GHCR publish
docs/adr/                  ADR-001 targets, ADR-002 EDA sourcing, ADR-003 environments, ADR-004 local AI target
docs/competitions/         requirements extracted from each competition
docs/process/              how the pipeline was used to design this, task graph, verification matrix
docs/ARCHITECTURE.md       layer diagram and design notes
docs/USAGE.md              detailed usage, GPU, USB devices, troubleshooting
chat-log/                  the full design session transcript (JSON)
```

## How it was built

The design followed the six-stage flow of
[prebuilt-ai-technique-models](https://github.com/KennethLei1492/prebuilt-ai-technique-models):
cache → route → decompose → parallelize → retrieve evidence → synthesize →
verify → store. See [docs/process/BUILD_PROCESS.md](docs/process/BUILD_PROCESS.md).
The pipeline is also installed in every image and used by the banking starter
(grounded policy Q&A) and the GhostGate agent skeleton.

## Status

Every target is built and smoke-tested by GitHub Actions; images are published
to `ghcr.io/kennethlei1492/multi-purpose-docker:<target>` only after their
smoke tests pass. Pinned versions (OSS CAD Suite `2026-12-05`, Verible, code-server,
Supabase CLI) are build args. Bump them before each event.
