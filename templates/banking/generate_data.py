"""Synthetic retail-banking transactions with fraud labels.

    python generate_data.py --rows 20000 --out data/transactions.csv

The fraud signal is planted with known drivers (large amount, foreign country,
night-time, new device, wire channel) so models and explanations can be
sanity-checked. All data is synthetic — no real customers.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd
from faker import Faker

CHANNELS = ["card", "mobile", "branch", "wire"]
MCC = ["grocery", "travel", "electronics", "restaurants", "utilities", "crypto_exchange", "gaming"]
COUNTRIES = ["VN", "SG", "US", "GB", "AU"]
AGE_BANDS = ["18-25", "26-40", "41-60", "60+"]


def generate(rows: int, seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    fake = Faker()
    Faker.seed(seed)

    n_customers = max(rows // 25, 20)
    customers = pd.DataFrame({
        "customer_id": [f"C{i:06d}" for i in range(n_customers)],
        "customer_name": [fake.name() for _ in range(n_customers)],
        "age_band": rng.choice(AGE_BANDS, n_customers, p=[0.2, 0.35, 0.3, 0.15]),
        "home_country": rng.choice(COUNTRIES, n_customers, p=[0.4, 0.2, 0.2, 0.1, 0.1]),
    })

    idx = rng.integers(0, n_customers, rows)
    tx = customers.iloc[idx].reset_index(drop=True)
    tx.insert(0, "tx_id", [f"T{i:08d}" for i in range(rows)])
    tx["timestamp"] = pd.Timestamp("2027-01-01") + pd.to_timedelta(rng.integers(0, 90 * 24 * 3600, rows), unit="s")
    tx["hour"] = tx["timestamp"].dt.hour
    tx["amount"] = np.round(rng.lognormal(mean=4.0, sigma=1.2, size=rows), 2)
    tx["channel"] = rng.choice(CHANNELS, rows, p=[0.5, 0.3, 0.1, 0.1])
    tx["merchant_category"] = rng.choice(MCC, rows, p=[0.3, 0.1, 0.15, 0.2, 0.15, 0.05, 0.05])
    foreign = rng.random(rows) < 0.08
    tx["country"] = np.where(foreign, rng.choice(COUNTRIES, rows), tx["home_country"])
    tx["is_foreign"] = (tx["country"] != tx["home_country"]).astype(int)
    tx["device_new"] = (rng.random(rows) < 0.05).astype(int)

    logit = (
        -4.2
        + 2.0 * (tx["amount"] > 300)
        + 2.2 * tx["is_foreign"]
        + 1.6 * (tx["hour"] < 5)
        + 2.4 * tx["device_new"]
        + 1.3 * (tx["channel"] == "wire")
        + 1.8 * tx["merchant_category"].isin(["crypto_exchange", "gaming"])
    )
    p = 1 / (1 + np.exp(-logit))
    tx["is_fraud"] = (rng.random(rows) < p).astype(int)
    return tx


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rows", type=int, default=20000)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", type=Path, default=Path("data/transactions.csv"))
    a = ap.parse_args()
    df = generate(a.rows, a.seed)
    a.out.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(a.out, index=False)
    print(f"wrote {len(df)} rows ({df['is_fraud'].mean():.2%} fraud) -> {a.out}")


if __name__ == "__main__":
    main()
