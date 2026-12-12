"""Import builds that ran before the prompt tracker existed, from their Claude Code transcripts.

    docker compose --profile ai exec ai python /opt/mpd/ai/import_legacy.py my-project

For each top-level transcript of ``/workspace/<project>`` in ``~/.claude/projects`` (and its subagent transcripts) this
records a finished build job in the tracker: prompt, start and end time, the models the API reported, turns and
tokens. It copies the transcript to ``workspace/.ai/runs/legacy-<session>``, appends the build to the project's
``AI_PROVENANCE.md`` and the prompt log, and makes the most recent session the project's session, so the next
prompt for the project continues it. Sessions already imported are skipped. Files changed are not known for
these runs and are not listed.
"""
from __future__ import annotations

import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

import engine as E
from store import Store


def parse_ts(ts: str) -> float:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()


def summarize(path: Path) -> dict[str, Any]:
    meter = E.UsageMeter()
    seen: set[str] = set()
    first_prompt, last_text, turns = "", "", 0
    t0 = t1 = None
    files = [path, *sorted(path.with_suffix("").glob("subagents/*.jsonl"))]
    for i, f in enumerate(files):
        for line in f.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                ev = json.loads(line)
            except ValueError:
                continue
            ts = ev.get("timestamp")
            if ts and i == 0:
                t = parse_ts(ts)
                t0 = t if t0 is None else min(t0, t)
                t1 = t if t1 is None else max(t1, t)
            msg = ev.get("message") or {}
            if i == 0 and ev.get("type") == "user" and not first_prompt:
                c = msg.get("content")
                if isinstance(c, str):
                    first_prompt = c
                elif isinstance(c, list):
                    first_prompt = " ".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
            if ev.get("type") == "assistant" and isinstance(msg, dict) and msg.get("id") not in seen:
                seen.add(msg.get("id"))
                model = msg.get("model") or "unknown"
                if model == "<synthetic>":
                    continue
                u = msg.get("usage") or {}
                meter.add(model, input=int(u.get("input_tokens") or 0), output=int(u.get("output_tokens") or 0),
                          cache_read=int(u.get("cache_read_input_tokens") or 0), cache_write=int(u.get("cache_creation_input_tokens") or 0))
                if i == 0:
                    turns += 1
            if i == 0 and ev.get("type") == "assistant":
                for b in msg.get("content") or []:
                    if isinstance(b, dict) and b.get("type") == "text" and b.get("text", "").strip():
                        last_text = b["text"].strip()
    prompt = first_prompt.strip()
    m = re.search(r"<command-args>(.*?)</command-args>", prompt, re.S)  # a slash command: keep only its arguments
    if m:
        prompt = m.group(1).strip()
    elif prompt.startswith("/ai-technique-models:build-project "):
        prompt = prompt[len("/ai-technique-models:build-project "):]
    return {"session": path.stem, "prompt": prompt or "(prompt not found in the transcript)", "start": t0, "end": t1,
            "turns": turns, "usage": meter.totals(), "final": last_text}


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print(__doc__)
        return 2
    project = E.safe_project_name(argv[0])
    store = Store()
    thread = store.project_thread(project) or store.create_thread("project", project, project)
    known = {j.get("session_id") for j in store.jobs(thread_id=thread["id"], limit=100000)}
    key = "-workspace-" + project.replace("/", "-")
    tdir = Path.home() / ".claude" / "projects" / key
    sessions = sorted((summarize(p) for p in tdir.glob("*.jsonl")), key=lambda s: s["start"] or 0)
    latest = None
    for s in sessions:
        latest = s
        if s["session"] in known or s["start"] is None:
            continue
        models = sorted(s["usage"]["by_model"], key=lambda m: -s["usage"]["by_model"][m]["output"])
        main_model = models[0] if models else None
        job = store.create_job(thread_id=thread["id"], kind="build", mode="build", prompt=s["prompt"], model=main_model,
                               effort="unknown", preset="n/a", project=project, options={"imported": True})
        store.update_job(job["id"], status="done", created=s["start"], started=s["start"], finished=s["end"], usage=s["usage"],
                         models_reported=models, session_id=s["session"], result=s["final"])
        store.add_message(thread["id"], "user", s["prompt"], job_id=job["id"], meta={"mode": "build", "model": main_model, "imported": True})
        store.add_message(thread["id"], "assistant", s["final"] or "(no final message)", job_id=job["id"],
                          meta={"status": "done", "usage": s["usage"], "seconds": round((s["end"] or 0) - (s["start"] or 0), 1),
                                "session_id": s["session"], "turns": s["turns"], "imported": True})
        dest = E.AI_DIR / "runs" / f"legacy-{s['session'][:8]}"
        dest.mkdir(parents=True, exist_ok=True)
        src = tdir / f"{s['session']}.jsonl"
        (dest / "transcript.jsonl").write_bytes(src.read_bytes())
        sub = src.with_suffix("")
        if sub.is_dir():
            for f in sub.glob("subagents/*.jsonl"):
                (dest / "subagents").mkdir(exist_ok=True)
                (dest / "subagents" / f.name).write_bytes(f.read_bytes())
        transcript = (dest / "transcript.jsonl").relative_to(E.WORKSPACE).as_posix()
        final_job = store.job(job["id"])
        E.record(final_job, E.JobOutcome(s["final"], "done", {"session_id": s["session"], "turns": s["turns"],
                                                               "changes": {}}), s["usage"], transcript)
        print(f"imported {s['session'][:8]}: {s['turns']} turns, models {', '.join(models)}, "
              f"{s['usage']['context_total']:,} input tokens, {s['usage']['output']:,} output")
    if latest:
        store.update_thread(thread["id"], session_id=latest["session"])
        print(f"project {project}: the next prompt continues session {latest['session']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
