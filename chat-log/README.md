# Design & build session logs

This directory holds the Claude Code transcripts (JSON) of the sessions that
designed, built, and published this repository. Both were exported with
[`tools/export_chat_log.py`](../tools/export_chat_log.py), which redacts e-mail
addresses and API-key-shaped strings and drops large binary blobs (for example
the fetched GhostGate CFP PDF).

| File | Session | What it covers |
|------|---------|----------------|
| `session-c99dc46f.json` | Design & build (5 Dec 2026) | The prompts, the research tool calls and their results, every file written, and the local verification runs — including the banking-template defect that was caught and fixed. |
| `session-029f5d64.json` | Review & publish (5 Dec 2026) | Re-ran the research to confirm requirements, reviewed the existing build for quality and completeness, exported this log, and initialized git and pushed the repository to GitHub. |

Each export ran right before the commit that added it, so the last few steps of
each session (that commit, the push, and the final summary) are not in the file
— the inherent limit of exporting a transcript from inside the session it
records.
