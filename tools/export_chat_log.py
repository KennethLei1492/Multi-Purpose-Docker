"""Export a Claude Code session transcript (JSONL) to a redacted JSON file.

    python tools/export_chat_log.py <session.jsonl> chat-log/<name>.json

Redactions applied before anything is written:
  * every e-mail address            -> "[email redacted]"
  * API-key-shaped strings          -> "[secret redacted]"
  * base64/binary blobs > 20 kB     -> "[binary omitted: N chars]"
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
SECRET = re.compile(
    r"(sk-ant-[A-Za-z0-9_\-]{10,}|sk-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}"
    r"|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})"
)
BLOB_LIMIT = 20_000


def scrub(value):
    if isinstance(value, dict):
        return {k: scrub(v) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v) for v in value]
    if isinstance(value, str):
        if len(value) > BLOB_LIMIT and " " not in value[:2000]:
            return f"[binary omitted: {len(value)} chars]"
        value = SECRET.sub("[secret redacted]", value)
        return EMAIL.sub("[email redacted]", value)
    return value


def main() -> None:
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    records = []
    for line in src.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line:
            records.append(scrub(json.loads(line)))
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps({"source": src.name, "records": records}, indent=1, ensure_ascii=False), encoding="utf-8")
    text = dst.read_text(encoding="utf-8")
    assert not EMAIL.search(text) and not SECRET.search(text), "redaction failed"
    print(f"{len(records)} records -> {dst} ({dst.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
