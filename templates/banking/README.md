# Banking starter (The AI Banking Hackathon)

A working end-to-end banking app skeleton aimed at the judging criteria:
**functionality, UX, innovation, benefit, security / ethics / compliance**.

| File | What it gives you |
|------|-------------------|
| `generate_data.py` | Synthetic customers + transactions with planted fraud drivers (no real data) |
| `train_fraud.py` | XGBoost fraud model + ROC-AUC + SHAP drivers + fairlearn bias report → `models/model_card.json` |
| `api.py` | FastAPI: `/score` (fraud), `/redact` (PII via Presidio), `/policy-qa` (grounded compliance answers) |
| `dashboard.py` | Streamlit console for business teammates: review queue, model card, policy Q&A |
| `policy_qa.py` | prebuilt-ai **Pipeline RAG** + **Answer Verification** over `policies/*.md` with citations and a confidence gate |
| `policies/` | Sample (fictional) AML and KYC policies — replace with the problem statement's documents |

```bash
mpd-new banking && cd /workspace/banking
python generate_data.py && python train_fraud.py
uvicorn api:app --host 0.0.0.0 --port 8000 &          # http://localhost:8000/docs
streamlit run dashboard.py --server.address 0.0.0.0   # http://localhost:8501
python policy_qa.py "What triggers enhanced due diligence?"
```

Set `ANTHROPIC_API_KEY` (or other provider keys for `litellm`) in `.env` for
generative answers; without it the pipeline falls back to its offline mock so
demos never break on venue Wi-Fi.

**Live-build tip (Hanoi finals):** the problem statement is new on the day.
Keep this skeleton, swap `generate_data.py` for the provided test data, and
point `policies/` at the provided rules. Export to GitHub with `gh repo create`
if the no-code platform imports from GitHub.
