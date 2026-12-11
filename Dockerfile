# syntax=docker/dockerfile:1.7
# `models` is a named build context (ADR-004), not a stage: COPY --from=models is intended.
# hadolint global ignore=DL3022
# =============================================================================
#  Multi-Purpose Competition Image
#  Targets:  base | banking | hwsec | hackathon | full | ai (local build only, ADR-004)
#    banking   -> The AI Banking Hackathon (The Banking Academy)
#    hwsec     -> GhostGate, Hardware Hacking Competition @ IEEE HOST 2027
#    hackathon -> PennApps XXVII (web, mobile, edge AI, hardware prototypes)
#    full      -> everything above
#  Build:  docker buildx build --target banking -t mpd:banking .
#  Design: docs/adr/ADR-001..003, docs/ARCHITECTURE.md
# =============================================================================

ARG BASE_IMAGE=ubuntu:24.04
ARG UV_VERSION=latest
# `ai` target only: the published base image (public), so the local AI build skips rebuilding base.
ARG AI_BASE_IMAGE=ghcr.io/kennethlei1492/multi-purpose-docker:base

# -----------------------------------------------------------------------------
# Download stages: large prebuilt toolchains, cached independently.
# -----------------------------------------------------------------------------
FROM ubuntu:24.04 AS fetch
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl xz-utils \
 && rm -rf /var/lib/apt/lists/*

# YosysHQ OSS CAD Suite: yosys, sby, eqy, mcy, verilator, iverilog, gtkwave,
# surfer, z3, yices, boolector, bitwuzla, abc, aiger, ghdl, slang, nextpnr ...
FROM fetch AS oss-cad-suite
ARG TARGETARCH
ARG OSS_CAD_SUITE_DATE=2026-12-05
RUN set -eux; \
    case "${TARGETARCH:-amd64}" in amd64) arch=x64 ;; arm64) arch=arm64 ;; *) echo "unsupported arch ${TARGETARCH}"; exit 1 ;; esac; \
    stamp="$(echo "${OSS_CAD_SUITE_DATE}" | tr -d -)"; \
    curl -fsSL --retry 5 -o /tmp/ocs.tgz \
      "https://github.com/YosysHQ/oss-cad-suite-build/releases/download/${OSS_CAD_SUITE_DATE}/oss-cad-suite-linux-${arch}-${stamp}.tgz"; \
    mkdir -p /opt; tar -xzf /tmp/ocs.tgz -C /opt; rm /tmp/ocs.tgz; \
    test -x /opt/oss-cad-suite/bin/yosys

# Verible: SystemVerilog lint / format / syntax-tree tools.
FROM fetch AS verible
ARG TARGETARCH
ARG VERIBLE_VERSION=v0.0-4306-g230db676
RUN set -eux; \
    case "${TARGETARCH:-amd64}" in amd64) arch=x86_64 ;; arm64) arch=arm64 ;; *) exit 1 ;; esac; \
    curl -fsSL --retry 5 -o /tmp/verible.tgz \
      "https://github.com/chipsalliance/verible/releases/download/${VERIBLE_VERSION}/verible-${VERIBLE_VERSION}-linux-static-${arch}.tar.gz"; \
    mkdir -p /opt/verible; tar -xzf /tmp/verible.tgz -C /opt/verible --strip-components=1; rm /tmp/verible.tgz; \
    test -x /opt/verible/bin/verible-verilog-lint

# code-server: VS Code in the browser.
FROM fetch AS code-server
ARG TARGETARCH
ARG CODE_SERVER_VERSION=4.146.0
RUN set -eux; \
    arch="${TARGETARCH:-amd64}"; \
    curl -fsSL --retry 5 -o /tmp/cs.tgz \
      "https://github.com/coder/code-server/releases/download/v${CODE_SERVER_VERSION}/code-server-${CODE_SERVER_VERSION}-linux-${arch}.tar.gz"; \
    mkdir -p /opt/code-server; tar -xzf /tmp/cs.tgz -C /opt/code-server --strip-components=1; rm /tmp/cs.tgz; \
    test -x /opt/code-server/bin/code-server

FROM ghcr.io/astral-sh/uv:${UV_VERSION} AS uv

# -----------------------------------------------------------------------------
# base: shared by every target
# -----------------------------------------------------------------------------
FROM ${BASE_IMAGE} AS base
ARG TARGETARCH
ARG NODE_MAJOR=24
ARG AI_PIPELINE_REPO=https://github.com/KennethLei1492/prebuilt-ai-technique-models.git
ARG AI_PIPELINE_REF=main
ARG DEV_UID=1000
ARG DEV_GID=1000

LABEL org.opencontainers.image.title="multi-purpose-docker" \
      org.opencontainers.image.description="Competition dev environment: AI Banking Hackathon, GhostGate @ IEEE HOST 2027, PennApps XXVII" \
      org.opencontainers.image.source="https://github.com/KennethLei1492/Multi-Purpose-Docker"

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 LC_ALL=C.UTF-8 TZ=UTC \
    VIRTUAL_ENV=/opt/venv \
    UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 \
    NPM_CONFIG_PREFIX=/opt/npm-global \
    RUSTUP_HOME=/opt/rust/rustup CARGO_HOME=/opt/rust/cargo \
    PLATFORMIO_CORE_DIR=/opt/platformio \
    MPD_HOME=/opt/mpd \
    PIPELINE_HOME=/opt/prebuilt-ai-technique-models
ENV PATH=/opt/venv/bin:/opt/mpd/bin:/opt/npm-global/bin:/opt/rust/cargo/bin:/opt/code-server/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# System packages + GitHub CLI + Node.js
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends \
      ca-certificates curl wget gnupg lsb-release software-properties-common \
      build-essential cmake ninja-build pkg-config autoconf automake libtool \
      git git-lfs openssh-client rsync unzip zip xz-utils bzip2 zstd file \
      jq ripgrep fd-find tree tmux vim nano less htop procps iproute2 iputils-ping dnsutils net-tools \
      sudo tini openssl \
      python3 python3-dev python3-venv \
      sqlite3 postgresql-client redis-tools libpq-dev \
      libssl-dev libffi-dev zlib1g-dev libbz2-dev libreadline-dev libsqlite3-dev liblzma-dev; \
    install -d -m 0755 /etc/apt/keyrings; \
    curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli-archive-keyring.gpg; \
    chmod go+r /etc/apt/keyrings/githubcli-archive-keyring.gpg; \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list; \
    curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash -; \
    apt-get install -y --no-install-recommends gh nodejs; \
    ln -sf /usr/bin/fdfind /usr/local/bin/fd; \
    git lfs install --system; \
    rm -rf /var/lib/apt/lists/*

COPY --from=uv /uv /uvx /usr/local/bin/
COPY --from=code-server /opt/code-server /opt/code-server

# Non-root user `dev` (UID 1000) with password-less sudo. Ubuntu images ship a
# `ubuntu` user on UID 1000; remove it so host bind-mounts map cleanly.
RUN set -eux; \
    if id ubuntu >/dev/null 2>&1; then userdel -r ubuntu || true; fi; \
    groupadd -g "${DEV_GID}" dev; \
    useradd -m -s /bin/bash -u "${DEV_UID}" -g dev dev; \
    echo 'dev ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/dev; chmod 0440 /etc/sudoers.d/dev; \
    install -d -o dev -g dev /opt/prebuilt-ai-technique-models /opt/venv /opt/mpd /opt/mpd/bin /opt/npm-global /opt/rust /opt/platformio /workspace /home/dev/.cache

COPY --chown=dev:dev scripts/ /opt/mpd/scripts/
COPY --chown=dev:dev requirements/ /opt/mpd/requirements/
COPY --chown=dev:dev templates/ /opt/mpd/templates/
RUN chmod +x /opt/mpd/scripts/*.sh /opt/mpd/scripts/bin/* \
 && ln -s /opt/mpd/scripts/bin/* /opt/mpd/bin/

USER dev
WORKDIR /workspace

# Python 3.12 venv (uv) + shared Python stack + Node CLIs + AI pipeline
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    set -eux; \
    uv venv --seed --python /usr/bin/python3 /opt/venv; \
    uv pip install -r /opt/mpd/requirements/base.txt; \
    git clone --depth 1 --branch "${AI_PIPELINE_REF}" "${AI_PIPELINE_REPO}" "${PIPELINE_HOME}"; \
    uv pip install "${PIPELINE_HOME}[retrieval]"; \
    python -c "import pipeline_core, pipeline_rag, answer_verification, task_decomposition, parallelization, caching, hybrid_retrieval"; \
    python -m ipykernel install --user --name mpd --display-name "Python 3 (mpd)"

RUN --mount=type=cache,target=/home/dev/.npm,uid=1000,gid=1000 \
    npm install -g pnpm typescript tsx @anthropic-ai/claude-code \
 && pnpm --version && claude --version

EXPOSE 8888 8443 8501 8000 7860 5173 3000
ENTRYPOINT ["/usr/bin/tini", "--", "/opt/mpd/scripts/entrypoint.sh"]
CMD ["bash", "-l"]

# -----------------------------------------------------------------------------
# banking: The AI Banking Hackathon
# -----------------------------------------------------------------------------
FROM base AS banking
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
ENV MPD_TARGET=banking
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    TORCH_INDEX_URL="${TORCH_INDEX_URL}" /opt/mpd/scripts/install-target.sh banking

# -----------------------------------------------------------------------------
# hwsec: GhostGate @ IEEE HOST 2027 (agentic hardware-trojan insertion /
# assurance / remediation). Also the base for GhostGate agent containers.
# -----------------------------------------------------------------------------
FROM base AS hwsec
ARG OPENROAD_DEB_URL=""
ENV MPD_TARGET=hwsec \
    PATH=/opt/venv/bin:/opt/mpd/bin:/opt/npm-global/bin:/opt/rust/cargo/bin:/opt/code-server/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/verible/bin:/opt/oss-cad-suite/bin
COPY --from=oss-cad-suite /opt/oss-cad-suite /opt/oss-cad-suite
COPY --from=verible /opt/verible /opt/verible
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    OPENROAD_DEB_URL="${OPENROAD_DEB_URL}" /opt/mpd/scripts/install-target.sh hwsec

# -----------------------------------------------------------------------------
# hackathon: PennApps XXVII (web, mobile, edge AI, hardware prototypes)
# -----------------------------------------------------------------------------
FROM base AS hackathon
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
ARG SUPABASE_VERSION=3.5.0
ENV MPD_TARGET=hackathon
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    --mount=type=cache,target=/home/dev/.npm,uid=1000,gid=1000 \
    TORCH_INDEX_URL="${TORCH_INDEX_URL}" SUPABASE_VERSION="${SUPABASE_VERSION}" \
    /opt/mpd/scripts/install-target.sh hackathon

# -----------------------------------------------------------------------------
# full: every competition in one image
# -----------------------------------------------------------------------------
FROM hackathon AS full
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
ARG OPENROAD_DEB_URL=""
ENV MPD_TARGET=full \
    PATH=/opt/venv/bin:/opt/mpd/bin:/opt/npm-global/bin:/opt/rust/cargo/bin:/opt/code-server/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/opt/verible/bin:/opt/oss-cad-suite/bin
COPY --from=oss-cad-suite /opt/oss-cad-suite /opt/oss-cad-suite
COPY --from=verible /opt/verible /opt/verible
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    TORCH_INDEX_URL="${TORCH_INDEX_URL}" OPENROAD_DEB_URL="${OPENROAD_DEB_URL}" \
    /opt/mpd/scripts/install-target.sh banking hwsec hackathon

# -----------------------------------------------------------------------------
# ai: the Advanced-AI-Technique-Models pipeline (private) + a browser chat page.
# LOCAL BUILD ONLY (ADR-004). The models come from a named build context that
# points at your private clone; this public repository holds no model code, CI
# never builds this target, and its image is tagged mpd-ai:local, never ghcr.io.
#   Start-AI.cmd (double-click)  or  docker compose --profile ai up --build ai
# Model calls run through Claude Code on your claude.ai Max plan (no API key).
# -----------------------------------------------------------------------------
FROM ${AI_BASE_IMAGE} AS ai
ARG CLAUDE_CODE_VERSION=latest
ENV MPD_TARGET=ai \
    AI_MODELS_HOME=/opt/advanced-ai-models \
    PIPELINE_BACKEND=claude-code \
    AI_UI_PORT=7860
USER root
RUN install -d -o dev -g dev /opt/advanced-ai-models /opt/mpd/ai
USER dev
# Only what the packages, skills, plugin and tests need: no .venv, .git, benchmark baselines or caches.
COPY --from=models --chown=dev:dev pyproject.toml README.md requirements.txt /opt/advanced-ai-models/
COPY --from=models --chown=dev:dev common /opt/advanced-ai-models/common
COPY --from=models --chown=dev:dev hybrid_retrieval_model /opt/advanced-ai-models/hybrid_retrieval_model
COPY --from=models --chown=dev:dev task_decomposition_model /opt/advanced-ai-models/task_decomposition_model
COPY --from=models --chown=dev:dev answer_verification_model /opt/advanced-ai-models/answer_verification_model
COPY --from=models --chown=dev:dev parallelization_model /opt/advanced-ai-models/parallelization_model
COPY --from=models --chown=dev:dev caching_model /opt/advanced-ai-models/caching_model
COPY --from=models --chown=dev:dev pipeline_rag_model /opt/advanced-ai-models/pipeline_rag_model
COPY --from=models --chown=dev:dev engineering_solver_model /opt/advanced-ai-models/engineering_solver_model
COPY --from=models --chown=dev:dev eval_lab_model /opt/advanced-ai-models/eval_lab_model
COPY --from=models --chown=dev:dev mcp_server /opt/advanced-ai-models/mcp_server
COPY --from=models --chown=dev:dev local_lm_model /opt/advanced-ai-models/local_lm_model
COPY --from=models --chown=dev:dev examples /opt/advanced-ai-models/examples
COPY --from=models --chown=dev:dev docs /opt/advanced-ai-models/docs
COPY --from=models --chown=dev:dev benchmarks/data /opt/advanced-ai-models/benchmarks/data
COPY --from=models --chown=dev:dev skills /opt/advanced-ai-models/skills
COPY --from=models --chown=dev:dev agents /opt/advanced-ai-models/agents
COPY --from=models --chown=dev:dev .claude-plugin /opt/advanced-ai-models/.claude-plugin
COPY --from=models --chown=dev:dev tools /opt/advanced-ai-models/tools
COPY --chown=dev:dev ai/ /opt/mpd/ai/
RUN --mount=type=cache,target=/home/dev/.cache/uv,uid=1000,gid=1000 \
    set -eux; \
    find /opt/advanced-ai-models -name __pycache__ -type d -prune -exec rm -rf {} +; \
    uv pip install --reinstall-package prebuilt-ai-technique-models "/opt/advanced-ai-models[lm,retrieval]" \
      fastapi uvicorn psutil markdown-it-py pygments python-multipart httpx pypdf; \
    python -c "import pipeline_core, local_lm, engineering_solver, engineering_tools_mcp, fastapi, uvicorn, psutil, markdown_it, pygments, multipart; assert pipeline_core.__version__ >= '2.1', pipeline_core.__version__"; \
    chmod +x /opt/mpd/ai/bin/* /opt/mpd/ai/smoke-test.sh; \
    ln -sf /opt/mpd/ai/bin/* /opt/mpd/bin/
# A current Claude Code: older releases refuse newer models (e.g. Fable needs 2.1.290+).
RUN --mount=type=cache,target=/home/dev/.npm,uid=1000,gid=1000 \
    npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" && claude --version
EXPOSE 7860
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["sh", "-c", "curl -fsS http://127.0.0.1:7860/ >/dev/null || exit 1"]
CMD ["mpd-ai"]
