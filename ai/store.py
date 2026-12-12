"""Persistent state for the AI models page: conversations, jobs, live steps, settings and the prompt tracker.

The database lives on the container's home volume (``AI_DATA_DIR``, default ``~/.mpd-ai``), so it survives browser
disconnects, container restarts and image rebuilds. SQLite on the Linux volume (not on the Windows bind mount, where
file locking is unreliable). The human-readable prompt log is also exported to ``/workspace/.ai`` for documentation.
"""
from __future__ import annotations

import json
import os
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any, Iterable, Optional

DATA_DIR = Path(os.environ.get("AI_DATA_DIR") or Path.home() / ".mpd-ai")
DB_PATH = DATA_DIR / "ai.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, project TEXT,
  created REAL NOT NULL, updated REAL NOT NULL, session_id TEXT, pinned INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL,
  job_id TEXT, meta TEXT, created REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id, created);
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, thread_id TEXT, kind TEXT NOT NULL, mode TEXT, prompt TEXT NOT NULL,
  model TEXT, effort TEXT, preset TEXT, project TEXT, status TEXT NOT NULL,
  created REAL NOT NULL, started REAL, finished REAL, session_id TEXT,
  models_reported TEXT, usage TEXT, result TEXT, error TEXT, options TEXT
);
CREATE INDEX IF NOT EXISTS jobs_created ON jobs(created);
CREATE TABLE IF NOT EXISTS events (
  job_id TEXT NOT NULL, seq INTEGER NOT NULL, ts REAL NOT NULL, type TEXT NOT NULL, data TEXT NOT NULL,
  PRIMARY KEY (job_id, seq)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

DEFAULT_SETTINGS: dict[str, Any] = {
    "max_jobs": 3,                 # jobs that run at the same time
    "call_concurrency": 4,         # parallel model calls inside one job
    "build_cpus": 0,               # CPU cores builds are told to use for tests, evaluations and compiles (0 = all)
    "default_model": os.environ.get("PIPELINE_MODEL", "sonnet"),
    "default_effort": os.environ.get("PIPELINE_EFFORT", "medium"),
    "default_preset": "balanced",  # economy | balanced | thorough
    "light_model": "haiku",        # quick stages in the balanced preset
    "build_autocompact": "160k",   # builds compact their context past this size
    "chat_history_turns": 10,      # earlier messages sent with a chat prompt
    "theme": "dark",
}


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


class Store:
    def __init__(self, path: Path = DB_PATH) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self._lock = threading.RLock()
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.execute("PRAGMA busy_timeout=5000")
            self._db.executescript(SCHEMA)
        self._seq: dict[str, int] = {}

    # ------------------------------------------------------------------ low level
    def _q(self, sql: str, args: Iterable[Any] = ()) -> list[sqlite3.Row]:
        with self._lock:
            return list(self._db.execute(sql, tuple(args)))

    def _x(self, sql: str, args: Iterable[Any] = ()) -> None:
        with self._lock:
            self._db.execute(sql, tuple(args))

    @staticmethod
    def _row(r: Optional[sqlite3.Row], json_fields: tuple[str, ...] = ()) -> Optional[dict[str, Any]]:
        if r is None:
            return None
        d = dict(r)
        for f in json_fields:
            if d.get(f):
                try:
                    d[f] = json.loads(d[f])
                except (TypeError, ValueError):
                    pass
        return d

    # ------------------------------------------------------------------ settings
    def settings(self) -> dict[str, Any]:
        out = dict(DEFAULT_SETTINGS)
        for r in self._q("SELECT key, value FROM settings"):
            try:
                out[r["key"]] = json.loads(r["value"])
            except ValueError:
                out[r["key"]] = r["value"]
        return out

    def set_settings(self, values: dict[str, Any]) -> dict[str, Any]:
        for k, v in values.items():
            if k in DEFAULT_SETTINGS:
                self._x("INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (k, json.dumps(v)))
        return self.settings()

    # ------------------------------------------------------------------ threads
    def create_thread(self, kind: str, title: str, project: Optional[str] = None) -> dict[str, Any]:
        tid = new_id("t")
        now = time.time()
        self._x("INSERT INTO threads(id, kind, title, project, created, updated) VALUES(?,?,?,?,?,?)", (tid, kind, title, project, now, now))
        return self.thread(tid)  # type: ignore[return-value]

    def thread(self, tid: str) -> Optional[dict[str, Any]]:
        return self._row(next(iter(self._q("SELECT * FROM threads WHERE id=?", (tid,))), None))

    def project_thread(self, project: str) -> Optional[dict[str, Any]]:
        return self._row(next(iter(self._q("SELECT * FROM threads WHERE kind='project' AND project=? ORDER BY updated DESC", (project,))), None))

    def threads(self) -> list[dict[str, Any]]:
        rows = self._q("""SELECT t.*, (SELECT COUNT(*) FROM jobs j WHERE j.thread_id=t.id AND j.status IN ('queued','running')) AS active
                          FROM threads t ORDER BY pinned DESC, updated DESC""")
        return [dict(r) for r in rows]

    def update_thread(self, tid: str, **fields: Any) -> None:
        allowed = {k: v for k, v in fields.items() if k in ("title", "session_id", "pinned", "project")}
        allowed["updated"] = time.time()
        sets = ", ".join(f"{k}=?" for k in allowed)
        self._x(f"UPDATE threads SET {sets} WHERE id=?", (*allowed.values(), tid))

    def delete_thread(self, tid: str) -> None:
        self._x("DELETE FROM messages WHERE thread_id=?", (tid,))
        self._x("DELETE FROM threads WHERE id=?", (tid,))

    # ------------------------------------------------------------------ messages
    def add_message(self, thread_id: str, role: str, content: str, *, job_id: Optional[str] = None, meta: Optional[dict] = None) -> dict[str, Any]:
        mid = new_id("m")
        self._x("INSERT INTO messages(id, thread_id, role, content, job_id, meta, created) VALUES(?,?,?,?,?,?,?)",
                (mid, thread_id, role, content, job_id, json.dumps(meta or {}), time.time()))
        self.update_thread(thread_id)
        return {"id": mid, "thread_id": thread_id, "role": role, "content": content, "job_id": job_id, "meta": meta or {}}

    def messages(self, thread_id: str, limit: Optional[int] = None) -> list[dict[str, Any]]:
        rows = self._q("SELECT * FROM messages WHERE thread_id=? ORDER BY created", (thread_id,))
        out = [self._row(r, ("meta",)) for r in rows]
        return out[-limit:] if limit else out  # type: ignore[return-value]

    # ------------------------------------------------------------------ jobs
    def create_job(self, **f: Any) -> dict[str, Any]:
        jid = new_id("j")
        self._x(
            """INSERT INTO jobs(id, thread_id, kind, mode, prompt, model, effort, preset, project, status, created, options)
               VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""",
            (jid, f.get("thread_id"), f["kind"], f.get("mode"), f["prompt"], f.get("model"), f.get("effort"),
             f.get("preset"), f.get("project"), "queued", time.time(), json.dumps(f.get("options") or {})),
        )
        return self.job(jid)  # type: ignore[return-value]

    JSON_FIELDS = ("models_reported", "usage", "options")

    def job(self, jid: str) -> Optional[dict[str, Any]]:
        return self._row(next(iter(self._q("SELECT * FROM jobs WHERE id=?", (jid,))), None), self.JSON_FIELDS)

    def jobs(self, *, thread_id: Optional[str] = None, status: Optional[Iterable[str]] = None, limit: int = 500) -> list[dict[str, Any]]:
        sql, args = "SELECT * FROM jobs", []
        conds = []
        if thread_id:
            conds.append("thread_id=?")
            args.append(thread_id)
        if status:
            st = list(status)
            conds.append(f"status IN ({','.join('?' * len(st))})")
            args += st
        if conds:
            sql += " WHERE " + " AND ".join(conds)
        sql += " ORDER BY created DESC LIMIT ?"
        args.append(limit)
        return [self._row(r, self.JSON_FIELDS) for r in self._q(sql, args)]  # type: ignore[misc]

    def update_job(self, jid: str, **fields: Any) -> None:
        for k in self.JSON_FIELDS:
            if k in fields and not isinstance(fields[k], str):
                fields[k] = json.dumps(fields[k])
        sets = ", ".join(f"{k}=?" for k in fields)
        self._x(f"UPDATE jobs SET {sets} WHERE id=?", (*fields.values(), jid))

    def interrupt_unfinished(self) -> int:
        """Jobs that were queued or running when the server stopped (their processes died with it)."""
        rows = self._q("SELECT id FROM jobs WHERE status IN ('queued','running')")
        for r in rows:
            self.update_job(r["id"], status="interrupted", finished=time.time(),
                            error="The server stopped while this job was running. Builds can be resumed from their saved Claude session.")
            self.add_event(r["id"], "status", {"status": "interrupted"})
        return len(rows)

    # ------------------------------------------------------------------ events
    def add_event(self, job_id: str, type_: str, data: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            seq = self._seq.get(job_id)
            if seq is None:
                r = next(iter(self._db.execute("SELECT COALESCE(MAX(seq), 0) AS s FROM events WHERE job_id=?", (job_id,))))
                seq = r["s"]
            seq += 1
            self._seq[job_id] = seq
            ts = time.time()
            self._db.execute("INSERT INTO events(job_id, seq, ts, type, data) VALUES(?,?,?,?,?)", (job_id, seq, ts, type_, json.dumps(data)))
        return {"job_id": job_id, "seq": seq, "ts": ts, "type": type_, "data": data}

    def events(self, job_id: str, after: int = 0) -> list[dict[str, Any]]:
        rows = self._q("SELECT * FROM events WHERE job_id=? AND seq>? ORDER BY seq", (job_id, after))
        return [{"job_id": r["job_id"], "seq": r["seq"], "ts": r["ts"], "type": r["type"], "data": json.loads(r["data"])} for r in rows]

    # ------------------------------------------------------------------ usage
    def usage_summary(self) -> dict[str, Any]:
        per_model: dict[str, dict[str, int]] = {}
        per_day: dict[str, dict[str, int]] = {}
        for j in self.jobs(limit=100000):
            u = j.get("usage") or {}
            day = time.strftime("%Y-%m-%d", time.localtime(j["created"]))
            for model, mu in (u.get("by_model") or {}).items():
                acc = per_model.setdefault(model, {"calls": 0, "input": 0, "output": 0, "cache_read": 0, "cache_write": 0})
                for k in acc:
                    acc[k] += int(mu.get(k, 0))
            d = per_day.setdefault(day, {"jobs": 0, "input": 0, "output": 0, "cache_read": 0, "cache_write": 0})
            d["jobs"] += 1
            for k in ("input", "output", "cache_read", "cache_write"):
                d[k] += int(u.get(k, 0))
        return {"by_model": per_model, "by_day": dict(sorted(per_day.items(), reverse=True))}
