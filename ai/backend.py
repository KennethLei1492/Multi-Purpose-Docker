"""Shared helpers for the AI models page: sign-in status, documents, the deterministic checker, the local model.

Every model call goes through Claude Code signed in with the user's claude.ai Max plan
(``pipeline_core.ClaudeCodeLLM``): API keys are stripped from the ``claude`` process and the plan is checked first,
so nothing is billed per token. The deterministic checks and the local language model need no sign-in at all.

The models themselves come from the private Advanced-AI-Technique-Models repository, copied into the image at build
time (``/opt/advanced-ai-models``); these files only wire them to the page.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional, Sequence

MODELS_HOME = Path(os.environ.get("AI_MODELS_HOME", "/opt/advanced-ai-models"))
WORKSPACE = Path(os.environ.get("WORKSPACE_ROOT", "/workspace"))
EXAMPLES = MODELS_HOME / "examples"
if EXAMPLES.is_dir() and str(EXAMPLES) not in sys.path:
    sys.path.append(str(EXAMPLES))

from pipeline_core.claude_code_llm import check_plan, find_claude, plan_env  # noqa: E402
from pipeline_core.models import known_models, profile_for  # noqa: E402

MODEL_CHOICES = ["fable", "opus", "sonnet", "haiku", "inherit"] + [m for m in known_models() if "mythos" not in m]
EFFORTS = ["low", "medium", "high", "xhigh", "max"]
TEXT_SUFFIXES = {
    ".txt", ".md", ".markdown", ".rst", ".csv", ".tsv", ".json", ".jsonl", ".yaml", ".yml", ".toml", ".ini", ".cfg",
    ".py", ".js", ".ts", ".tsx", ".jsx", ".c", ".h", ".cpp", ".hpp", ".cs", ".java", ".go", ".rs", ".rb", ".php",
    ".v", ".sv", ".vhd", ".vhdl", ".m", ".r", ".sql", ".sh", ".ps1", ".html", ".css", ".xml", ".tex", ".log",
}
MAX_DOC_CHARS = 400_000


@dataclass
class PlanInfo:
    ok: bool
    message: str
    plan: Optional[str] = None


def plan_status(refresh: bool = False) -> PlanInfo:
    """Whether Claude Code in this container is signed in with an allowed claude.ai plan."""
    st = check_plan(refresh=refresh)
    if st.ok:
        return PlanInfo(True, f"Signed in to Claude Code on your {(st.plan or 'max').title()} plan. Model calls use the plan's included usage; no API billing.", st.plan)
    return PlanInfo(False, f"Not signed in: {st.reason}. Run Start-AI.cmd -SignIn on your computer.", None)


def model_info(name: str) -> dict[str, Any]:
    prof = profile_for(name)
    return {"name": name, "model": prof.model, "family": prof.family, "efforts": list(prof.efforts), "note": prof.note}


# --------------------------------------------------------------------------- documents
def read_documents(paths: Sequence[str]) -> tuple[list[dict[str, Any]], list[str]]:
    """Read attached files as text documents. Returns (documents, notes about skipped files)."""
    docs: list[dict[str, Any]] = []
    notes: list[str] = []
    total = 0
    for raw in paths or []:
        p = Path(raw)
        name = p.name
        text = None
        try:
            if p.suffix.lower() == ".pdf":
                text = _pdf_text(p)
                if text is None:
                    notes.append(f"{name}: PDF reading needs pypdf; skipped")
                    continue
            elif p.suffix.lower() in TEXT_SUFFIXES or not p.suffix:
                text = p.read_text(encoding="utf-8", errors="replace")
            else:
                notes.append(f"{name}: not a text file; skipped")
                continue
        except OSError as exc:
            notes.append(f"{name}: could not be read ({exc})")
            continue
        text = text.strip()
        if not text:
            notes.append(f"{name}: empty; skipped")
            continue
        if total + len(text) > MAX_DOC_CHARS:
            text = text[: max(0, MAX_DOC_CHARS - total)]
            notes.append(f"{name}: truncated (documents are limited to {MAX_DOC_CHARS:,} characters in total)")
        total += len(text)
        docs.append({"id": _doc_id(name, len(docs)), "source": name, "text": text})
        if total >= MAX_DOC_CHARS:
            break
    return docs, notes


def _doc_id(name: str, i: int) -> str:
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", Path(name).stem).strip("-") or f"doc{i + 1}"
    return stem[:60]


def _pdf_text(path: Path) -> Optional[str]:
    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError:
        return None
    reader = PdfReader(str(path))
    return "\n\n".join((page.extract_text() or "") for page in reader.pages)


# --------------------------------------------------------------------------- deterministic checks
def check_answer(task: str, answer_text: str, files: Sequence[str] = ()) -> str:
    """Run the deterministic engineering gate on a worked answer (no model call, no sign-in needed)."""
    from engineering_solver.gate import run_gate

    if not (answer_text or "").strip():
        return "Paste a worked answer to check."
    docs, notes = read_documents(files)
    rep = run_gate(answer_text, task=task or "", evidence=[{"id": d["id"], "content": d["text"]} for d in docs])
    checked = ", ".join(f"{k}={v}" for k, v in rep.engineering.checked.items() if v) or "none applicable"
    head = "No hard problems found" if rep.passed else f"{rep.hard_issues} hard problem(s) found"
    lines = [f"**{head}** · {rep.soft_issues} warning(s) · checks run: {checked}", ""]
    if rep.hard_issues or rep.soft_issues:
        lines.append(rep.feedback())
    else:
        lines.append("The deterministic checks found nothing. That is necessary, not sufficient: a wrong method with consistent arithmetic still passes.")
    lines += [f"- note: {n}" for n in rep.notes] + [f"- {n}" for n in notes]
    return "\n".join(lines)


# --------------------------------------------------------------------------- projects
def _safe_project_dir(folder: str) -> Path:
    name = (folder or "").strip().strip("/\\") or "my-project"
    if not re.fullmatch(r"[A-Za-z0-9._ -]+(?:/[A-Za-z0-9._ -]+)*", name) or ".." in name.split("/") or name.startswith("."):
        raise ValueError("use a simple folder name under /workspace, such as my-project or apps/beam-calc")
    path = (WORKSPACE / name).resolve()
    if WORKSPACE.resolve() not in path.parents:
        raise ValueError("the project folder must be inside /workspace")
    return path


def projects() -> list[dict[str, Any]]:
    out = []
    if WORKSPACE.is_dir():
        for p in sorted(WORKSPACE.iterdir()):
            if p.is_dir() and not p.name.startswith("."):
                out.append({"name": p.name, "provenance": (p / "AI_PROVENANCE.md").exists(), "mtime": p.stat().st_mtime})
    return out


# --------------------------------------------------------------------------- local language model
def local_generate(prompt: str, max_new_tokens: int, temperature: float, top_k: int, top_p: float, seed: int) -> str:
    """Sample from the repository's small numpy transformer (offline; illustrates the 20 concepts)."""
    from local_lm import generate, load_default, perplexity

    model, tok = load_default()
    out = generate(
        model, tok, prompt or "The pump", max_new_tokens=int(max_new_tokens), temperature=float(temperature),
        top_k=int(top_k) or None, top_p=float(top_p) if top_p < 1.0 else None, seed=int(seed),
    )
    text = getattr(out, "text", str(out))
    ppl = perplexity(prompt) if (prompt or "").strip() else float("nan")
    return (
        f"**{prompt}**{text}\n\n"
        f"*Perplexity of your prompt under the local model: {ppl:.1f} · temperature {temperature}, top-k {int(top_k) or 'off'}, "
        f"top-p {top_p if top_p < 1.0 else 'off'}, seed {int(seed)}, KV cache on. This tiny model (0.65M parameters) shows the "
        "mechanics; its text is not meant to be useful.*"
    )


def environment_report() -> dict[str, Any]:
    """Versions, for the settings page."""
    import pipeline_core

    out: dict[str, Any] = {"models_package": pipeline_core.__version__, "models_home": str(MODELS_HOME), "workspace": str(WORKSPACE)}
    exe = find_claude()
    if exe:
        try:
            out["claude_code"] = subprocess.run([exe, "--version"], capture_output=True, text=True, timeout=30, env=plan_env()).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            out["claude_code"] = "unknown"
    if WORKSPACE.exists():
        out["workspace_free_gb"] = shutil.disk_usage(WORKSPACE).free // 2**30
    return out
