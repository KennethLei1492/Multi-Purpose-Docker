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
| Claude Code in the container | `claude` (log in, or set `ANTHROPIC_API_KEY`) |
| Demo apps | ports 8000 (FastAPI), 8501 (Streamlit), 7860 (Gradio), 5173 (Vite), 3000 (Next.js) are mapped |

Servers inside the container must listen on `0.0.0.0` (e.g. `--host 0.0.0.0`).
Ports bind to `127.0.0.1` on the host. To show a demo to judges on the venue
network, change `127.0.0.1:8501:8501` to `8501:8501` in `docker-compose.yml`,
and only do that for the demo port.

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
