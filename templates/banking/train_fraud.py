"""Train a fraud model and produce the evidence judges ask for:
performance (ROC-AUC), explanations (SHAP), and fairness (fairlearn).

    python train_fraud.py --data data/transactions.csv
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
import shap
from fairlearn.metrics import MetricFrame, demographic_parity_difference, selection_rate
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

from features import build_features, feature_names


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=Path("data/transactions.csv"))
    ap.add_argument("--out", type=Path, default=Path("models"))
    ap.add_argument("--threshold", type=float, default=0.5)
    a = ap.parse_args()

    df = pd.read_csv(a.data)
    X, y = build_features(df), df["is_fraud"]
    X_tr, X_te, y_tr, y_te, df_tr, df_te = train_test_split(X, y, df, test_size=0.25, stratify=y, random_state=7)

    pos = max(int(y_tr.sum()), 1)
    model = XGBClassifier(
        n_estimators=150, max_depth=3, learning_rate=0.08, subsample=0.9, min_child_weight=5,
        scale_pos_weight=(len(y_tr) - pos) / pos, eval_metric="auc", n_jobs=4,
    )
    model.fit(X_tr, y_tr)
    proba = model.predict_proba(X_te)[:, 1]
    auc = roc_auc_score(y_te, proba)

    explainer = shap.TreeExplainer(model)
    sv = explainer.shap_values(X_te.iloc[:1000])
    importance = pd.Series(np.abs(sv).mean(axis=0), index=X_te.columns).sort_values(ascending=False)

    y_pred = (proba >= a.threshold).astype(int)
    mf = MetricFrame(metrics=selection_rate, y_true=y_te, y_pred=y_pred, sensitive_features=df_te["age_band"])
    dpd = demographic_parity_difference(y_te, y_pred, sensitive_features=df_te["age_band"])

    a.out.mkdir(parents=True, exist_ok=True)
    model.save_model(a.out / "fraud_xgb.json")
    report = {
        "roc_auc": round(float(auc), 4),
        "top_features": {k: round(float(v), 4) for k, v in importance.head(6).items()},
        "flag_rate_by_age_band": {k: round(float(v), 4) for k, v in mf.by_group.items()},
        "demographic_parity_difference": round(float(dpd), 4),
        "threshold": a.threshold,
        "features": feature_names(),
    }
    (a.out / "model_card.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
