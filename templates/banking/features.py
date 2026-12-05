"""Feature engineering shared by training and the API (one definition, no skew)."""
from __future__ import annotations

import pandas as pd

CHANNELS = ["card", "mobile", "branch", "wire"]
MCC = ["grocery", "travel", "electronics", "restaurants", "utilities", "crypto_exchange", "gaming"]
NUMERIC = ["amount", "hour", "is_foreign", "device_new"]


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    X = df[NUMERIC].astype(float).copy()
    for c in CHANNELS:
        X[f"channel_{c}"] = (df["channel"] == c).astype(float)
    for m in MCC:
        X[f"mcc_{m}"] = (df["merchant_category"] == m).astype(float)
    return X


def feature_names() -> list[str]:
    return NUMERIC + [f"channel_{c}" for c in CHANNELS] + [f"mcc_{m}" for m in MCC]
