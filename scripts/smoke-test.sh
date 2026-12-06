#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# smoke-test.sh [target]   — prove the image works, not just that it built.
# Default target = $MPD_TARGET. `full` runs every suite.
# Each suite exercises a real workflow from the competition it serves.
# -----------------------------------------------------------------------------
set -euo pipefail
TARGET="${1:-${MPD_TARGET:-base}}"
WORK="$(mktemp -d)"
TEMPLATES="${MPD_HOME:-/opt/mpd}/templates"
export PIPELINE_OFFLINE=1 MPLBACKEND=Agg

pass() { printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
section() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null || { echo "missing command: $1"; exit 1; }; pass "$1"; }
# soft() reports presence without failing — for optional / GUI / exotic tools
# that a headless CI box may not ship and the smoke workflow does not exercise.
soft() { if command -v "$1" >/dev/null; then pass "$1"; else printf '  - %s not present (optional)\n' "$1"; fi; }

suite_base() {
  section "base"
  for c in python uv node pnpm npm git gh claude code-server jupyter tini; do need "$c"; done
  uv pip check && pass "python environment consistent (uv pip check)"
  python - <<'EOF'
import anthropic, openai, litellm, fastapi, streamlit, gradio, pandas, polars, duckdb, mcp
import pipeline_core, pipeline_rag, answer_verification, task_decomposition, parallelization, caching, hybrid_retrieval
print("  imports ok")
EOF
  (cd "${PIPELINE_HOME}" && python pipeline_rag_model/examples/basic_usage.py >"${WORK}/pipeline.log" 2>&1) \
    && pass "prebuilt-ai pipeline example (offline)"
}

suite_banking() {
  section "banking"
  cp -r "${TEMPLATES}/banking" "${WORK}/banking" && cd "${WORK}/banking"
  python generate_data.py --rows 20000
  python train_fraud.py | tee "${WORK}/model_card.txt"
  python - <<'EOF'
import json
card = json.load(open("models/model_card.json"))
assert card["roc_auc"] > 0.7, card
from fastapi.testclient import TestClient
from api import app
c = TestClient(app)
r = c.post("/score", json={"amount": 2500, "hour": 3, "is_foreign": 1, "device_new": 1,
                           "channel": "wire", "merchant_category": "crypto_exchange"})
assert r.status_code == 200, r.text
print("  score:", r.json())
r = c.post("/redact", json={"text": "Call John Smith at 212-555-0199 or john.smith@example.com"})
assert r.status_code == 200 and "john.smith@example.com" not in r.json()["redacted"], r.text
print("  redact:", r.json())
r = c.post("/policy-qa", json={"question": "When must a suspicious activity report be filed?"})
assert r.status_code == 200 and "aml_policy" in r.text, r.text
print("  policy-qa:", r.json()["status"], r.json()["sources"])
EOF
  pass "banking template: data -> model -> API -> PII redaction -> grounded policy Q&A"
}

suite_hwsec() {
  section "hwsec"
  # Core EDA tools the GhostGate template actually drives (make check: formal,
  # cover, equivalence, Icarus sim, synth stat). These are hard requirements.
  for c in yosys sby verilator iverilog vvp; do need "$c"; done
  # At least one SMT solver must be present (secure_reg.sby uses the yices
  # backend; any of these satisfies the formal flow).
  have_solver=0
  for s in yices-smt2 yices z3 boolector bitwuzla; do
    if command -v "$s" >/dev/null; then pass "solver: $s"; have_solver=1; fi
  done
  [ "$have_solver" -eq 1 ] || { echo "no SMT solver found on PATH"; exit 1; }
  # Equivalence/mutation helpers, linters and GUI viewers are useful for the
  # competition but not exercised by this smoke run, and may be absent from a
  # given OSS CAD Suite build — report, do not fail.
  for c in eqy mcy verible-verilog-lint verible-verilog-syntax gtkwave surfer; do soft "$c"; done
  # Python HW libs: only cocotb is required (drives the sim); the rest are
  # reported so a missing optional package never fails the gate.
  python - <<'EOF'
import importlib, sys
required = ["cocotb"]
optional = ["pyslang", "pyuvm", "vcdvcd", "vcd", "pyverilog", "networkx", "edalize", "cocotb_tools"]
missing = []
for m in required:
    try:
        importlib.import_module(m); print("  import", m, "ok")
    except Exception as e:  # noqa: BLE001
        missing.append((m, repr(e)))
for m in optional:
    try:
        importlib.import_module(m); print("  import", m, "ok (optional)")
    except Exception as e:  # noqa: BLE001
        print("  import", m, "unavailable (optional):", type(e).__name__)
if missing:
    for m, e in missing:
        print("  MISSING REQUIRED:", m, "->", e)
    sys.exit(1)
EOF
  pass "python hw libs (cocotb required; others optional)"
  cp -r "${TEMPLATES}/ghostgate" "${WORK}/ghostgate" && cd "${WORK}/ghostgate"
  make check
  python agent/assurance_agent.py --design rtl/secure_reg_trojan.v \
      --threat-model agent/threat_model.json --offline --out build/package.json
  python - <<'EOF'
import json, sys
p = json.load(open("build/package.json"))
if p.get("verdict") != "quarantine":
    print("UNEXPECTED verdict on trojan (expected quarantine):")
    print(json.dumps(p, indent=2)[:3000]); sys.exit(1)
EOF
  python agent/assurance_agent.py --design rtl/secure_reg.v \
      --threat-model agent/threat_model.json --offline --out build/package_clean.json
  python - <<'EOF'
import json, sys
p = json.load(open("build/package_clean.json"))
if p.get("verdict") != "certify":
    print("UNEXPECTED verdict on clean (expected certify):")
    print(json.dumps(p, indent=2)[:3000]); sys.exit(1)
EOF
  pass "GhostGate template: formal, cover, trojan caught, equivalence, cocotb, agent certify/quarantine"
}

suite_hackathon() {
  section "hackathon"
  for c in rustc cargo go java arduino-cli pio mpremote supabase vercel firebase wrangler ffmpeg; do need "$c"; done
  python - <<'EOF'
import torch, torchvision, onnx, onnxruntime as ort, cv2, transformers, ultralytics, sklearn, pygame
from ai_edge_litert.interpreter import Interpreter  # noqa: F401
import fhir.resources, paho.mqtt, supabase, firebase_admin, esptool
import numpy as np, tempfile, os
m = torch.nn.Sequential(torch.nn.Linear(4, 8), torch.nn.ReLU(), torch.nn.Linear(8, 2)).eval()
p = os.path.join(tempfile.mkdtemp(), "m.onnx")
torch.onnx.export(m, torch.randn(1, 4), p, input_names=["x"], output_names=["y"])
out = ort.InferenceSession(p).run(None, {"x": np.random.rand(1, 4).astype(np.float32)})[0]
assert out.shape == (1, 2)
print("  torch -> onnx -> onnxruntime ok")
EOF
  cp -r "${TEMPLATES}/pennapps" "${WORK}/pennapps" && cd "${WORK}/pennapps"
  python -c "from fastapi.testclient import TestClient; from backend.app import app; c=TestClient(app); c.post('/readings', json={'ts':1,'volts':1.2}); assert c.get('/stats').json()['count']==1"
  cargo new --quiet "${WORK}/hello-rs" && (cd "${WORK}/hello-rs" && cargo run --quiet)
  pass "PennApps toolchain: edge-AI export/inference, backend, Rust"
}

suite_base
case "$TARGET" in
  base) ;;
  banking) suite_banking ;;
  hwsec) suite_hwsec ;;
  hackathon) suite_hackathon ;;
  full) suite_banking; suite_hwsec; suite_hackathon ;;
  *) echo "unknown target ${TARGET}"; exit 2 ;;
esac
rm -rf "${WORK}"
printf '\n\033[1;32mSMOKE TEST PASSED: %s\033[0m\n' "${TARGET}"
