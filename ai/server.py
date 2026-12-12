"""The AI models page: http://localhost:7860 (started by `mpd-ai`, opened by the start button).

A small FastAPI server with a single-page front end (ai/web). Every prompt is a job that runs on the server:
jobs keep running when the browser disconnects, several run at once (``max_jobs``), their live steps stream to
the page over Server-Sent Events and are stored, so a reconnecting page replays them. Conversations, jobs, steps
and settings live in SQLite on the container's home volume; the prompt tracker is also exported to
``workspace/.ai/``.

Only for this computer: the port is published on 127.0.0.1, and requests that come from another web site
(another Origin or Host) are refused, because the server can run builds.
"""
from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Optional

import psutil
from fastapi import FastAPI, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from markdown_it import MarkdownIt
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import TextLexer, get_lexer_by_name

import backend as B
import engine as E
from store import DATA_DIR, Store

HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
UPLOADS = DATA_DIR / "uploads"
FINISHED = {"done", "failed", "cancelled", "interrupted"}

store = Store()
app = FastAPI(title="Advanced AI Technique Models", docs_url=None, redoc_url=None, openapi_url=None)


# --------------------------------------------------------------------------- markdown
def _hl(code: str, lang: str, _attrs: Any) -> str:
    try:
        lexer = get_lexer_by_name(lang) if lang else TextLexer()
    except Exception:  # noqa: BLE001 - unknown language: plain text
        lexer = TextLexer()
    return f'<pre class="code"><code>{highlight(code, lexer, HtmlFormatter(nowrap=True))}</code></pre>'


MD = MarkdownIt("commonmark", {"html": False, "highlight": _hl}).enable(["table", "strikethrough"])


def render(text: str) -> str:
    return MD.render(text or "")


# --------------------------------------------------------------------------- live events
class Hub:
    """Fan-out of job events to connected pages (one asyncio queue per open stream)."""

    def __init__(self) -> None:
        self._subs: dict[str, set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = {}
        self._lock = threading.Lock()

    def subscribe(self, job_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue()
        with self._lock:
            self._subs.setdefault(job_id, set()).add((asyncio.get_running_loop(), q))
        return q

    def unsubscribe(self, job_id: str, q: asyncio.Queue) -> None:
        with self._lock:
            subs = self._subs.get(job_id, set())
            for item in list(subs):
                if item[1] is q:
                    subs.discard(item)

    def publish(self, event: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._subs.get(event["job_id"], set()))
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(q.put_nowait, event)
            except RuntimeError:
                pass


hub = Hub()


def emitter(job_id: str):
    def emit(type_: str, data: dict[str, Any]) -> None:
        hub.publish(store.add_event(job_id, type_, data))
    return emit


# --------------------------------------------------------------------------- job manager
class Jobs:
    """Runs queued jobs on worker threads, at most ``max_jobs`` at once and one build per project folder."""

    def __init__(self) -> None:
        self.cond = threading.Condition()
        self.queue: list[str] = []
        self.running: dict[str, E.JobContext] = {}
        threading.Thread(target=self._dispatch, name="job-dispatcher", daemon=True).start()

    def submit(self, job_id: str) -> None:
        with self.cond:
            self.queue.append(job_id)
            self.cond.notify_all()

    def _busy_projects(self) -> set[str]:
        return {c.job.get("project") for c in self.running.values() if c.job["kind"] == "build" and c.job.get("project")}

    def _dispatch(self) -> None:
        while True:
            with self.cond:
                started = False
                limit = max(1, int(store.settings().get("max_jobs", 3)))
                if len(self.running) < limit:
                    busy = self._busy_projects()
                    for jid in list(self.queue):
                        job = store.job(jid)
                        if job is None or job["status"] != "queued":
                            self.queue.remove(jid)
                            continue
                        if job["kind"] == "build" and job.get("project") in busy:
                            continue  # same folder: wait for the running build
                        self.queue.remove(jid)
                        ctx = E.JobContext(job=job, emit=emitter(jid), settings=store.settings())
                        self.running[jid] = ctx
                        threading.Thread(target=self._work, args=(ctx,), name=f"job-{jid}", daemon=True).start()
                        started = True
                        break
                if not started:
                    self.cond.wait(timeout=2.0)

    def _work(self, ctx: E.JobContext) -> None:
        job = ctx.job
        jid = job["id"]
        store.update_job(jid, status="running", started=time.time())
        ctx.job = store.job(jid) or job
        ctx.emit("status", {"status": "running"})
        history = [m for m in store.messages(job["thread_id"]) if m.get("job_id") != jid] if job.get("thread_id") else []
        try:
            outcome = E.run_job(ctx, history)
        except Exception as exc:  # noqa: BLE001 - a crash is a result too
            outcome = E.JobOutcome(f"**Something went wrong:** {type(exc).__name__}: {exc}", "failed")
        if ctx.cancelled.is_set() and outcome.status != "cancelled":
            outcome.status = "cancelled"
        usage = ctx.meter.totals()
        finished = time.time()
        store.update_job(jid, status=outcome.status, finished=finished, usage=usage, models_reported=sorted(usage["by_model"]),
                         result=outcome.text, session_id=ctx.session_id, error=None if outcome.status == "done" else outcome.text[:500])
        final = store.job(jid) or job
        transcript = E.save_transcript(jid, ctx.session_id) if job["kind"] == "build" else None
        if job.get("thread_id"):
            meta = outcome.meta | {"status": outcome.status, "usage": usage, "seconds": round(finished - (final.get("started") or finished), 1),
                                   "model": job.get("model"), "effort": job.get("effort"), "preset": job.get("preset"), "mode": job.get("mode") or job["kind"]}
            store.add_message(job["thread_id"], "assistant", outcome.text, job_id=jid, meta=meta)
            if job["kind"] == "build" and ctx.session_id:
                store.update_thread(job["thread_id"], session_id=ctx.session_id)
        try:
            E.record(final, outcome, usage, transcript)
        except OSError as exc:
            ctx.emit("note", {"text": f"Could not write the prompt log: {exc}"})
        ctx.emit("status", {"status": outcome.status, "usage": usage})
        ctx.emit("end", {})
        with self.cond:
            self.running.pop(jid, None)
            self.cond.notify_all()

    def cancel(self, job_id: str) -> bool:
        with self.cond:
            if job_id in self.queue:
                self.queue.remove(job_id)
                store.update_job(job_id, status="cancelled", finished=time.time())
                ev = store.add_event(job_id, "status", {"status": "cancelled"})
                hub.publish(ev)
                hub.publish(store.add_event(job_id, "end", {}))
                return True
            ctx = self.running.get(job_id)
        if ctx is None:
            return False
        E.cancel(ctx)
        return True


interrupted_at_start = store.interrupt_unfinished()
jobs = Jobs()


# --------------------------------------------------------------------------- security: this computer only
LOCAL_HOSTS = {"localhost", "127.0.0.1", "[::1]", "testserver"}


@app.middleware("http")
async def local_only(request: Request, call_next):
    host = (request.headers.get("host") or "").rsplit(":", 1)[0].lower()
    if host and host not in LOCAL_HOSTS:
        return PlainTextResponse("This page only answers on localhost.", status_code=403)
    origin = request.headers.get("origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin:
        o = origin.split("//", 1)[-1].rsplit(":", 1)[0].lower()
        if o not in LOCAL_HOSTS:
            return PlainTextResponse("Cross-site request refused.", status_code=403)
    return await call_next(request)


# --------------------------------------------------------------------------- pages and static files
@app.get("/", response_class=HTMLResponse)
def index() -> HTMLResponse:
    return HTMLResponse((WEB / "index.html").read_text(encoding="utf-8"), headers={"Cache-Control": "no-store"})


app.mount("/web", StaticFiles(directory=str(WEB)), name="web")


@app.get("/favicon.svg")
def favicon() -> FileResponse:
    return FileResponse(HERE / "assets" / "logo.svg", media_type="image/svg+xml")


# --------------------------------------------------------------------------- status
_plan_cache: dict[str, Any] = {"at": 0.0, "value": None}


def plan(refresh: bool = False) -> dict[str, Any]:
    if refresh or time.time() - _plan_cache["at"] > 20 or _plan_cache["value"] is None:
        info = B.plan_status(refresh=refresh)
        _plan_cache.update(at=time.time(), value={"ok": info.ok, "message": info.message, "plan": info.plan})
    return _plan_cache["value"]


def _cpu_model() -> str:
    try:
        for line in Path("/proc/cpuinfo").read_text(encoding="utf-8", errors="replace").splitlines():
            if line.lower().startswith("model name"):
                return " ".join(line.split(":", 1)[1].split())
    except OSError:
        pass
    return ""


_cpu = {"percent": 0.0}
_procs: dict[str, Any] = {"list": [], "at": 0.0}
_pcache: dict[int, psutil.Process] = {}


def _sample_procs() -> None:
    """Snapshot every process with its CPU use since the last snapshot (psutil needs the same Process object twice)."""
    alive: dict[int, psutil.Process] = {}
    rows = []
    me = os.getpid()
    for pid in psutil.pids():
        if pid == me:
            continue
        proc = _pcache.get(pid)
        try:
            if proc is None:
                proc = psutil.Process(pid)
                proc.cpu_percent(None)  # primes the counter; the next snapshot has a real value
            cpu = proc.cpu_percent(None)
            with proc.oneshot():
                rows.append({"pid": pid, "ppid": proc.ppid(), "cpu": round(cpu, 1), "created": proc.create_time(),
                             "rss": proc.memory_info().rss, "cmd": proc.cmdline()})
            try:
                rows[-1]["sid"] = os.getsid(pid)
            except OSError:
                rows[-1]["sid"] = None
            alive[pid] = proc
        except (psutil.NoSuchProcess, psutil.AccessDenied, psutil.ZombieProcess):
            continue
    _pcache.clear()
    _pcache.update(alive)
    _procs.update(list=rows, at=time.time())


def _sample_cpu() -> None:
    """One sampler for everyone: psutil measures "since the last call", so callers asking at different times would
    otherwise reset each other's interval and read 0 % or 100 %. It also snapshots the processes for job_activity."""
    while True:
        try:
            _cpu["percent"] = psutil.cpu_percent(interval=2.0)
            _sample_procs()
        except Exception:  # noqa: BLE001 - keep sampling
            time.sleep(2.0)


def _label(cmd: list[str]) -> str:
    """A short name for a command line: the program and its first few arguments, paths cut to their last two parts."""
    if not cmd:
        return "?"
    short = lambda a: "/".join(a.split("/")[-2:]) if "/" in a else a  # noqa: E731
    return " ".join([os.path.basename(cmd[0])] + [short(c) for c in cmd[1:] if not c.startswith("-")][:3])[:110]


def job_activity(jid: str) -> Optional[dict[str, Any]]:
    """What a running build is doing on the machine: the processes below its claude process (Claude Code gives each
    command its own session, so they are found through their parents), which of them are busy, and whether Claude
    itself is idle, that is, waiting for them or for the model."""
    ctx = jobs.running.get(jid)
    proc = getattr(ctx, "proc", None) if ctx else None
    if proc is None or proc.poll() is not None or not _procs["at"]:
        return None
    rows = _procs["list"]
    kids: dict[int, list[dict[str, Any]]] = {}
    for r in rows:
        kids.setdefault(r["ppid"], []).append(r)
    root, tree, seen, stack = proc.pid, [], set(), [proc.pid]
    while stack:
        for r in kids.get(stack.pop(), []):
            if r["pid"] not in seen:
                seen.add(r["pid"])
                tree.append(r)
                stack.append(r["pid"])
    tree += [r for r in rows if r.get("sid") == root and r["pid"] not in seen and r["pid"] != root]
    me = next((r for r in rows if r["pid"] == root), None)
    busy = sorted((r for r in tree if r["cpu"] >= 5), key=lambda r: -r["cpu"])
    now = time.time()
    return {
        "claude_cpu": me["cpu"] if me else None,
        "processes": len(tree),
        "cores": round(sum(r["cpu"] for r in tree) / 100, 1),
        "rss": sum(r["rss"] for r in tree),
        "busy_count": len(busy),
        "busy": [{"pid": r["pid"], "cpu": r["cpu"], "secs": round(now - r["created"]), "rss": r["rss"], "label": _label(r["cmd"])}
                 for r in busy[:5]],
        "at": _procs["at"],
    }


threading.Thread(target=_sample_cpu, name="cpu-sampler", daemon=True).start()


def resources() -> dict[str, Any]:
    vm = psutil.virtual_memory()
    claude_rss, claude_n = 0, 0
    for p in psutil.process_iter(["name", "cmdline", "memory_info"]):
        cmd = " ".join(p.info.get("cmdline") or [])
        if "claude" in (p.info.get("name") or "") or "/claude " in cmd or cmd.endswith("/claude"):
            claude_n += 1
            claude_rss += getattr(p.info.get("memory_info"), "rss", 0) or 0
    cpu_limit = None
    try:
        quota, period = Path("/sys/fs/cgroup/cpu.max").read_text().split()
        cpu_limit = None if quota == "max" else round(int(quota) / int(period), 2)
    except (OSError, ValueError):
        pass
    mem_limit = None
    try:
        raw = Path("/sys/fs/cgroup/memory.max").read_text().strip()
        mem_limit = None if raw == "max" else int(raw)
    except (OSError, ValueError):
        pass
    disk = psutil.disk_usage(str(B.WORKSPACE)) if B.WORKSPACE.exists() else None
    return {
        "cpu_model": _cpu_model(),
        "cpu_percent": _cpu["percent"],
        "cpus": os.cpu_count(),
        "cpu_limit": cpu_limit,
        "load": [round(x, 2) for x in os.getloadavg()] if hasattr(os, "getloadavg") else None,
        "mem_total": vm.total, "mem_used": vm.total - vm.available, "mem_percent": vm.percent, "mem_limit": mem_limit,
        "claude_processes": claude_n, "claude_rss": claude_rss,
        "disk_free": disk.free if disk else None,
    }


def job_view(j: dict[str, Any], *, events: bool = False) -> dict[str, Any]:
    out = dict(j)
    out["result_html"] = render(j.get("result") or "") if j.get("result") else ""
    if events:
        out["events"] = store.events(j["id"])
    return out


@app.get("/api/state")
def state() -> dict[str, Any]:
    active = store.jobs(status=["queued", "running"], limit=100)
    today = time.strftime("%Y-%m-%d")
    usage_today = store.usage_summary()["by_day"].get(today, {})
    return {
        "plan": plan(),
        "threads": store.threads(),
        "active": [{k: j[k] for k in ("id", "thread_id", "kind", "mode", "status", "model", "project", "created", "started")}
                   | {"title": E.slug(j["prompt"], 60), "activity": job_activity(j["id"]) if j["kind"] == "build" else None}
                   for j in active],
        "settings": store.settings(),
        "resources": resources(),
        "usage_today": usage_today,
        "interrupted_at_start": interrupted_at_start,
    }


@app.get("/api/meta")
def meta() -> dict[str, Any]:
    return {
        "modes": E.MODES,
        "models": [B.model_info(m) for m in B.MODEL_CHOICES[:5]] + [B.model_info(m) for m in B.MODEL_CHOICES[5:]],
        "efforts": B.EFFORTS,
        "presets": {"economy": "Every stage on the light model at low effort. Cheapest.",
                    "balanced": "Quick stages (routing, grading, reranking, judging) on the light model; drafting, planning and synthesis on your model.",
                    "thorough": "Every stage on your model. Most tokens."},
        "environment": B.environment_report(),
    }


@app.post("/api/plan/refresh")
def plan_refresh() -> dict[str, Any]:
    return plan(refresh=True)


# --------------------------------------------------------------------------- threads
@app.post("/api/threads")
async def create_thread(request: Request) -> dict[str, Any]:
    body = await request.json()
    kind = body.get("kind", "chat")
    project = None
    if kind == "project":
        try:
            project = E.safe_project_name(body.get("project") or "")
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        existing = store.project_thread(project)
        if existing:
            return existing
    return store.create_thread(kind, body.get("title") or (project or "New conversation"), project)


@app.get("/api/threads/{tid}")
def get_thread(tid: str) -> dict[str, Any]:
    t = store.thread(tid)
    if not t:
        raise HTTPException(404, "no such thread")
    msgs = store.messages(tid)
    for m in msgs:
        m["html"] = render(m["content"]) if m["role"] == "assistant" else ""
    js = store.jobs(thread_id=tid, limit=200)
    return {"thread": t, "messages": msgs, "jobs": [{k: j.get(k) for k in ("id", "status", "kind", "mode", "model", "effort", "created", "started", "finished",
                                                                     "session_id", "models_reported", "usage")} for j in js]}


@app.patch("/api/threads/{tid}")
async def patch_thread(tid: str, request: Request) -> dict[str, Any]:
    body = await request.json()
    store.update_thread(tid, **{k: v for k, v in body.items() if k in ("title", "pinned")})
    return store.thread(tid) or {}


@app.delete("/api/threads/{tid}")
def delete_thread(tid: str) -> dict[str, Any]:
    if any(j.get("thread_id") == tid for j in store.jobs(status=["queued", "running"], limit=100)):
        raise HTTPException(409, "This conversation has a prompt running. Stop it first.")
    store.delete_thread(tid)
    return {"ok": True}


# --------------------------------------------------------------------------- jobs
@app.post("/api/jobs")
async def create_job(request: Request) -> dict[str, Any]:
    b = await request.json()
    kind = b.get("kind") or ("build" if b.get("mode") == "build" else "model")
    mode = b.get("mode") or "chat"
    if mode in ("build", "check", "local"):
        kind = mode
    prompt = (b.get("prompt") or "").strip()
    if not prompt:
        raise HTTPException(400, "empty prompt")
    s = store.settings()
    options = dict(b.get("options") or {})
    options["files"] = [f for f in (b.get("files") or []) if str(f).startswith(str(UPLOADS))]
    project = None
    tid = b.get("thread_id")
    if kind == "build":
        try:
            project = E.safe_project_name(b.get("project") or "my-project")
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        thread = store.project_thread(project) or store.create_thread("project", project, project)
        tid = thread["id"]
        if not options.get("fresh") and thread.get("session_id") and not options.get("resume_session"):
            options["resume_session"] = thread["session_id"]  # keep the project's memory: continue its session
    elif not tid or not store.thread(tid):
        tid = store.create_thread("chat", E.slug(prompt, 60))["id"]
    job = store.create_job(thread_id=tid, kind=kind, mode=mode, prompt=prompt, model=b.get("model") or s["default_model"],
                           effort=b.get("effort") or s["default_effort"], preset=b.get("preset") or s["default_preset"],
                           project=project, options=options)
    meta = {"mode": mode, "model": job["model"], "effort": job["effort"], "preset": job["preset"], "files": [Path(f).name for f in options["files"]]}
    if options.get("resume_session"):
        meta["resume"] = options["resume_session"]
    store.add_message(tid, "user", prompt, job_id=job["id"], meta=meta)
    store.add_event(job["id"], "status", {"status": "queued"})
    jobs.submit(job["id"])
    return job_view(job)


@app.get("/api/jobs")
def list_jobs(limit: int = 300) -> list[dict[str, Any]]:
    return [{k: v for k, v in j.items() if k != "result"} for j in store.jobs(limit=limit)]


@app.get("/api/jobs/{jid}")
def get_job(jid: str) -> dict[str, Any]:
    j = store.job(jid)
    if not j:
        raise HTTPException(404, "no such job")
    return job_view(j, events=True)


@app.post("/api/jobs/{jid}/cancel")
def cancel_job(jid: str) -> dict[str, Any]:
    return {"ok": jobs.cancel(jid)}


@app.post("/api/jobs/{jid}/resume")
async def resume_job(jid: str, request: Request) -> dict[str, Any]:
    j = store.job(jid)
    if not j or j["kind"] != "build":
        raise HTTPException(400, "only builds can be resumed")
    thread = store.thread(j["thread_id"]) if j.get("thread_id") else None
    session = j.get("session_id") or (thread or {}).get("session_id")
    if not session:
        raise HTTPException(400, "this build has no saved Claude session to resume")
    try:
        body = await request.json()
    except ValueError:
        body = {}
    prompt = (body.get("prompt") or "").strip() or "Continue where you left off. Check what is already done before doing more."
    job = store.create_job(thread_id=j["thread_id"], kind="build", mode="build", prompt=prompt, model=j.get("model"), effort=j.get("effort"),
                           preset=j.get("preset"), project=j.get("project"), options={"resume_session": session, "files": []})
    store.add_message(j["thread_id"], "user", prompt, job_id=job["id"], meta={"mode": "build", "model": j.get("model"), "effort": j.get("effort"), "resume": session})
    store.add_event(job["id"], "status", {"status": "queued"})
    jobs.submit(job["id"])
    return job_view(job)


@app.get("/api/jobs/{jid}/stream")
async def stream(jid: str, request: Request, after: int = 0) -> StreamingResponse:
    if not store.job(jid):
        raise HTTPException(404, "no such job")
    last = request.headers.get("last-event-id")
    if last and last.isdigit():
        after = max(after, int(last))

    async def gen():
        q = hub.subscribe(jid)
        try:
            sent = after
            for ev in store.events(jid, after):  # replay what happened while disconnected
                sent = ev["seq"]
                yield f"id: {ev['seq']}\nevent: step\ndata: {json.dumps(ev)}\n\n"
                if ev["type"] == "end":
                    return
            while True:
                if await request.is_disconnected():
                    return
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    j = store.job(jid)
                    if j and j["status"] in FINISHED and not jobs.running.get(jid):
                        for ev2 in store.events(jid, sent):
                            sent = ev2["seq"]
                            yield f"id: {ev2['seq']}\nevent: step\ndata: {json.dumps(ev2)}\n\n"
                        return
                    continue
                if ev["seq"] <= sent:
                    continue
                sent = ev["seq"]
                yield f"id: {ev['seq']}\nevent: step\ndata: {json.dumps(ev)}\n\n"
                if ev["type"] == "end":
                    return
        finally:
            hub.unsubscribe(jid, q)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


# --------------------------------------------------------------------------- uploads
@app.post("/api/upload")
async def upload(files: list[UploadFile] = File(...)) -> list[dict[str, Any]]:
    out = []
    for f in files:
        d = UPLOADS / uuid.uuid4().hex[:12]
        d.mkdir(parents=True, exist_ok=True)
        name = Path(f.filename or "file").name
        dest = d / name
        dest.write_bytes(await f.read())
        out.append({"name": name, "path": str(dest), "size": dest.stat().st_size})
    return out


# --------------------------------------------------------------------------- tracker, usage, projects
@app.get("/api/log/export")
def export_log(format: str = "md") -> Response:
    rows = list(reversed(store.jobs(limit=100000)))
    stamp = time.strftime("%Y%m%d-%H%M")
    if format == "jsonl":
        body = "\n".join(json.dumps({k: v for k, v in j.items()}, ensure_ascii=False, default=str) for j in rows) + "\n"
        return Response(body, media_type="application/x-ndjson", headers={"Content-Disposition": f'attachment; filename="ai-prompt-log-{stamp}.jsonl"'})
    if format == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(["job", "started", "seconds", "kind", "mode", "status", "model_requested", "models_reported", "effort", "preset", "project",
                    "input", "cache_read", "cache_write", "output", "session_id", "prompt"])
        for j in rows:
            u = j.get("usage") or {}
            st = j.get("started") or j["created"]
            w.writerow([j["id"], time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st)), round((j.get("finished") or st) - st, 1), j["kind"], j.get("mode"),
                        j["status"], j.get("model"), " ".join(j.get("models_reported") or []), j.get("effort"), j.get("preset"), j.get("project"),
                        u.get("input", 0), u.get("cache_read", 0), u.get("cache_write", 0), u.get("output", 0), j.get("session_id"), j["prompt"]])
        return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="ai-prompt-log-{stamp}.csv"'})
    lines = ["# AI prompt log", "", f"Exported {time.strftime('%Y-%m-%d %H:%M')}. Every prompt sent from the Advanced AI Technique Models page, "
             "with the model requested and the models the API reported, tokens and outcome.", ""]
    for j in rows:
        u = j.get("usage") or {}
        st = j.get("started") or j["created"]
        lines += [
            f"## {time.strftime('%Y-%m-%d %H:%M:%S %Z', time.localtime(st))} · {E.MODES.get(j.get('mode') or j['kind'], j['kind'])} · {j['status']}",
            "",
            f"- **Prompt:** {j['prompt']}",
            f"- **Requested:** {j.get('model')} · effort {j.get('effort')} · preset {j.get('preset')}",
            f"- **Models reported by the API:** {', '.join(j.get('models_reported') or []) or 'none (no model call)'}",
            f"- **Tokens:** {u.get('input', 0):,} fresh input, {u.get('cache_read', 0):,} cache read, {u.get('cache_write', 0):,} cache write, {u.get('output', 0):,} output",
        ]
        if j.get("project"):
            lines.append(f"- **Project:** workspace/{j['project']} · Claude session {j.get('session_id') or 'n/a'}")
        lines.append("")
    return Response("\n".join(lines), media_type="text/markdown", headers={"Content-Disposition": f'attachment; filename="ai-prompt-log-{stamp}.md"'})


@app.get("/api/usage")
def usage() -> dict[str, Any]:
    summary = store.usage_summary()
    pairs: dict[str, dict[str, int]] = {}
    for j in store.jobs(limit=100000):
        req = j.get("model") or "default"
        for rep in j.get("models_reported") or []:
            pairs.setdefault(req, {})
            pairs[req][rep] = pairs[req].get(rep, 0) + 1
    summary["requested_vs_reported"] = pairs
    return summary


@app.get("/api/projects")
def list_projects() -> list[dict[str, Any]]:
    out = []
    for p in B.projects():
        t = store.project_thread(p["name"])
        p["thread_id"] = t["id"] if t else None
        p["session_id"] = t.get("session_id") if t else None
        out.append(p)
    return out


@app.get("/api/projects/{name}/provenance")
def provenance(name: str) -> dict[str, Any]:
    try:
        path = B._safe_project_dir(name) / "AI_PROVENANCE.md"
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    text = path.read_text(encoding="utf-8") if path.exists() else "_No AI builds recorded for this project yet._"
    return {"markdown": text, "html": render(text)}


# --------------------------------------------------------------------------- settings and resources
@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    return store.settings()


@app.post("/api/settings")
async def set_settings(request: Request) -> dict[str, Any]:
    body = await request.json()
    clean: dict[str, Any] = {}
    for k, v in body.items():
        if k in ("max_jobs", "call_concurrency", "chat_history_turns"):
            clean[k] = max(1, min(int(v), 16 if k != "chat_history_turns" else 40))
        elif k == "build_cpus":
            clean[k] = max(0, min(int(v), os.cpu_count() or 1))
        elif k in ("default_model", "light_model") and isinstance(v, str) and v:
            clean[k] = v.strip()
        elif k == "default_effort" and v in B.EFFORTS:
            clean[k] = v
        elif k == "default_preset" and v in E.PRESETS:
            clean[k] = v
        elif k == "build_autocompact" and isinstance(v, str):
            clean[k] = v.strip().lower() or "auto"
        elif k == "theme" and v in ("dark", "light"):
            clean[k] = v
    with jobs.cond:
        jobs.cond.notify_all()
    return store.set_settings(clean)


@app.get("/api/resources")
def get_resources() -> dict[str, Any]:
    return resources()
