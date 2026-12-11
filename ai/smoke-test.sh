#!/usr/bin/env bash
# smoke-test.sh for the `ai` target — offline: no sign-in, no model call, no network.
#   docker compose --profile ai run --rm ai /opt/mpd/ai/smoke-test.sh          # quick (about 30 s)
#   docker compose --profile ai run --rm ai /opt/mpd/ai/smoke-test.sh --full   # plus the models' own test suite
set -euo pipefail
export PIPELINE_OFFLINE=1
ROOT="${AI_MODELS_HOME:-/opt/advanced-ai-models}"
pass() { printf '\033[1;32m  ✔ %s\033[0m\n' "$*"; }
section() { printf '\n\033[1;36m== %s\033[0m\n' "$*"; }

section "ai: models"
python - <<'EOF'
import pipeline_core, pipeline_rag, answer_verification, task_decomposition, parallelization, caching, hybrid_retrieval
import engineering_solver, eval_lab, engineering_tools_mcp, local_lm
assert pipeline_core.__version__ >= "2.1", pipeline_core.__version__
from pipeline_core import make_llm, MockLLM
assert isinstance(make_llm(), MockLLM)  # offline here; the page uses Claude Code on the Max plan
from engineering_solver.gate import run_gate
rep = run_gate("I = P/V = 60 W / 12 V = 6 A\n\nAnswer: 6 A", task="Find the current")
assert rep.hard_issues >= 1, "the answer checker missed a planted error"
from local_lm import generate, load_default
model, tok = load_default()
assert generate(model, tok, "The pump", 8, seed=0).text
print(f"  models {pipeline_core.__version__}: imports, answer checker and local LM ok")
EOF
pass "models"

python "${ROOT}/tools/plugin_launcher.py" run -m engineering_tools_mcp --list-tools | grep -q check_engineering_answer
pass "engineering-tools MCP server"

(cd /opt/mpd/ai && python -c "import app; app.build_ui()")
pass "chat page builds"

claude --version >/dev/null
pass "claude $(claude --version | head -1)"

if [ "${1:-}" = "--full" ]; then
  section "ai: the models' own test suite"
  # benchmarks/tests needs the repository's git history (it rebuilds the original version), which the image omits
  (cd "${ROOT}" && python -m pytest -q -p no:cacheprovider --ignore=benchmarks/tests)
  pass "test suite"
fi
