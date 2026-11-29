#!/usr/bin/env python3
"""Huan luyen NGOAI TUYEN mo hinh AI du bao xu huong GoldPulse — v1.

Mo hinh: hoi quy logistic da lop (3 lop: tang / di ngang / giam), tuyen
tinh, minh bach. Suy luan luc chay chi la softmax tren to hop tuyen tinh
— KHONG goi API AI ben ngoai.

Dac trung (10): tinh tu nen + dau ra cua 15 chi bao chuan, theo dinh
nghia trong `docs/ai-model.md` muc 2 (khop cong thuc dac ta GD2,
`docs/gd2-indicator-spec.md` muc 4). Cac chi bao chuan duoc tinh bang
module tham chieu doc lap `fixtures/reference/reference.py` (cung code
doi chieu voi TA-Lib o GD2, ADR-0004) — khong doc code TypeScript.

Nhan: huong cua gia dong sau H=5 nen M1, nguong di ngang ±0.5 ATR(14).
Chia theo thoi gian: 80% dau = tap huan luyen, 20% cuoi = tap giu lai
(held-out, KHONG dung de huan luyen hay chinh trong so).

Du lieu: nen M1 that cua BTCUSDT, Binance public REST qua mirror
https://data-api.binance.vision (khong can key), file
`fixtures/btcusdt_m1_30d.csv` (43.666 nen, 2026-10-30 00:00 →
2026-11-29 07:45 UTC, 0 khoang trong). Mac dinh script DUNG file CSV
san co de tai tao duoc; them co `--download` de tai lai (cua so co dinh
trong ham download()).

Chay tu repo root:

    python3 scripts/train_ai_trend.py            # dung CSV san co
    python3 scripts/train_ai_trend.py --download # tai lai du lieu roi huan luyen

Dau ra:
  - `packages/indicators/src/ai/weights-v1.json` — trong so co phien ban
    (du lieu, khong phai code): version, thu tu dac trung, mean/std
    chuan hoa, ma tran trong so (3 lop x 10 dac trung), bias, horizon,
    nguong di ngang, thong tin du lieu huan luyen, sieu tham so, seed.
  - In ra stdout: so nen tung tap, phan bo lop, accuracy tap train
    (CHI DE THAM KHAO — khong phai ket qua backtest), accuracy +
    confusion matrix + precision/recall tung lop tren tap held-out,
    accuracy cua baseline lop da so.

Yeu cau: numpy (da co 1.26.4). Khong can sklearn.
"""

import argparse
import csv
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "fixtures" / "reference"))
import reference as ref  # noqa: E402  (tham chieu doc lap GD2)

# --- Cau hinh co dinh (ghi vao weights JSON + docs/ai-model.md) ------------
SEED = 42
HORIZON_H = 5            # nhan: gia dong sau H nen
SIDEWAYS_ATR = 0.5       # nguong di ngang: |ret| <= 0.5 ATR -> di ngang
WARMUP = 55              # so nen toi thieu truoc khi dac trung day du (EMA55)
TRAIN_FRACTION = 0.80    # 80% dau theo thoi gian = train, 20% cuoi = held-out
L2_LAMBDA = 1e-3
LEARNING_RATE = 0.05
EPOCHS = 1500
CLASSES = ["up", "sideways", "down"]  # lop 0/1/2

FEATURES = [
    "ema21_slope_atr",
    "price_ema55_atr",
    "ema_cloud_spread_atr",
    "rsi_centered",
    "adx_norm",
    "macd_hist_atr",
    "ret5_atr",
    "bb_pos_centered",
    "stoch_k_centered",
    "supertrend_dir",
]

DATA_CSV = REPO / "fixtures" / "btcusdt_m1_30d.csv"
WEIGHTS_OUT = REPO / "packages" / "indicators" / "src" / "ai" / "weights-v1.json"

BINANCE_MIRROR = "https://data-api.binance.vision/api/v3/klines"
DL_START = datetime(2026, 10, 30, 0, 0, 0, tzinfo=timezone.utc)
DL_END = datetime(2026, 11, 29, 7, 45, 0, tzinfo=timezone.utc)


def download_data(path: Path) -> None:
    """Tai nen M1 BTCUSDT that tu Binance mirror, luu CSV ts,open,high,low,close,volume."""
    rows, start = [], int(DL_START.timestamp() * 1000)
    end = int(DL_END.timestamp() * 1000)
    while start < end:
        url = (f"{BINANCE_MIRROR}?symbol=BTCUSDT&interval=1m&limit=1000"
               f"&startTime={start}")
        with urllib.request.urlopen(url, timeout=30) as r:
            data = json.load(r)
        if not data:
            break
        rows.extend(data)
        start = data[-1][0] + 60_000
    gaps = sum(1 for a, b in zip(rows, rows[1:]) if b[0] - a[0] != 60_000)
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["ts", "open", "high", "low", "close", "volume"])
        for k in rows:
            w.writerow([k[0], k[1], k[2], k[3], k[4], k[5]])
    print(f"download: {len(rows)} nen, gaps={gaps}, "
          f"{datetime.fromtimestamp(rows[0][0]/1000, timezone.utc)} -> "
          f"{datetime.fromtimestamp(rows[-1][0]/1000, timezone.utc)}")


def load_candles(path: Path):
    with path.open(newline="") as f:
        return [
            {"ts": int(r["ts"]), "o": float(r["open"]), "h": float(r["high"]),
             "l": float(r["low"]), "c": float(r["close"]), "v": float(r["volume"])}
            for r in csv.DictReader(f)
        ]


def build_features_labels(candles):
    """Tra (X, y, first_idx): X shape (n, 10), y in {0:up, 1:sideways, 2:down}.

    Mau tai chi so t (0-based) can: EMA55 (khac null tu nen 55, chi so 54),
    EMA21[t-5], close[t-5], ATR14[t] (khac null tu chi so 14) va nhan can
    close[t+H]. Chi so mau dau tien = WARMUP-1 = 54.
    """
    n = len(candles)
    close = np.array([c["c"] for c in candles], dtype=float)
    ema21 = ref.calc_ema(candles)["value"]
    cloud = ref.calc_ema_cloud(candles)
    ema55 = cloud["slow"]
    atr = np.array([v if v is not None else np.nan
                    for v in ref.calc_atr(candles)["value"]], dtype=float)
    rsi = ref.calc_rsi(candles)["value"]
    stoch_k = ref.calc_stochastic(candles)["k"]
    macd_hist = ref.calc_macd(candles)["histogram"]
    adx = ref.calc_adx(candles)["adx"]
    st = ref.calc_supertrend(candles)
    bb = ref.calc_bollinger(candles)

    def arr(d):
        return np.array([v if v is not None else np.nan for v in d], dtype=float)

    ema21, ema55 = arr(ema21), arr(ema55)
    rsi, stoch_k = arr(rsi), arr(stoch_k)
    macd_hist, adx = arr(macd_hist), arr(adx)
    st_dir = arr(st["dir"])
    bb_u, bb_l = arr(bb["upper"]), arr(bb["lower"])

    idx = np.arange(WARMUP - 1, n - HORIZON_H)
    X = np.column_stack([
        (ema21[idx] - ema21[idx - 5]) / (5.0 * atr[idx]),
        (close[idx] - ema55[idx]) / atr[idx],
        (ema21[idx] - ema55[idx]) / atr[idx],
        (rsi[idx] - 50.0) / 50.0,
        adx[idx] / 100.0,
        macd_hist[idx] / atr[idx],
        (close[idx] - close[idx - 5]) / atr[idx],
        2.0 * (close[idx] - bb_l[idx]) / (bb_u[idx] - bb_l[idx]) - 1.0,
        (stoch_k[idx] - 50.0) / 50.0,
        st_dir[idx],
    ])
    ret = (close[idx + HORIZON_H] - close[idx]) / atr[idx]
    y = np.where(ret > SIDEWAYS_ATR, 0,
                 np.where(ret < -SIDEWAYS_ATR, 2, 1)).astype(int)
    assert np.isfinite(X).all(), "dac trung co NaN — kiem tra warmup"
    return X, y, idx


def train_logreg(X, y, seed=SEED, lr=LEARNING_RATE, epochs=EPOCHS,
                 l2=L2_LAMBDA):
    """Hoi quy logistic da lop bang numpy: Adam, full-batch, seed co dinh."""
    rng = np.random.default_rng(seed)
    n, d = X.shape
    k = len(CLASSES)
    W = rng.normal(0.0, 0.01, size=(k, d))
    b = np.zeros(k)
    Y = np.eye(k)[y]
    mW, vW, mb, vb = np.zeros_like(W), np.zeros_like(W), np.zeros_like(b), np.zeros_like(b)
    b1, b2, eps = 0.9, 0.999, 1e-8
    for t in range(1, epochs + 1):
        z = X @ W.T + b
        z -= z.max(axis=1, keepdims=True)
        p = np.exp(z)
        p /= p.sum(axis=1, keepdims=True)
        g = (p - Y) / n
        gW = g.T @ X + l2 * W
        gb = g.sum(axis=0)
        mW = b1 * mW + (1 - b1) * gW
        vW = b2 * vW + (1 - b2) * gW * gW
        mb = b1 * mb + (1 - b1) * gb
        vb = b2 * vb + (1 - b2) * gb * gb
        mWc = mW / (1 - b1 ** t)
        vWc = vW / (1 - b2 ** t)
        mbc = mb / (1 - b1 ** t)
        vbc = vb / (1 - b2 ** t)
        W -= lr * mWc / (np.sqrt(vWc) + eps)
        b -= lr * mbc / (np.sqrt(vbc) + eps)
    return W, b


def predict_proba(X, W, b):
    z = X @ W.T + b
    z -= z.max(axis=1, keepdims=True)
    p = np.exp(z)
    return p / p.sum(axis=1, keepdims=True)


def metrics(y_true, y_pred):
    acc = float((y_true == y_pred).mean())
    cm = [[int(((y_true == i) & (y_pred == j)).sum())
           for j in range(3)] for i in range(3)]
    per_class = []
    for i in range(3):
        tp = cm[i][i]
        prec = tp / max(1, sum(cm[r][i] for r in range(3)))
        rec = tp / max(1, sum(cm[i]))
        per_class.append({"class": CLASSES[i], "precision": round(prec, 4),
                          "recall": round(rec, 4),
                          "support": int(sum(cm[i]))})
    return acc, cm, per_class


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--download", action="store_true",
                    help="tai lai du lieu BTCUSDT M1 that truoc khi huan luyen")
    ap.add_argument("--data", default=str(DATA_CSV))
    ap.add_argument("--out", default=str(WEIGHTS_OUT))
    args = ap.parse_args()

    if args.download or not Path(args.data).exists():
        download_data(Path(args.data))
    candles = load_candles(Path(args.data))
    n = len(candles)
    t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
    t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
    print(f"du lieu: {n} nen M1 BTCUSDT, {t0} -> {t1} UTC")

    X, y, idx = build_features_labels(candles)
    # Chia theo thoi gian, KHONG de nhan lan qua ranh gioi: mau train phai
    # co close[t+H] truoc ranh gioi; mau held-out bat dau tai ranh gioi.
    split_candle = int(TRAIN_FRACTION * n)
    train_mask = idx + HORIZON_H < split_candle
    test_mask = idx >= split_candle
    Xtr, ytr = X[train_mask], y[train_mask]
    Xte, yte = X[test_mask], y[test_mask]
    tr_end = datetime.fromtimestamp(candles[split_candle - 1]["ts"] / 1000, timezone.utc)
    te_start = datetime.fromtimestamp(candles[split_candle]["ts"] / 1000, timezone.utc)
    print(f"train: {len(Xtr)} mau, {t0} -> {tr_end} UTC "
          f"(ranh gioi nen {split_candle})")
    print(f"held-out: {len(Xte)} mau, {te_start} -> {t1} UTC")
    for name, yy in (("train", ytr), ("held-out", yte)):
        counts = [int((yy == i).sum()) for i in range(3)]
        print(f"  phan bo lop {name}: up={counts[0]} sideways={counts[1]} "
              f"down={counts[2]}")

    mean = Xtr.mean(axis=0)
    std = Xtr.std(axis=0)
    std = np.where(std == 0, 1.0, std)
    W, b = train_logreg((Xtr - mean) / std, ytr)
    print(f"huan luyen: Adam lr={LEARNING_RATE}, epochs={EPOCHS}, "
          f"L2={L2_LAMBDA}, seed={SEED}")

    acc_tr, _, _ = metrics(ytr, predict_proba((Xtr - mean) / std, W, b).argmax(1))
    acc_te, cm_te, per_te = metrics(yte, predict_proba((Xte - mean) / std, W, b).argmax(1))
    majority = int(np.bincount(yte).argmax())
    base_acc = float((yte == majority).mean())
    print(f"accuracy train (CHI DE THAM KHAO): {acc_tr:.4f}")
    print(f"accuracy held-out: {acc_te:.4f} "
          f"(baseline lop da so '{CLASSES[majority]}': {base_acc:.4f})")
    print("confusion matrix held-out (hang=true, cot=pred; up/sideways/down):")
    for row in cm_te:
        print(" ", row)
    for pc in per_te:
        print(f"  {pc['class']}: precision={pc['precision']} "
              f"recall={pc['recall']} support={pc['support']}")

    weights = {
        "version": "v1",
        "model": "multinomial-logistic-regression",
        "classes": CLASSES,
        "features": FEATURES,
        "feature_mean": [round(float(v), 6) for v in mean],
        "feature_std": [round(float(v), 6) for v in std],
        "weights": [[round(float(v), 6) for v in row] for row in W],
        "bias": [round(float(v), 6) for v in b],
        "horizon_h": HORIZON_H,
        "sideways_threshold_atr": SIDEWAYS_ATR,
        "warmup_candles": WARMUP,
        "training": {
            "symbol": "BTCUSDT",
            "timeframe": "M1",
            "source": "Binance public REST via https://data-api.binance.vision/api/v3/klines (no key)",
            "data_file": "fixtures/btcusdt_m1_30d.csv",
            "candles_total": n,
            "data_start_utc": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "data_end_utc": t1.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "train_samples": int(len(Xtr)),
            "train_range_utc": f"{t0.strftime('%Y-%m-%dT%H:%M:%SZ')} -> {tr_end.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "heldout_samples": int(len(Xte)),
            "heldout_range_utc": f"{te_start.strftime('%Y-%m-%dT%H:%M:%SZ')} -> {t1.strftime('%Y-%m-%dT%H:%M:%SZ')}",
            "train_accuracy_reference_only": round(acc_tr, 4),
            "heldout_accuracy": round(acc_te, 4),
            "heldout_baseline_majority_accuracy": round(base_acc, 4),
            "heldout_confusion_matrix": cm_te,
            "heldout_per_class": per_te,
        },
        "hyperparameters": {
            "optimizer": "Adam (full-batch)",
            "learning_rate": LEARNING_RATE,
            "epochs": EPOCHS,
            "l2_lambda": L2_LAMBDA,
            "seed": SEED,
            "standardization": "z-score bang mean/std cua tap train",
        },
        "note": ("Mo hinh huan luyen tren BTCUSDT M1 — dung cho XAUUSD chi la "
                 "diem khoi dau, chua co du lieu vang that de huan luyen rieng "
                 "(can key Twelve Data). Moi dau ra gan nhan 'Khong phai khuyen "
                 "nghi dau tu'. Khong goi API AI ben ngoai luc chay."),
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        json.dump(weights, f, indent=2, ensure_ascii=False)
    print(f"da ghi trong so: {out}")


if __name__ == "__main__":
    main()
