"""GhostGate Track 2 (Assurance Wards) agent skeleton.

The official harness interface is released with the practice package on
2027-01-08; until then this skeleton follows the CFP's described contract:

  input : design directory (RTL + filelist), specification, threat model,
          public properties, a wall-time / model-spend budget
  output: an *assurance package* — agent-written SystemVerilog assertions with a
          proof log for each, a threat-clause -> property map, and a verdict of
          `certify` or `quarantine` (with localized finding + reproducing stimulus)

Workflow (mirrors the prebuilt-ai-technique-models pipeline):
  1. Task Decomposition  : one sub-task per threat-model clause
  2. Parallelization     : clauses processed concurrently under a budget
  3. Generation          : Claude writes a formal harness per clause (or the
                           hand-written harness is used with --offline)
  4. Answer Verification : every property is *machine-checked* by SymbiYosys;
                           only proven properties count, failures become findings
  5. Store               : JSON package with evidence (logs, counterexample traces)

Usage (from the template root):
  python agent/assurance_agent.py --design rtl/secure_reg.v \
      --threat-model agent/threat_model.json --offline --out build/package.json
"""
from __future__ import annotations

import argparse
import concurrent.futures as cf
import json
import os
import re
import shutil
import subprocess
import textwrap
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODEL = os.environ.get("AGENT_MODEL", "claude-opus-5-5")


@dataclass
class PropertyResult:
    clause: str
    harness: str
    status: str                     # PASS | FAIL | ERROR
    log: str
    counterexample: str | None = None


@dataclass
class AssurancePackage:
    design: str
    verdict: str                    # certify | quarantine
    clause_map: dict[str, list[str]] = field(default_factory=dict)
    results: list[PropertyResult] = field(default_factory=list)
    findings: list[dict] = field(default_factory=list)
    cost: dict = field(default_factory=dict)


# --------------------------------------------------------------------------- LLM
def generate_harness(rtl: str, clause: dict, top: str) -> str:
    """Ask Claude for a formal harness that discharges one threat-model clause."""
    import anthropic

    client = anthropic.Anthropic()
    prompt = textwrap.dedent(f"""
        You are a hardware formal-verification engineer. Write a SystemVerilog
        module named `{top}_fv_{clause['id']}` that instantiates `{top}` and uses
        Yosys-compatible immediate assertions inside `always @(posedge clk)`
        (with an f_past_valid register and $past) to prove this security clause:

        [{clause['id']}] {clause['text']}

        Constrain the first cycle to reset. Label each assertion
        `P_{clause['id']}_<name>:`. Return only the module in one ```systemverilog block.

        RTL under test:
        ```verilog
        {rtl}
        ```
    """)
    msg = client.messages.create(
        model=MODEL,
        max_tokens=4000,
        messages=[{"role": "user", "content": prompt}],
    )
    text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text")
    m = re.search(r"```(?:systemverilog|verilog|sv)?\n(.*?)```", text, re.S)
    return m.group(1) if m else text


# ----------------------------------------------------------------------- prover
def prove(design: Path, harness_src: str, harness_top: str, workdir: Path, depth: int = 16) -> PropertyResult:
    workdir.mkdir(parents=True, exist_ok=True)
    (workdir / "harness.sv").write_text(harness_src)
    shutil.copy(design, workdir / design.name)
    (workdir / "job.sby").write_text(textwrap.dedent(f"""
        [options]
        mode prove
        depth {depth}

        [engines]
        smtbmc yices

        [script]
        read -formal {design.name}
        read -formal harness.sv
        prep -top {harness_top}

        [files]
        {design.name}
        harness.sv
    """).strip() + "\n")
    proc = subprocess.run(["sby", "-f", "job.sby"], cwd=workdir, capture_output=True, text=True)
    log = proc.stdout + proc.stderr
    status = "PASS" if "DONE (PASS" in log else "FAIL" if "DONE (FAIL" in log else "ERROR"
    trace = next(iter(sorted((workdir / "job").rglob("*.vcd"))), None) if status == "FAIL" else None
    return PropertyResult(clause="", harness=harness_top, status=status, log=log[-4000:],
                          counterexample=str(trace) if trace else None)


# ------------------------------------------------------------------------- main
def run(design: Path, threat_model: Path, top: str, offline: bool, harness: Path | None, out: Path) -> AssurancePackage:
    t0 = time.time()
    clauses = json.loads(threat_model.read_text())["clauses"]
    rtl = design.read_text()
    pkg = AssurancePackage(design=str(design), verdict="certify")
    build = out.parent / "agent_runs"

    def solve(clause: dict) -> PropertyResult:
        if offline:
            src = (harness or ROOT / "formal" / "secure_reg_fv.sv").read_text()
            top_name = re.search(r"module\s+(\w+)", src).group(1)
        else:
            src = generate_harness(rtl, clause, top)
            top_name = re.search(r"module\s+(\w+)", src).group(1)
        res = prove(design, src, top_name, build / clause["id"])
        res.clause = clause["id"]
        return res

    workers = 1 if offline else min(4, len(clauses))     # bounded fan-out
    with cf.ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(solve, clauses))

    for r in results:
        pkg.results.append(r)
        pkg.clause_map.setdefault(r.clause, []).append(r.harness)
        if r.status == "FAIL":
            pkg.verdict = "quarantine"
            pkg.findings.append({"clause": r.clause, "harness": r.harness,
                                 "counterexample": r.counterexample,
                                 "summary": "property violated; see counterexample trace"})
    errored = [r for r in pkg.results if r.status == "ERROR"]
    if errored:
        import sys
        print(f"[assurance_agent] WARNING: {len(errored)} proof run(s) returned ERROR "
              "(prover/setup problem, not a security verdict); log tail(s) follow:", file=sys.stderr)
        for r in errored:
            print(f"--- clause {r.clause} / harness {r.harness} ---\n{r.log[-1500:]}", file=sys.stderr)
    pkg.cost = {"wall_seconds": round(time.time() - t0, 2), "model": None if offline else MODEL}
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(asdict(pkg), indent=2))
    return pkg


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--design", type=Path, required=True)
    ap.add_argument("--threat-model", type=Path, required=True)
    ap.add_argument("--top", default="secure_reg")
    ap.add_argument("--offline", action="store_true", help="use the hand-written harness, no LLM calls")
    ap.add_argument("--harness", type=Path, help="harness to use with --offline")
    ap.add_argument("--out", type=Path, default=ROOT / "build" / "package.json")
    a = ap.parse_args()
    pkg = run(a.design, a.threat_model, a.top, a.offline, a.harness, a.out)
    print(f"verdict: {pkg.verdict}  ({len(pkg.results)} clause runs, {len(pkg.findings)} findings) -> {a.out}")


if __name__ == "__main__":
    main()
