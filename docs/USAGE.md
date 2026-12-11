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
| Demo apps | ports 8000 (FastAPI), 8501 (Streamlit), 7860 (Gradio), 5173 (Vite), 3000 (Next.js) are mapped |

Servers inside the container must listen on `0.0.0.0` (e.g. `--host 0.0.0.0`).
Ports bind to `127.0.0.1` on the host. To show a demo to judges on the venue
network, change `127.0.0.1:8501:8501` to `8501:8501` in `docker-compose.yml`,
and only do that for the demo port.

## 2a. Advanced AI models: one click, then prompt

The `ai` target runs the private Advanced-AI-Technique-Models pipeline (version 2.1) behind a chat page. It is built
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

| Tab | What it does |
| --- | --- |
| **Chat** | Prompt normally. Pick a mode in the left panel (plain chat, engineering solver, ask my documents, all six models, multi-part planning), a Claude model (Fable, Opus, Sonnet, Haiku or a full ID) and an effort, or start from an example card. Attach files with the paperclip. The banner shows whether Claude is signed in. |
| **Build a project** | Builds or improves a project in `workspace/<folder>` with the `build-project` skill (planner, implementer, verifier). Edits and commands run inside the container only. |
| **Check an answer** | The deterministic engineering checks on a worked answer. No model call. |
| **Local model** | The small numpy transformer with temperature, top-k and top-p sampling, and the 20 concepts it implements. Offline. |
| **About** | What's inside, billing and privacy, where files are saved, sign-in status and versions. |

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
