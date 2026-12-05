#!/usr/bin/env bash
# Container entrypoint (run under tini). Loads optional per-workspace env and
# executes the requested command.
set -euo pipefail

# Per-project overrides kept next to the code, never baked into the image.
if [ -f /workspace/.env.container ]; then
  set -a
  # shellcheck disable=SC1091
  . /workspace/.env.container
  set +a
fi

# Make sure tool caches that live on the workspace volume exist.
mkdir -p "${HOME}/.cache" 2>/dev/null || true

if [ "$#" -eq 0 ]; then
  set -- bash -l
fi

# First interactive shell: show what is installed.
if [ "${1:-}" = "bash" ] && [ -t 1 ] && [ -z "${MPD_QUIET:-}" ]; then
  mpd-info --short || true
fi

exec "$@"
