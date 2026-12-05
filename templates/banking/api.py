"""Banking API: fraud scoring, PII redaction, policy Q&A.

    uvicorn api:app --host 0.0.0.0 --port 8000 --reload
    open http://localhost:8000/docs
"""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Literal

import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from xgboost import XGBClassifier

from features import build_features

HERE = Path(__file__).parent
app = FastAPI(title="Banking Hackathon API", version="0.1.0")


class Transaction(BaseModel):
    amount: float = Field(gt=0)
    hour: int = Field(ge=0, le=23)
    is_foreign: int = Field(ge=0, le=1)
    device_new: int = Field(ge=0, le=1)
    channel: Literal["card", "mobile", "branch", "wire"]
    merchant_category: Literal["grocery", "travel", "electronics", "restaurants", "utilities", "crypto_exchange", "gaming"]


class Text(BaseModel):
    text: str


class Question(BaseModel):
    question: str


@lru_cache
def model() -> XGBClassifier:
    path = HERE / "models" / "fraud_xgb.json"
    if not path.exists():
        raise HTTPException(503, "model not trained: run `python train_fraud.py`")
    m = XGBClassifier()
    m.load_model(path)
    return m


@lru_cache
def pii_engines():
    from presidio_analyzer import AnalyzerEngine
    from presidio_analyzer.nlp_engine import NlpEngineProvider
    from presidio_anonymizer import AnonymizerEngine

    nlp = NlpEngineProvider(nlp_configuration={
        "nlp_engine_name": "spacy",
        "models": [{"lang_code": "en", "model_name": "en_core_web_sm"}],
    }).create_engine()
    return AnalyzerEngine(nlp_engine=nlp, supported_languages=["en"]), AnonymizerEngine()


@app.get("/health")
def health() -> dict:
    card = HERE / "models" / "model_card.json"
    return {"status": "ok", "model_card": json.loads(card.read_text()) if card.exists() else None}


@app.post("/score")
def score(tx: Transaction) -> dict:
    X = build_features(pd.DataFrame([tx.model_dump()]))
    p = float(model().predict_proba(X)[0, 1])
    action = "block" if p >= 0.8 else "review" if p >= 0.5 else "approve"
    return {"fraud_probability": round(p, 4), "action": action}


@app.post("/redact")
def redact(body: Text) -> dict:
    analyzer, anonymizer = pii_engines()
    findings = analyzer.analyze(text=body.text, language="en")
    out = anonymizer.anonymize(text=body.text, analyzer_results=findings)
    return {"redacted": out.text, "entities": sorted({f.entity_type for f in findings})}


@app.post("/policy-qa")
def policy_qa(body: Question) -> dict:
    from policy_qa import ask

    return ask(body.question)
