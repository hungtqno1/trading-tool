#!/usr/bin/env python3
"""Sinh gia tri ky vong cho doi chieu TS–Python cua 2 chi bao AI.

Doc `fixtures/btcusdt_m1_30d.csv` (43.666 nen BTCUSDT M1 that), tinh
bang module tham chieu doc lap `fixtures/reference/reference.py` +
trong so `packages/indicators/src/ai/weights-v1.json` (khong doc code
TypeScript), ghi ra `fixtures/reference/expected_ai_btcusdt.json`.

Doan doi chieu:
  - 200 nen dau tap held-out: chi so 0-based 34932..35131
    (2026-11-23 06:12 -> 09:31 UTC), ca `ai-trend` va `ai-score`.
  - Nen cuoi du lieu, chi so 43665 (2026-11-29 07:45 UTC): vi du tinh
    tay trong `docs/ai-model.md` muc 2.3 (score 28,31 / confidence
    0,4338) + xac suat `ai-trend` tai cung nen.

Chay tu repo root:  python3 scripts/gen_ai_expected.py
"""

import json
import math
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "fixtures" / "reference"))
import reference as ref  # noqa: E402

DATA_CSV = REPO / "fixtures" / "btcusdt_m1_30d.csv"
WEIGHTS_JSON = REPO / "packages" / "indicators" / "src" / "ai" / "weights-v1.json"
OUT = REPO / "fixtures" / "reference" / "expected_ai_btcusdt.json"

WARMUP = 55
WINDOW_START = 34932  # nen dau tap held-out (0-based)
WINDOW_LEN = 200
LAST_IDX = 43665  # nen cuoi: 2026-11-29 07:45 UTC (vi du tinh tay)

# (chi bao, trong so) theo docs/ai-model.md muc 2.1; liquidity va
# order-block LOAI (muc gia khong mang huong).
SCORE_RULES = [
    ("ema", 1.0),
    ("ema-cloud", 2.0),
    ("supertrend", 2.0),
    ("macd", 2.0),
    ("rsi", 1.5),
    ("adx", 2.0),
    ("stochastic", 1.0),
    ("bollinger", 1.0),
    ("psar", 1.5),
    ("vwap", 1.0),
    ("sma", 0.5),
    ("pivot", 0.5),
]


def clip(x: float) -> float:
    return max(-1.0, min(1.0, x))


def main() -> None:
    candles = ref.load_candles(DATA_CSV)
    n = len(candles)
    close = np.array([c["c"] for c in candles], dtype=float)
    weights = json.loads(WEIGHTS_JSON.read_text())
    mean = np.array(weights["feature_mean"], dtype=float)
    std = np.array(weights["feature_std"], dtype=float)
    W = np.array(weights["weights"], dtype=float)
    b = np.array(weights["bias"], dtype=float)

    ema21 = ref.calc_ema(candles)["value"]
    cloud = ref.calc_ema_cloud(candles)
    ema55 = cloud["slow"]
    atr = ref.calc_atr(candles)["value"]
    rsi = ref.calc_rsi(candles)["value"]
    stoch_k = ref.calc_stochastic(candles)["k"]
    macd_hist = ref.calc_macd(candles)["histogram"]
    adx = ref.calc_adx(candles)
    st_dir = ref.calc_supertrend(candles)["dir"]
    bb = ref.calc_bollinger(candles)
    sma = ref.calc_sma(candles)["value"]
    psar = ref.calc_psar(candles)["value"]
    vwap = ref.calc_vwap(candles)["value"]
    pivot_p = ref.calc_pivot(candles)["p"]

    def arr(d):
        return np.array([v if v is not None else np.nan for v in d], dtype=float)

    ema21, ema55 = arr(ema21), arr(ema55)
    fast_a = arr(cloud["fast"])
    atr_a = arr(atr)
    rsi_a, stoch_a = arr(rsi), arr(stoch_k)
    hist_a, adx_a = arr(macd_hist), arr(adx["adx"])
    plus_a, minus_a = arr(adx["plusDi"]), arr(adx["minusDi"])
    st_a = arr(st_dir)
    bb_u, bb_m, bb_l = arr(bb["upper"]), arr(bb["middle"]), arr(bb["lower"])
    sma_a, psar_a = arr(sma), arr(psar)
    vwap_a, pivot_a = arr(vwap), arr(pivot_p)

    def ai_trend(i: int):
        """Xac suat (up, sideways, down) tai nen i (0-based); None neu chua warmup."""
        if i + 1 < WARMUP:
            return None
        x = np.array([
            (ema21[i] - ema21[i - 5]) / (5.0 * atr_a[i]),
            (close[i] - ema55[i]) / atr_a[i],
            (ema21[i] - ema55[i]) / atr_a[i],
            (rsi_a[i] - 50.0) / 50.0,
            adx_a[i] / 100.0,
            hist_a[i] / atr_a[i],
            (close[i] - close[i - 5]) / atr_a[i],
            2.0 * (close[i] - bb_l[i]) / (bb_u[i] - bb_l[i]) - 1.0,
            (stoch_a[i] - 50.0) / 50.0,
            st_a[i],
        ])
        assert np.isfinite(x).all(), f"dac trung NaN tai nen {i + 1}"
        z = (x - mean) / std
        logits = W @ z + b
        logits = logits - logits.max()
        p = np.exp(logits)
        p = p / p.sum()
        return [float(v) for v in p]

    def ai_score(i: int):
        """(score, confidence) tai nen i (0-based); None neu chua warmup."""
        if i + 1 < WARMUP:
            return None
        c = close[i]
        signals = {
            "ema": 1.0 if c > ema21[i] else -1.0,
            "ema-cloud": 1.0 if fast_a[i] > ema55[i] else -1.0,
            "supertrend": float(st_a[i]),
            "macd": 1.0 if hist_a[i] > 0 else -1.0,
            "rsi": clip((rsi_a[i] - 50.0) / 25.0),
            "adx": math.copysign(1.0, plus_a[i] - minus_a[i]) * (adx_a[i] / 100.0)
                if plus_a[i] != minus_a[i] else 0.0,
            "stochastic": clip((stoch_a[i] - 50.0) / 25.0),
            "bollinger": clip((c - bb_m[i]) / ((bb_u[i] - bb_l[i]) / 2.0)),
            "psar": 1.0 if c > psar_a[i] else -1.0,
            "vwap": 1.0 if c > vwap_a[i] else -1.0,
            "sma": 1.0 if c > sma_a[i] else -1.0,
            "pivot": 1.0 if c > pivot_a[i] else -1.0,
        }
        present = {
            "ema": np.isfinite(ema21[i]),
            "ema-cloud": np.isfinite(ema55[i]),
            "supertrend": np.isfinite(st_a[i]),
            "macd": np.isfinite(hist_a[i]),
            "rsi": np.isfinite(rsi_a[i]),
            "adx": np.isfinite(adx_a[i]) and np.isfinite(plus_a[i]),
            "stochastic": np.isfinite(stoch_a[i]),
            "bollinger": np.isfinite(bb_m[i]) and bb_u[i] != bb_l[i],
            "psar": np.isfinite(psar_a[i]),
            "vwap": np.isfinite(vwap_a[i]),
            "sma": np.isfinite(sma_a[i]),
            "pivot": np.isfinite(pivot_a[i]),
        }
        num = 0.0
        den = 0.0
        for key, w in SCORE_RULES:
            if present[key]:
                num += w * signals[key]
                den += w
        if den == 0:
            return None
        s = num / den
        return [50.0 + 50.0 * s, abs(s)]

    idxs = list(range(WINDOW_START, WINDOW_START + WINDOW_LEN)) + [LAST_IDX]
    trend = {}
    score = {}
    for i in idxs:
        p = ai_trend(i)
        trend[str(i)] = p
        s = ai_score(i)
        score[str(i)] = s
    assert all(v is not None for v in trend.values()), "ai-trend null trong doan doi chieu"
    assert all(v is not None for v in score.values()), "ai-score null trong doan doi chieu"

    out = {
        "meta": {
            "fixture": "btcusdt_m1_30d.csv",
            "candles": n,
            "weights": "packages/indicators/src/ai/weights-v1.json",
            "window": {
                "start_index_0based": WINDOW_START,
                "length": WINDOW_LEN,
                "note": "200 nen dau tap held-out (2026-11-23 06:12 -> 09:31 UTC)",
            },
            "hand_check_index_0based": LAST_IDX,
            "hand_check_note": "nen cuoi 2026-11-29 07:45 UTC, vi du tinh tay docs/ai-model.md 2.3",
        },
        "ai-trend": trend,
        "ai-score": score,
    }
    OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    last_trend = trend[str(LAST_IDX)]
    last_score = score[str(LAST_IDX)]
    print(f"da ghi {OUT}: {len(idxs)} nen")
    print(f"nen cuoi ai-trend up/sideways/down = {last_trend}")
    print(f"nen cuoi ai-score score/confidence = {last_score} (tai lieu: 28,31 / 0,4338)")


if __name__ == "__main__":
    main()
