"""Grounded compliance Q&A over bank policy documents, using the
prebuilt-ai-technique-models pipeline:

  Pipeline RAG (route -> transform -> retrieve -> grade -> compress -> cite)
      + Answer Verification as the Verifier gate (below threshold -> NEEDS_REVIEW)

Without ANTHROPIC_API_KEY the pipeline uses its deterministic MockLLM, so this
runs offline (extractive answers); with a key it uses Claude.

    python policy_qa.py "What triggers enhanced due diligence?"
"""
from __future__ import annotations

import json
import sys
from functools import lru_cache
from pathlib import Path

from answer_verification import AnswerVerificationModel
from pipeline_core import TaskRequest, make_llm
from pipeline_rag import PipelineRAGModel

POLICIES = Path(__file__).parent / "policies"


def load_documents() -> list[dict]:
    return [
        {"id": p.stem, "text": p.read_text(encoding="utf-8"), "metadata": {"source": p.name}}
        for p in sorted(POLICIES.glob("*.md"))
    ]


@lru_cache
def rag() -> PipelineRAGModel:
    llm = make_llm()
    return PipelineRAGModel(llm, verifier=AnswerVerificationModel(llm))


def ask(question: str) -> dict:
    result = rag().run_sync(TaskRequest(task=question, inputs={"documents": load_documents()}))
    return {
        "question": question,
        "answer": result.output_text,
        "status": getattr(result.status, "value", str(result.status)),
        "confidence": round(result.confidence, 3),
        "confidence_basis": result.confidence_basis,
        "sources": sorted({e.source for e in result.evidence if getattr(e, "source", None)}),
        "warnings": result.warnings,
    }


if __name__ == "__main__":
    q = " ".join(sys.argv[1:]) or "When must a suspicious activity report be filed?"
    print(json.dumps(ask(q), indent=2, default=str))
