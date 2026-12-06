#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# install-target.sh <target> [<target> ...]
#
# Single source of truth for what each competition target adds on top of the
# `base` stage. Used by the Dockerfile (banking, hwsec, hackathon, full) and
# usable at runtime to grow an image:  install-target.sh hwsec
#
# Targets:
#   banking    The AI Banking Hackathon       requirements/banking.txt
#   hwsec      GhostGate @ IEEE HOST 2027     requirements/hwsec.txt
#   hackathon  PennApps XXVII                 requirements/hackathon.txt
#
# All Python packages for the requested targets are resolved in ONE uv call so
# the combined environment is consistent.
# -----------------------------------------------------------------------------
set -euo pipefail

MPD_HOME="${MPD_HOME:-/opt/mpd}"
REQ="${MPD_HOME}/requirements"
TORCH_INDEX_URL="${TORCH_INDEX_URL:-https://download.pytorch.org/whl/cpu}"
SUPABASE_VERSION="${SUPABASE_VERSION:-3.5.0}"
OPENROAD_DEB_URL="${OPENROAD_DEB_URL:-}"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then SUDO="sudo"; fi
ARCH="$(dpkg --print-architecture)"

log() { printf '\n\033[1;36m[install-target]\033[0m %s\n' "$*"; }

[ "$#" -gt 0 ] || { echo "usage: install-target.sh banking|hwsec|hackathon ..." >&2; exit 2; }

apt_pkgs=()
req_files=()
need_torch=0
want_rust=0
want_arduino=0
want_supabase=0
want_openroad=0
npm_pkgs=()

for target in "$@"; do
  case "$target" in
    banking)
      apt_pkgs+=(libgomp1 poppler-utils)
      req_files+=("${REQ}/banking.txt")
      need_torch=1
      ;;
    hwsec)
      # graphviz: `yosys show`; klayout: GDS/netlist viewing; binwalk/libusb:
      # firmware + board-level hardware hacking; x11 libs for GTKWave via WSLg/X11.
      # iverilog from the distro (not OSS CAD Suite): /usr/bin precedes
      # /opt/oss-cad-suite/bin on PATH, so cocotb drives a simulator built
      # against the system libs, avoiding the bundled-libexpat symbol clash
      # when its VPI dlopens the system libpython.
      apt_pkgs+=(iverilog \
                 graphviz klayout binwalk libusb-1.0-0 libftdi1-2 \
                 libgtk-3-0 libcanberra-gtk3-module xauth x11-apps)
      req_files+=("${REQ}/hwsec.txt")
      [ -n "${OPENROAD_DEB_URL}" ] && want_openroad=1
      ;;
    hackathon)
      apt_pkgs+=(ffmpeg libgl1 libglib2.0-0 libsm6 libxext6 \
                 openjdk-21-jdk-headless golang-go \
                 libusb-1.0-0 mosquitto-clients imagemagick)
      req_files+=("${REQ}/hackathon.txt")
      need_torch=1
      want_rust=1
      want_arduino=1
      want_supabase=1
      npm_pkgs+=(vercel firebase-tools wrangler)
      ;;
    *)
      echo "unknown target: ${target} (expected banking|hwsec|hackathon)" >&2
      exit 2
      ;;
  esac
done

# ---- apt ---------------------------------------------------------------------
if [ "${#apt_pkgs[@]}" -gt 0 ]; then
  log "apt: ${apt_pkgs[*]}"
  $SUDO apt-get update
  $SUDO apt-get install -y --no-install-recommends "${apt_pkgs[@]}"
  $SUDO rm -rf /var/lib/apt/lists/*
fi

# ---- PyTorch first, from its own index (CPU by default, CUDA via build arg) --
if [ "$need_torch" -eq 1 ]; then
  log "torch from ${TORCH_INDEX_URL}"
  uv pip install --index-url "${TORCH_INDEX_URL}" -r "${REQ}/torch.txt"
fi

# ---- Python: all requested targets in one resolution -------------------------
if [ "${#req_files[@]}" -gt 0 ]; then
  args=(-r "${REQ}/base.txt")
  for f in "${req_files[@]}"; do args+=(-r "$f"); done
  log "python: ${req_files[*]}"
  uv pip install "${args[@]}"
fi

# ---- Rust (PennApps) ----------------------------------------------------------
if [ "$want_rust" -eq 1 ] && ! command -v rustc >/dev/null 2>&1; then
  log "rustup (stable, minimal + rustfmt + clippy)"
  curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain stable --no-modify-path
  /opt/rust/cargo/bin/rustup component add rustfmt clippy
fi

# ---- arduino-cli (PennApps hardware prototypes) -------------------------------
if [ "$want_arduino" -eq 1 ] && ! command -v arduino-cli >/dev/null 2>&1; then
  log "arduino-cli"
  curl -fsSL https://raw.githubusercontent.com/arduino/arduino-cli/master/install.sh | BINDIR="${MPD_HOME}/bin" sh
fi

# ---- Supabase CLI (PennApps backend-in-a-box) ---------------------------------
if [ "$want_supabase" -eq 1 ] && ! command -v supabase >/dev/null 2>&1; then
  log "supabase CLI ${SUPABASE_VERSION}"
  tmp="$(mktemp -d)"
  curl -fsSL --retry 5 -o "${tmp}/supabase.deb" \
    "https://github.com/supabase/cli/releases/download/v${SUPABASE_VERSION}/supabase_${SUPABASE_VERSION}_linux_${ARCH}.deb"
  $SUDO apt-get install -y "${tmp}/supabase.deb"
  rm -rf "${tmp}"
fi

# ---- Node CLIs ------------------------------------------------------------------
if [ "${#npm_pkgs[@]}" -gt 0 ]; then
  log "npm -g: ${npm_pkgs[*]}"
  npm install -g "${npm_pkgs[@]}"
fi

# ---- OpenROAD (optional, in-image; default is the compose sidecar) -----------
if [ "$want_openroad" -eq 1 ]; then
  log "OpenROAD from ${OPENROAD_DEB_URL}"
  tmp="$(mktemp -d)"
  curl -fsSL --retry 5 -o "${tmp}/openroad.deb" "${OPENROAD_DEB_URL}"
  $SUDO apt-get update
  $SUDO apt-get install -y "${tmp}/openroad.deb"
  $SUDO rm -rf /var/lib/apt/lists/* "${tmp}"
fi

log "done: $*"
