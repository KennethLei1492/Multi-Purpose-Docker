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
  for c in yosys sby eqy mcy verilator iverilog vvp gtkwave yices-smt2 z3 bitwuzla verible-verilog-lint verible-verilog-syntax; do need "$c"; done
  python -c "import cocotb, pyslang, pyuvm, vcdvcd, vcd" && pass "python hw libs"
  cp -r "${TEMPLATES}/ghostgate" "${WORK}/ghostgate" && cd "${WORK}/ghostgate"
  make check
  python agent/assurance_agent.py --design rtl/secure_reg_trojan.v \
      --threat-model agent/threat_model.json --offline --out build/package.json
  python -c "import json; p=json.load(open('build/package.json')); assert p['verdict']=='quarantine', p['verdict']"
  python agent/assurance_agent.py --design rtl/secure_reg.v \
      --threat-model agent/threat_model.json --offline --out build/package_clean.json
  python -c "import json; p=json.load(open('build/package_clean.json')); assert p['verdict']=='certify', p['verdict']"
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
