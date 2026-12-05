"""Streamlit dashboard for business-side teammates.

    streamlit run dashboard.py --server.address 0.0.0.0 --server.port 8501
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd
import streamlit as st
from xgboost import XGBClassifier

from features import build_features

HERE = Path(__file__).parent
st.set_page_config(page_title="Fraud & Compliance Console", layout="wide")
st.title("Fraud & Compliance Console")

data_path = HERE / "data" / "transactions.csv"
model_path = HERE / "models" / "fraud_xgb.json"
if not data_path.exists() or not model_path.exists():
    st.warning("Run `python generate_data.py && python train_fraud.py` first.")
    st.stop()

df = pd.read_csv(data_path, parse_dates=["timestamp"])
model = XGBClassifier()
model.load_model(model_path)
df["fraud_probability"] = model.predict_proba(build_features(df))[:, 1]

card = json.loads((HERE / "models" / "model_card.json").read_text())
c1, c2, c3, c4 = st.columns(4)
c1.metric("Transactions", f"{len(df):,}")
c2.metric("Flagged (p ≥ 0.5)", f"{(df.fraud_probability >= 0.5).sum():,}")
c3.metric("ROC-AUC", card["roc_auc"])
c4.metric("Demographic parity diff.", card["demographic_parity_difference"])

tab_queue, tab_explain, tab_policy = st.tabs(["Review queue", "Model card", "Policy Q&A"])
with tab_queue:
    threshold = st.slider("Review threshold", 0.0, 1.0, 0.5, 0.05)
    queue = df[df.fraud_probability >= threshold].sort_values("fraud_probability", ascending=False)
    st.dataframe(queue[["tx_id", "timestamp", "customer_id", "amount", "channel",
                        "merchant_category", "country", "fraud_probability"]], use_container_width=True)
with tab_explain:
    st.subheader("Top drivers (mean |SHAP|)")
    st.bar_chart(pd.Series(card["top_features"]))
    st.subheader("Flag rate by age band (fairness)")
    st.bar_chart(pd.Series(card["flag_rate_by_age_band"]))
with tab_policy:
    q = st.text_input("Ask the policy library", "What triggers enhanced due diligence?")
    if st.button("Ask"):
        from policy_qa import ask

        st.json(ask(q))
