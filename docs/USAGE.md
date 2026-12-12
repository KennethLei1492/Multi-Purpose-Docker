# Usage

## 1. Get an image

| Method | Command |
|--------|---------|
| Pull (fastest) | `docker pull ghcr.io/kennethlei1492/multi-purpose-docker:hwsec` |
| Compose pulls/builds for you | `docker compose --profile hwsec up` |
| Build one target | `docker buildx build --target banking -t mpd:banking .` |
| Build + smoke test on Windows | `.\tools\build.ps1 -Target hackathon` |

Approximate sizes: base ≈ 2.5 GB, banking ≈ 5 GB, hwsec ≈ 6 GB, hackathon ≈ 7 GB,
full ≈ 12 GB (estimates; CI records actual sizes in each run's manifest artifact).

If the GHCR package is private, run `docker login ghcr.io` first, or make the
package public in GitHub → Packages → Package settings.

## 2. Work environments

| You want | Do |
|----------|----|
| Browser IDE + notebooks | `docker compose --profile banking up` → <http://localhost:8443>, <http://localhost:8888> |
| A shell | `docker compose --profile hwsec run --rm hwsec bash` |
| Native VS Code | Install the Dev Containers extension → *Reopen in Container* (edit `service` in `.devcontainer/devcontainer.json`) |
| Claude Code in the container | `claude` (log in with your Claude plan; `ANTHROPIC_API_KEY` bills the API instead) |
| Demo apps | ports 8000 (FastAPI), 8501 (Streamlit), 7860 (Gradio; the `ai` page in the `ai` profile), 5173 (Vite), 3000 (Next.js) are mapped |

Servers inside the container must listen on `0.0.0.0` (e.g. `--host 0.0.0.0`).
Ports bind to `127.0.0.1` on the host. To show a demo to judges on the venue
network, change `127.0.0.1:8501:8501` to `8501:8501` in `docker-compose.yml`,
and only do that for the demo port.

## 2a. Advanced AI models: one click, then prompt

The `ai` target runs the private Advanced-AI-Technique-Models pipeline (version 2.1) behind a local web app. It is built
on your machine from your own clone and is never published (see [ADR-004](adr/ADR-004-local-ai-models-target.md)).

**Once:**

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (`winget install -e --id Docker.DockerDesktop`).
2. Have your private clone next to this repository as `Advanced AI Technique Models`. Otherwise set `AI_MODELS_DIR` in
   `.env` to its folder.
3. Optional: run `.\Start-AI.cmd -CreateShortcut` for an **AI Models** button on the desktop.

**Every time:** double-click `Start-AI.cmd` (or the desktop button). It starts Docker Desktop, builds or refreshes
the image, starts the container and opens <http://localhost:7860>. The first build downloads the public base image
(a few GB). On the first start it signs Claude Code in to your claude.ai **Max** plan inside the container: open the
link it prints, approve, and paste the code back. The sign-in is kept in the `mpd-home` volume.

The page is laid out like the Obsidian note-taking app:
- **Ribbon** (far left): new conversation, new project, graph view, quick switcher, prompt log, usage, tools, command
  palette.
- **Left sidebar**: a **Files** tab with a folder tree (Running, Conversations, and Projects, each project listing its
  prompts), and a **Search** tab that searches every title and prompt. Right-click an item to rename, export, delete
  or resume it.
- **Tabs and notes**: each conversation or project opens as a note. A note has a title, a **Properties** block (type,
  folder, Claude session, prompts, the models the API reported, tokens), your prompts as callouts, and Claude's
  answers. Prompts still running show a live **Working** callout with the build's task list, its latest steps, and
  what it is running on the machine: its busy processes (tests, evaluations, compiles), with their CPU, run time and
  memory, and whether Claude is waiting for them. If nothing has happened for 10 minutes and nothing is busy, the
  callout says the build may be stalled.
  The note follows new output while you are at the bottom; scroll up to read, and **Jump to latest** brings you back.
- **Right sidebar**: **Steps** (every pipeline stage, every model call with the model that answered and its tokens,
  tool use), **Outline** (each prompt and the headings of each answer) and **Properties** of the selected prompt.
- **Status bar** (bottom right): sign-in, running prompts, today's tokens including running ones, CPU, RAM, defaults.
- **Graph view**: conversations and projects linked to the Claude models (and optionally the modes) they used.

| Shortcut | Action |
| --- | --- |
| `Ctrl+P` | Command palette |
| `Ctrl+O` | Quick switcher: open a conversation or project |
| `Ctrl+Shift+F` | Search prompts and titles |
| `Ctrl+G` | Graph view |
| `Ctrl+,` | Settings |
| `Alt+N` / `Alt+T` / `Alt+W` | New conversation / new tab / close tab |
| `Alt+←` / `Alt+→` | Back / forward |
| `Ctrl+B` / `Ctrl+Alt+B` | Toggle the left / right sidebar |
| `Ctrl+Enter` | Send the prompt |

| Where | What it does |
| --- | --- |
| **Conversation** | Prompt normally. Pick a mode (chat, engineering solver, ask my documents, all six models, multi-part planning, check an answer, local model), a Claude model (Fable, Opus, Sonnet, Haiku or a full ID), an effort and a preset. Attach files. |
| **Project** | Builds or improves `workspace/<folder>` with the `build-project` skill. Each project keeps its Claude session, so the next prompt **continues** it instead of starting over (tick *fresh start* to begin anew). Every build appends to the project's `AI_PROVENANCE.md` and saves its full transcript in `workspace/.ai/runs/`. |
| **Prompt log** | Every prompt: the model requested and the models the API reported, tokens, time, outcome. Export as Markdown, CSV or JSONL; also written to `workspace/.ai/prompt-log.md`. |
| **Usage** | Tokens by model and by day, and a requested-vs-reported table that shows which Claude model actually answered. |
| **Tools** | The deterministic answer checker and the local transformer (temperature, top-k, top-p). Offline. |
| **Settings** | Performance (live CPU and memory, prompts at once, parallel model calls, CPU cores for builds), models (default model, effort and preset, light model, build context size), appearance, and the Claude sign-in. |

**Several prompts at once.** Up to `max_jobs` prompts run at the same time (3 by default), each conversation or project
separately; two builds of the same folder wait for each other.

**Nothing is lost when you disconnect.** Jobs run on the server, so you can close the tab or lose the connection.
The page replays the steps when it reconnects. Conversations, jobs and steps are kept in a database on the
`mpd-home` volume, so they survive restarts too. A build interrupted by a restart can be resumed from its saved
Claude session.

**Presets** decide which Claude model answers each pipeline stage:
- **economy**: every stage on the light model (Haiku) at low effort.
- **balanced** (default): quick stages on the light model. These are routing, grading, reranking, judging,
  strategy picking and the verifier's independent re-derivations. Drafting, planning and synthesis use your model.
- **thorough**: every stage on your model.

The engineering solver drafts once and re-drafts only when the deterministic checks fail.

Builds are told not to poll in loops or print whole logs, and they compact their context past 160k tokens. Most of a
long build's tokens are context re-read on every turn, so these rules matter.

**Speed.** The container gets every CPU core, with no Docker limit. Builds are told how many cores and how much memory
they have, and to run CPU-heavy work in parallel: test suites with `pytest -n auto`, evaluations with one worker per
core, compiles with `make -j`. Their environment sets `MAKEFLAGS`, `CMAKE_BUILD_PARALLEL_LEVEL` and
`PYTEST_XDIST_AUTO_NUM_WORKERS` to match. *Settings → Performance → CPU cores for builds* lowers the number (0 = all).
On a laptop, Windows' power mode caps how fast those cores run: in **Best power efficiency** everything in Docker is
throttled. `.\Start-AI.cmd -PowerMode BestPerformance` switches the plugged-in mode after asking; `-PowerMode
Balanced` switches it back. The start script prints a tip when the mode is Best power efficiency.

Model calls run through Claude Code on your Max plan. The `ai` service never loads `.env`, the start script clears
API variables, and the models' client strips them from every `claude` call, so nothing is billed per token.
`claude` in the container's terminal has the models' plugin registered:

```bash
docker compose --profile ai exec ai bash                     # a shell in the running container
claude                                                       # then /ai-technique-models:build-project ...
```

| Task | Command |
| --- | --- |
| Stop (keeps sign-in and files) | `.\Start-AI.cmd -Stop` |
| Sign in again | `.\Start-AI.cmd -SignIn` |
| Rebuild from scratch | `.\Start-AI.cmd -Rebuild` |
| Also run JupyterLab and VS Code | set `MPD_AI_WORKSPACE=1` in `.env`, then start again |
| More RAM / CPUs for Docker | `.\Start-AI.cmd -MemoryGB 12 -Cpus 14` (edits `%UserProfile%\.wslconfig` after asking, keeps a backup, restarts Docker) |
| Full CPU speed while plugged in | `.\Start-AI.cmd -PowerMode BestPerformance` (Windows power mode; asks first; `-PowerMode Balanced` to go back) |
| Offline smoke test | `docker compose --profile ai run --rm ai /opt/mpd/ai/smoke-test.sh` (add `--full` for the models' test suite) |
| Logs | `docker compose --profile ai logs -f ai` |

## 3. Per competition

### AI Banking Hackathon
```bash
mpd-new banking && cd /workspace/banking
python generate_data.py && python train_fraud.py
uvicorn api:app --host 0.0.0.0 --port 8000
streamlit run dashboard.py --server.address 0.0.0.0
```
`DATABASE_URL` and `REDIS_URL` point at the sidecars.

### GhostGate (IEEE HOST 2027)
```bash
mpd-new ghostgate && cd /workspace/ghostgate && make check
```
OpenROAD: `docker compose --profile hwsec run --rm openroad "openroad -version"`.
Waveforms: on Windows 11 with WSLg run the container from WSL with
`-e DISPLAY -v /tmp/.X11-unix:/tmp/.X11-unix` and use `gtkwave`. Otherwise copy
the `.vcd` to the host and open it in Surfer (<https://app.surfer-project.org>).
Agent submission: `docker build -f Dockerfile.agent -t my-agent .` inside the
template. To rehearse the Track 2 budget, uncomment `cpus: 16` in compose.

### PennApps
```bash
mpd-new pennapps && cd /workspace/pennapps
mpd-prefetch     # before the event
```
USB boards: Docker Desktop on Windows cannot pass USB devices directly. Use
`usbipd-win` to attach the board to WSL 2, then run the container from WSL with
`--device /dev/ttyUSB0`. Or build in the container and flash from the host with
the PlatformIO IDE.

## 4. GPU
```powershell
docker buildx build --target hackathon `
  --build-arg BASE_IMAGE=nvidia/cuda:12.8.1-cudnn-runtime-ubuntu24.04 `
  --build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cu128 `
  -t mpd:hackathon-gpu .
docker run --gpus all -it mpd:hackathon-gpu
```

## 5. Add tools at runtime
```bash
install-target.sh hwsec      # grow a banking container into banking+hwsec
uv pip install <pkg>         # Python
npm i -g <pkg>               # Node CLIs
sudo apt-get install <pkg>   # system packages
```

## 6. Troubleshooting

| Symptom | Fix |
|---------|-----|
| `port is already allocated` | Another profile is running: `docker compose down` |
| Lost the workspace token | `docker compose logs <service>` or set `WORKSPACE_TOKEN` |
| Pipeline says "using deterministic MockLLM" | No `ANTHROPIC_API_KEY`: expected offline behaviour |
| Out of disk during build | Docker Desktop → Settings → Resources → raise the disk limit; `docker builder prune` |
