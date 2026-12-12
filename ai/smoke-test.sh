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

section "ai: the page server"
TMP="$(mktemp -d)"
mkdir -p "${TMP}/ws"
(cd /opt/mpd/ai && AI_DATA_DIR="${TMP}/data" WORKSPACE_ROOT="${TMP}/ws" python - <<'EOF'
import time
from fastapi.testclient import TestClient
import server, engine

c = TestClient(server.app)
assert c.get("/").status_code == 200 and "app.js" in c.get("/").text
st = c.get("/api/state").json()
assert {"plan", "threads", "active", "settings", "resources"} <= set(st)
meta = c.get("/api/meta").json()
assert "solver" in meta["modes"] and meta["models"]

def run(body):
    job = c.post("/api/jobs", json=body).json()
    for _ in range(300):
        j = c.get(f"/api/jobs/{job['id']}").json()
        if j["status"] not in ("queued", "running"):
            return j
        time.sleep(0.1)
    raise AssertionError("job did not finish")

j = run({"mode": "check", "prompt": "I = P/V = 60 W / 12 V = 6 A\n\nAnswer: 6 A", "options": {"task": "Find the current"}})
assert j["status"] == "done" and "hard problem" in j["result"], j
assert [e["type"] for e in j["events"]][:2] == ["status", "status"] and any(e["type"] == "stage_start" for e in j["events"])
j2 = run({"mode": "local", "prompt": "The pump", "options": {"max_new_tokens": 8}})
assert j2["status"] == "done" and "Perplexity" in j2["result"]
t = c.get(f"/api/threads/{j['thread_id']}").json()
assert [m["role"] for m in t["messages"]] == ["user", "assistant"] and t["messages"][1]["html"]
body = c.get(f"/api/jobs/{j['id']}/stream").text
assert "event: step" in body and '"type": "end"' in body           # replay after the fact
assert "Check an answer" in c.get("/api/log/export?format=md").text
assert c.post("/api/jobs", json={"mode": "check", "prompt": "x"}, headers={"Origin": "http://evil.example"}).status_code == 403
assert c.get("/", headers={"Host": "evil.example"}).status_code == 403
assert (engine.AI_DIR / "prompt-log.jsonl").exists()
print("  page: jobs, live steps, replay, prompt log and the localhost-only guard ok")

# the page's files, the logo and the thread data the note view shows
logo = c.get("/favicon.svg")
assert logo.status_code == 200 and logo.text.lstrip().startswith("<svg") and "Advanced AI Technique Models" in logo.text
for path in ("/web/app.js", "/web/app.css"):
    assert c.get(path).status_code == 200, path
tj = t["jobs"][0]
assert {"models_reported", "usage", "effort", "started", "finished"} <= set(tj), sorted(tj)
# settings: the new CPU setting is clamped to the container's cores
cores = __import__("os").cpu_count() or 1
assert c.post("/api/settings", json={"build_cpus": 999}).json()["build_cpus"] == cores
assert c.post("/api/settings", json={"build_cpus": -3}).json()["build_cpus"] == 0
# builds get every core: parallel make, pytest-xdist and the rule that tells Claude to use them
env = engine.build_env({"build_cpus": 0})
assert env["MAKEFLAGS"] == f"-j{cores}" and env["PYTEST_XDIST_AUTO_NUM_WORKERS"] == str(cores)
assert "ANTHROPIC_API_KEY" not in env
assert f"{cores} CPU cores" in engine.build_rules({}) and engine.machine({"build_cpus": 1})[0] == 1
# a conversation with a prompt still running cannot be deleted
server.store._x("INSERT INTO jobs(id, thread_id, kind, mode, prompt, status, created, options) VALUES(?,?,?,?,?,?,?,?)",
                ("j_smoke_blocker", j["thread_id"], "model", "chat", "x", "running", time.time(), "{}"))
assert c.delete(f"/api/threads/{j['thread_id']}").status_code == 409
server.store.update_job("j_smoke_blocker", status="done")
assert c.delete(f"/api/threads/{j['thread_id']}").status_code == 200
# a running build's busy processes are found below its claude process (here: a shell running a busy python)
import os, signal, subprocess, types
p = subprocess.Popen(["sh", "-c", "python3 -c 'while True: pass' & sleep 30"], start_new_session=True)
server.jobs.running["j_smoke_activity"] = types.SimpleNamespace(proc=p, job={"kind": "build", "project": "smoke-activity"})
try:
    act = None
    for _ in range(48):
        time.sleep(0.25)
        act = server.job_activity("j_smoke_activity")
        if act and act["busy_count"]:
            break
    assert act and act["busy_count"] >= 1 and act["busy"][0]["cpu"] > 30 and act["busy"][0]["label"].startswith("python3"), act
finally:
    server.jobs.running.pop("j_smoke_activity", None)
    os.killpg(p.pid, signal.SIGKILL)
print("  page: logo, front-end files, thread jobs, CPU setting, parallel build env, delete guard and build activity ok")
EOF
)
rm -rf "${TMP}"
node --check /opt/mpd/ai/web/app.js
pass "page server"

claude --version >/dev/null
pass "claude $(claude --version | head -1)"

if [ "${1:-}" = "--full" ]; then
  section "ai: the models' own test suite"
  # benchmarks/tests needs the repository's git history (it rebuilds the original version), which the image omits
  (cd "${ROOT}" && python -m pytest -q -p no:cacheprovider --ignore=benchmarks/tests)
  pass "test suite"
fi
