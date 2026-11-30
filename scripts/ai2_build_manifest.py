#!/usr/bin/env python3
"""Xay manifest walk-forward dung chung — Vong cai thien AI 2, Buoc A.

Doc fixtures/btcusdt_m1_2y.csv, fixtures/ethusdt_m1_2y.csv,
fixtures/xauusd_m1_45d.csv; kiem tra lien tuc + dong bang gia; dinh
nghia fold; phan loai che do thi truong tung held-out; ghi
fixtures/ai2_manifest.json.

Dinh nghia fold (chung cho ca vong, neo theo luoi M1 bat dau
2024-11-30 00:00 UTC):
  - Moi fold = 12 tuan train + 4 tuan validation + 4 tuan held-out,
    buoc nhay 4 tuan (rolling, khong mo rong).
  - Fold k (k = 0..21): train bat dau tai tuan 4k, val tai tuan 4k+12,
    held-out tai tuan 4k+16, fold ket thuc tai tuan 4k+20.
  - 22 fold, held-out khong trung lap, tong 88 tuan held-out.
  - 2 ngay cuoi du lieu (28-29/11/2026) nam ngoai fold cuoi, khong dung.

Che do thi truong held-out: xem ai2_common.classify_regime
(dua tren do doc EMA55 theo don vi ATR + ATR% so voi trung vi).

Vang: chi co 45 ngay nen KHONG co fold; manifest ghi thong ke file
vang + so mau bi loai boi validity mask (cua so dong cua
Fri 22:00-Sun 22:00 UTC) de B1/B2/B3 biet gioi han.

Cach chay (tu repo root):
    python3 scripts/ai2_build_manifest.py
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
sys.path.insert(0, str(REPO / "fixtures" / "reference"))
import ai2_common as C  # noqa: E402
import reference as ref  # noqa: E402

WEEK_MIN = 7 * 24 * 60
TRAIN_W, VAL_W, HELD_W, STEP_W = 12, 4, 4, 4
DATA_START = datetime(2024, 11, 30, 0, 0, tzinfo=timezone.utc)


def _arr(d):
    return np.array([v if v is not None else np.nan for v in d], dtype=float)


def file_stats(path, symbol, is_gold=False):
    candles = C.load_candles(path)
    n = len(candles)
    t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
    t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
    gaps = C.check_continuity(candles)
    frozen = C.check_frozen_runs(candles, min_minutes=60)
    stats = {
        "file": Path(path).name,
        "symbol": symbol,
        "candles": n,
        "start_utc": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "end_utc": t1.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "gaps": gaps,
        "gap_count": len(gaps),
        "frozen_runs_ge_60min": frozen,
    }
    if is_gold:
        # Mau hop le theo quy tac v2 (bo co ban H=5, lookback=54).
        X, y, idx, _ = C.build_features_labels(candles, horizon=5,
                                               extended=False, first_idx=54)
        valid = C.validity_mask(candles, idx, 5, 54)
        stats["gold_valid_samples_base_H5"] = int(valid.sum())
        stats["gold_excluded_samples_base_H5"] = int((~valid).sum())
        stats["gold_exclusion_rule"] = (
            "loai mau co bat ky nen nao trong [t-54, t+5] roi vao "
            "Fri 22:00-Sun 22:00 UTC (cua so dong cua vang)")
        X2, y2, idx2, _ = C.build_features_labels(
            candles, horizon=5, extended=True, first_idx=224)
        valid2 = C.validity_mask(candles, idx2, 5, 224)
        stats["gold_valid_samples_extended_H5"] = int(valid2.sum())
        stats["gold_excluded_samples_extended_H5"] = int((~valid2).sum())
    return candles, stats


def main():
    btc, btc_stats = file_stats(C.BTC_2Y, "BTCUSDT")
    eth, eth_stats = file_stats(C.ETH_2Y, "ETHUSDT")
    gold, gold_stats = file_stats(C.GOLD_45D, "XAUUSD", is_gold=True)

    # Luoi M1 chung: ca hai file phai bat dau cung moc va lien tuc.
    start_ts = int(DATA_START.timestamp() * 1000)
    assert btc[0]["ts"] == start_ts, f"BTC bat dau {btc[0]['ts']}, ky vong {start_ts}"
    assert eth[0]["ts"] == start_ts, f"ETH bat dau {eth[0]['ts']}, ky vong {start_ts}"
    assert not btc_stats["gaps"] and not eth_stats["gaps"], \
        "BTC/ETH co gap — khong duoc dinh nghia fold tren luoi thieu nen"
    assert len(btc) == len(eth), "BTC/ETH khac so nen — luoi khong chung"

    total_weeks = (len(btc) // WEEK_MIN)
    n_folds = (total_weeks - (TRAIN_W + VAL_W + HELD_W)) // STEP_W + 1
    print(f"tong {len(btc)} nen = {total_weeks} tuan tron; so fold: {n_folds}")

    # EMA55 + ATR14 cho phan loai che do (tinh 1 lan moi symbol).
    regimes = {}
    for name, candles in (("BTCUSDT", btc), ("ETHUSDT", eth)):
        close = np.array([c["c"] for c in candles], dtype=float)
        ema55 = _arr(ref.calc_ema_cloud(candles)["slow"])
        atr = _arr(ref.calc_atr(candles)["value"])
        # Trung vi ATR% cua cac held-out (tinh truoc de phan loai bien dong).
        atr_pcts = []
        for k in range(n_folds):
            hs = (k * STEP_W + TRAIN_W + VAL_W) * WEEK_MIN
            he = hs + HELD_W * WEEK_MIN
            atr_pcts.append(float(np.nanmean(atr[hs:he]) / np.nanmean(close[hs:he]) * 100))
        med = float(np.median(atr_pcts))
        regimes[name] = {"ema55": ema55, "atr": atr, "close": close,
                         "atr_pct_median_heldout": med, "atr_pcts": atr_pcts}

    folds = []
    for k in range(n_folds):
        w0 = k * STEP_W
        tr_s = w0 * WEEK_MIN
        va_s = (w0 + TRAIN_W) * WEEK_MIN
        he_s = (w0 + TRAIN_W + VAL_W) * WEEK_MIN
        fe = (w0 + TRAIN_W + VAL_W + HELD_W) * WEEK_MIN
        dt = lambda i: (DATA_START + timedelta(minutes=i)).strftime("%Y-%m-%dT%H:%M:%SZ")
        fold = {
            "id": k,
            "train_start_idx": tr_s, "train_start_utc": dt(tr_s),
            "val_start_idx": va_s, "val_start_utc": dt(va_s),
            "heldout_start_idx": he_s, "heldout_start_utc": dt(he_s),
            "fold_end_idx": fe, "fold_end_utc": dt(fe),
            "train_weeks": TRAIN_W, "val_weeks": VAL_W, "heldout_weeks": HELD_W,
            "heldout_candles": HELD_W * WEEK_MIN,
            "regime": {},
        }
        for name in ("BTCUSDT", "ETHUSDT"):
            r = regimes[name]
            fold["regime"][name] = C.classify_regime(
                r["close"], r["atr"], he_s, fe,
                r["atr_pct_median_heldout"])
        folds.append(fold)

    # Dem mau hop le moi fold (bo co ban, H=5) de B1/B2/B3 biet co du
    # mau (kiem R7: held-out can n >= 100 mau duoc du bao).
    for sym, candles in (("BTCUSDT", btc), ("ETHUSDT", eth)):
        X, y, idx, _ = C.build_features_labels(candles, horizon=5,
                                               extended=False, first_idx=54)
        counts = []
        for f in folds:
            tr, va, te = C.fold_sample_masks(idx, f, horizon=5, lookback=54)
            counts.append({"fold": f["id"], "train": int(tr.sum()),
                           "val": int(va.sum()), "heldout": int(te.sum())})
        if sym == "BTCUSDT":
            btc_counts = counts
        else:
            eth_counts = counts
    for f, bc, ec in zip(folds, btc_counts, eth_counts):
        f["samples_base_H5"] = {"BTCUSDT": bc, "ETHUSDT": ec}

    manifest = {
        "version": "ai2-v1",
        "created_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "created_by": "Buoc A (Du lieu) — Vong cai thien AI 2",
        "data_start_utc": DATA_START.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "grid": "M1 lien tuc, moi nen cach nhau 60.000 ms, moc 2024-11-30 00:00 UTC",
        "files": {"BTCUSDT": btc_stats, "ETHUSDT": eth_stats, "XAUUSD": gold_stats},
        "fold_definition": {
            "type": "rolling walk-forward",
            "train_weeks": TRAIN_W, "val_weeks": VAL_W, "heldout_weeks": HELD_W,
            "step_weeks": STEP_W,
            "n_folds": n_folds,
            "heldout_total_weeks_non_overlapping": n_folds * HELD_W,
            "note": ("2 ngay cuoi du lieu (28-29/11/2026) nam ngoai fold "
                     "cuoi (ket thuc 2026-11-28 00:00 UTC), khong dung. "
                     "Vang khong co fold (chi 45 ngay)."),
        },
        "regime_rule": {
            "trend_z": ("ret = ln(close_cuoi/close_dau) tren held-out; "
                        "sigma_d = do lech chuan loi nhuan log ngay; "
                        "z = ret / (sigma_d*sqrt(28 ngay)); |z|>=2 xu huong "
                        "manh, 1<=|z|<2 xu huong, |z|<1 di ngang (dau = chieu)"),
            "volatility": ("atr_pct = ATR_tb/close_tb*100; 'cao' neu > trung vi "
                           "atr_pct cac held-out cung symbol"),
            "note": ("Do doc EMA55/ATR khong dung cho cua so 4 tuan: EMA55 "
                     "dich hang tram ATR/4 tuan nen moi doan deu 'manh'. "
                     "Xem docstring ai2_common.classify_regime."),
            "atr_pct_median_heldout": {
                "BTCUSDT": round(regimes["BTCUSDT"]["atr_pct_median_heldout"], 4),
                "ETHUSDT": round(regimes["ETHUSDT"]["atr_pct_median_heldout"], 4)},
        },
        "folds": folds,
        "gold_gap": {
            "statement": ("KHONG co du lieu vang M1 nhieu nam. File vang duy "
                          "nhat: fixtures/xauusd_m1_45d.csv (45 ngay, "
                          "15/10-29/11/2026, Twelve Data). Khong co nguon "
                          "mien phi khong can API key cho vang M1 dai han; "
                          "can goi Twelve Data Pro hoac nguon tra phi khac — "
                          "nhu cau phia nguoi dung, khong phai loi vong nay."),
            "gold_file": gold_stats["file"],
            "gold_candles": gold_stats["candles"],
            "gold_range_utc": f"{gold_stats['start_utc']} -> {gold_stats['end_utc']}",
        },
        "usage": ("from scripts.ai2_common import load_candles, get_folds, "
                  "build_features_labels, fold_sample_masks — xem docstring "
                  "ai2_common.py. Moi lua chon mo hinh chi tren validation; "
                  "held-out moi fold chi danh gia 1 lan cho cau hinh da chot."),
    }
    out = REPO / "fixtures" / "ai2_manifest.json"
    with out.open("w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print(f"da ghi manifest: {out} ({n_folds} fold)")
    for f in folds:
        rb, re_ = f["regime"]["BTCUSDT"], f["regime"]["ETHUSDT"]
        print(f"  fold {f['id']:2d} held-out {f['heldout_start_utc'][:10]} -> "
              f"{f['fold_end_utc'][:10]} | BTC {rb['label']} "
              f"(ret {rb['ret_pct']}%, z {rb['trend_z']}, ATR% {rb['atr_pct']}, bien dong {rb['volatility']}) "
              f"| ETH {re_['label']} (ret {re_['ret_pct']}%, z {re_['trend_z']}, ATR% {re_['atr_pct']}, "
              f"bien dong {re_['volatility']})")
    print(f"  vang: {gold_stats['candles']} nen, loai bo co ban H=5: "
          f"{gold_stats['gold_excluded_samples_base_H5']} mau; mo rong: "
          f"{gold_stats['gold_excluded_samples_extended_H5']} mau")


if __name__ == "__main__":
    main()
