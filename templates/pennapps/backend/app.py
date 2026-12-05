"""Tiny backend for a hardware prototype: ingest readings, expose stats.

    uvicorn backend.app:app --host 0.0.0.0 --port 8000 --reload
"""
from __future__ import annotations

from collections import deque
from statistics import mean

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(title="PennApps backend")
READINGS: deque[float] = deque(maxlen=1000)


class Reading(BaseModel):
    ts: int
    volts: float


@app.post("/readings")
def ingest(r: Reading) -> dict:
    READINGS.append(r.volts)
    return {"stored": len(READINGS)}


@app.get("/stats")
def stats() -> dict:
    if not READINGS:
        return {"count": 0}
    return {"count": len(READINGS), "mean": mean(READINGS), "min": min(READINGS), "max": max(READINGS)}
