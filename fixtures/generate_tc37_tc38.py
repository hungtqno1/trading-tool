#!/usr/bin/env python3
"""Sinh fixtures TC-37 + TC-38 (V11-4b §12.5) — doan regime va input
ScoreCalculator/Gate lam tay (khong phai random walk).

Chay tu repo root:  python3 fixtures/generate_tc37_tc38.py

Ghi chu phuong phap xem docstring tung ham phia duoi; noi dung JSON da
sinh la nguon chinh cho test (test doc tu fixture file).
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent

BASE_TS = 1_700_000_000_000  # moc tuy y, cach nhau 1 gio
H1_MS = 3_600_000


def candles(closes, wick_up=2, wick_down=2):
    out = []
    prev = closes[0] - 5 if closes[0] is not None else 3000
    for i, c in enumerate(closes):
        o = prev
        out.append(
            {
                "ts": BASE_TS + i * H1_MS,
                "o": o,
                "h": c + wick_up,
                "l": c - wick_down,
                "c": c,
                "volume": 100,
            }
        )
        prev = c
    return out


SEGMENTS = [
    {
        "id": "uptrend",
        "expectedRegime": "UPTREND",
        "method": (
            "EMA50 3020 > EMA200 2980, close 3050 > EMA50, ADX 32 >= 25, "
            "+DI 28 > -DI 14; ATR percentile 55 < 90 va spread null nen khong "
            "HIGH_VOLATILITY. Nen dong: close tang deu 5 USD/nen (3005 -> 3050)."
        ),
        "closedCandles": candles([3005 + 5 * i for i in range(10)], 3, 2),
        "input": {
            "close": 3050, "ema50": 3020, "ema200": 2980, "adx14": 32,
            "diPlus": 28, "diMinus": 14, "atrPercentile": 55,
            "bollingerBandwidthPercentile": 40, "spread": None, "atr14": 6,
        },
    },
    {
        "id": "downtrend",
        "expectedRegime": "DOWNTREND",
        "method": (
            "Doi xung UPTREND: EMA50 2980 < EMA200 3020, close 2950 < EMA50, "
            "ADX 32 >= 25, -DI 28 > +DI 14; ATR percentile 55 < 90, spread null. "
            "Nen dong: close giam deu 5 USD/nen (2995 -> 2950)."
        ),
        "closedCandles": candles([2995 - 5 * i for i in range(10)], 2, 3),
        "input": {
            "close": 2950, "ema50": 2980, "ema200": 3020, "adx14": 32,
            "diPlus": 14, "diMinus": 28, "atrPercentile": 55,
            "bollingerBandwidthPercentile": 40, "spread": None, "atr14": 6,
        },
    },
    {
        "id": "range",
        "expectedRegime": "RANGE",
        "method": (
            "ADX 15 < 20 VA phan vi do rong Bollinger 30 <= 50; ADX < 25 nen "
            "khong the la trend; ATR percentile 45 < 90. Nen dong: close dao "
            "dong quanh 3000 (bien do +-3)."
        ),
        "closedCandles": candles(
            [2998, 3002, 2999, 3003, 3000, 3002, 2999, 3001, 3000, 3000], 2, 2
        ),
        "input": {
            "close": 3000, "ema50": 2995, "ema200": 2990, "adx14": 15,
            "diPlus": 20, "diMinus": 18, "atrPercentile": 45,
            "bollingerBandwidthPercentile": 30, "spread": None, "atr14": 6,
        },
    },
    {
        "id": "high_volatility_atr",
        "expectedRegime": "HIGH_VOLATILITY",
        "method": (
            "Chi kich bang ATR: phan vi ATR14 = 91 >= 90. Khong thoa trend "
            "(ADX 18 < 25) de chac rang HIGH_VOLATILITY den tu ATR, khong phai "
            "tu dieu kien trend. Nen dong: close nhieu, bien do lon (+-15)."
        ),
        "closedCandles": candles(
            [3010, 3005, 3015, 3000, 2995, 3008, 2992, 3002, 2988, 2990], 4, 4
        ),
        "input": {
            "close": 2990, "ema50": 3000, "ema200": 3010, "adx14": 18,
            "diPlus": 16, "diMinus": 20, "atrPercentile": 91,
            "bollingerBandwidthPercentile": 40, "spread": None, "atr14": 6,
        },
    },
    {
        "id": "uncertain",
        "expectedRegime": "UNCERTAIN",
        "method": (
            "Khong khop truong hop nao: ADX 22 (khong >= 25 cho trend, khong "
            "< 20 cho range), phan vi Bollinger 65 > 50, ATR percentile 55 "
            "< 90, spread null. Nen dong: close dao dong hep quanh 3000."
        ),
        "closedCandles": candles(
            [3001, 2999, 3002, 3000, 2998, 3001, 2999, 3000, 3002, 3000], 2, 2
        ),
        "input": {
            "close": 3000, "ema50": 2995, "ema200": 2990, "adx14": 22,
            "diPlus": 20, "diMinus": 18, "atrPercentile": 55,
            "bollingerBandwidthPercentile": 65, "spread": None, "atr14": 6,
        },
    },
    {
        "id": "high_volatility_priority",
        "expectedRegime": "HIGH_VOLATILITY",
        "method": (
            "UU TIEN: vua thoa UPTREND (EMA50 3030 > EMA200 2990, close 3055 "
            "> EMA50, ADX 35 >= 25, +DI 30 > -DI 12) vua co phan vi ATR14 = "
            "95 >= 90 -> HIGH_VOLATILITY thang (detector xet HIGH_VOLATILITY "
            "truoc). Nen dong: close tang deu 5 USD/nen (3010 -> 3055)."
        ),
        "closedCandles": candles([3010 + 5 * i for i in range(10)], 3, 2),
        "input": {
            "close": 3055, "ema50": 3030, "ema200": 2990, "adx14": 35,
            "diPlus": 30, "diMinus": 12, "atrPercentile": 95,
            "bollingerBandwidthPercentile": 40, "spread": None, "atr14": 6,
        },
    },
]

DOC = {
    "meta": {
        "test": "TC-37",
        "design": "Thiet-ke-V11-4b-Decision-Engine-R3.md §2, §12.2, §12.5",
        "source": "Du lieu mau tong hop, lam tay — KHONG phai gia that.",
        "method": (
            "Moi doan la 1 RegimeInput truc tiep cho detectRegime + 10 nen "
            "dong tay lam minh hoa huong gia (gia dong nen cuoi = input.close). "
            "Gia tri chi bao dat tay theo dung nguong thiet ke §2 "
            "(HIGH_VOLATILITY: ATR percentile >= 90 hoac spread/ATR > 0,15; "
            "UPTREND/DOWNTREND: ADX >= 25; RANGE: ADX < 20 va phan vi do rong "
            "Bollinger <= 50); xem 'method' tung doan."
        ),
    },
    "segments": SEGMENTS,
}

OUT = HERE / "tc37_regime_segments.json"
OUT.write_text(json.dumps(DOC, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"{OUT}: {len(SEGMENTS)} doan")
for s in SEGMENTS:
    assert s["closedCandles"][-1]["c"] == s["input"]["close"], s["id"]
print("OK: gia dong nen cuoi moi doan = input.close")

BASE_TS = 1_700_000_000_000
H1_MS = 3_600_000

# 10 nen dong: close giam dan 3002 -> 2995, high 3007-3012, low 2996-3000.
# Swing high 5 nen cuoi = 3009 > close 2990 (khong breakout BUY);
# swing low 5 nen cuoi = 2996 > close 2990 (breakout SELL).
CLOSES = [3002, 3001, 3000, 2999, 2998, 2997, 2996, 2996, 2995, 2995]
HIGHS = [3012, 3011, 3010, 3010, 3009, 3009, 3008, 3008, 3007, 3007]
LOWS = [3000, 2999, 2998, 2997, 2997, 2996, 2996, 2996, 2996, 2996]

candles = []
prev = 3003
for i, (c, h, low) in enumerate(zip(CLOSES, HIGHS, LOWS)):
    candles.append({"ts": BASE_TS + i * H1_MS, "o": prev, "h": h, "l": low, "c": c})
    prev = c

DOC = {
    "meta": {
        "test": "TC-38",
        "design": "Thiet-ke-V11-4b-Decision-Engine-R3.md §4, §12.2, §12.5",
        "source": "Du lieu mau tong hop, lam tay — KHONG phai gia that.",
        "method": (
            "ScoreInput tay lam theo ghi chu o dau file sinh (xem "
            "fixtures/generate_tc37_tc38.py); 10 nen dong chi phuc vu S1–S3 "
            "(swing high/low, muc pha). Gate input kem theo (tru diem "
            "buy/sell lay tu ket qua calculateScores)."
        ),
    },
    "scoreInput": {
        "symbol": "XAUUSD",
        "entryTfMinutes": 60,
        "weights": {"trend": 25, "momentum": 20, "volume": 15,
                    "structure": 20, "volatility": 10, "mtf": 10},
        "close": 2990,
        "low": 2989,
        "closedCandles": candles,
        "warmupReady": True,
        "ema50": 3000, "ema200": 3010, "ema21": 2998, "ema55": 3005,
        "supertrendDirection": "down",
        "adx14": 30, "diPlus": 15, "diMinus": 28,
        "rsi14": 38, "ma9Rsi": 45,
        "macdHist": -0.8, "macdHistPrev": -0.5,
        "stochK": 30, "stochD": 40,
        "atr14": 5, "atrPercentile": 50, "spread": None,
        "volumeKind": "none", "rvol": None, "obvAboveEma20": None,
        "mfi14": None, "volumeZeroShare": 0,
        "zonesBuy": [{"top": 2970, "bottom": 2960, "firstSeenTs": BASE_TS}],
        "zonesSell": [{"top": 3000, "bottom": 2992, "firstSeenTs": BASE_TS}],
        "pivot": {"s1": 2965, "s2": 2955, "r1": 3020, "r2": 3030},
        "setupRegime": "DOWNTREND",
        "trendRegime": "DOWNTREND",
    },
    "gate": {
        "entryRegime": "UPTREND",
        "setupRegime": "DOWNTREND",
        "trendRegime": "DOWNTREND",
        "mtfConflict": False,
        "heldSide": None,
        "buyMin": 75, "sellMin": 75, "minDiff": 15,
        "params": {
            "preMode": "window", "leadTimeSec": 60, "minReactionSec": 10,
            "stabilitySec": 3,
            "preStaleMs": {"gold": 5000, "crypto": 3000},
            "allowHighVol": False, "blockOnConflict": True,
        },
        "marketOpen": True, "providerDown": False, "timeSyncOk": True,
        "dataStale": False, "gapUnpatched": False,
        "riskEnforce": False,
        "spread": None, "atr14": 5,
        "invalidation": 3000,
    },
    "expected": {
        "rawBuyScore": 11.76,
        "rawSellScore": 100,
        "cappedSellScore": 60,
        "decision": "WAIT",
        "reasons": ["REGIME_CAP"],
    },
}

OUT = HERE / "tc38_sell_capped.json"
OUT.write_text(json.dumps(DOC, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"{OUT}: xong")
