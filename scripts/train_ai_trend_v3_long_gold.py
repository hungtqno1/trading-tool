#!/usr/bin/env python3
"""Phu luc VANG — Huong B2 (khung dai H1/H4) tren cac fold vang nhieu nam.

Chay DUNG phuong phap B2 (scripts/train_ai_trend_v3_long.py, bao cao
docs/ai-improvement-v2-long.md) tren 22 fold vang cua Buoc A-vang
(fixtures/ai2_manifest.json["gold_folds"]). KHONG sua bao cao B2 da chot.

KHAC BIET DUY NHAT so voi B2 BTC/ETH (bat buoc vi du lieu vang):
  - Fold vang neo theo TIMESTAMP (moc 2024-11-08 01:13 UTC), khong theo
    chi so luoi M1, vi file vang co 6.939 lo hong thoi gian that.
    Chia mau bang ai2_common.gold_fold_sample_masks() (t + H < ranh
    gioi, theo timestamp). Voi khung dai, horizon truyen vao la
    H*minutes (tong so phut) — cung quy tac, chi doi don vi.
  - Mask hop le theo TIMESTAMP (khong dung lookback dem nen):
    mau tai nen gop k chi hop le khi moi nen M1 trong cua so thoi gian
    [ts[k]-54*minutes, ts[k]+(H+1)*minutes) deu ton tai (du so phut,
    dung moc dau/cuoi) VA khong nen nao roi vao cua so dong cua
    Fri 22:00-Sun 22:00 UTC. Day la diem bat buoc rut ra tu smoke-test
    B2: loc weekend kieu dem nen (lookback 54 nen) KHONG mo rong duoc
    len H4 (0/218 mau vang H4 hop le). Mask nay dam bao cac nen gop
    trong [k-54, k+H] lien tuc ve thoi gian (bucket nao thieu nen M1
    cung dong nghia co lo hong -> bi loai).
    Voi M1-H5 dung thang ai2_common.gold_validity_mask() (da duoc
    smoke-test doi chieu so mau voi manifest).
  - Caveat giong B2: chi bao de quy (EMA/RSI/...) tinh tren toan bo
    chuoi nen gop nen gia tri tai k van chiu anh huong suy giam cua
    cac nen truoc cua so 55 nen — anh huong nho, ghi ro. Voi mau hop
    le, 55 nen gan nhat lien tuc ve thoi gian nen dac trung chu yeu
    dung.

Con lai Y HET B2: cung 6 cau hinh (M1-H5, H1-H1, H1-H4, H4-H1,
H1-H24, H4-H6), cung nguong ±0,5/±1,0 ATR (chon tren validation),
cung logreg (Adam full-batch, lr 0,05, L2 1e-3, seed 42, 300 epoch
nhu lan do cuoi cua B2 — co kiem chung hoi tu tu ~epoch 200),
cung ky luat (chia theo thoi gian, khong look-ahead, validation chon,
held-out moi fold do mot lan), cung thong ke (Delta ghep cap + CI 95%,
confusion, precision/recall, gop theo che do thi truong), cung tieu
chi dat (Delta >= +3 diem, CI 95% khong chua 0, >=4 tuan held-out).

Cach chay (tu repo root):
    python3 scripts/train_ai_trend_v3_long_gold.py
Ket qua JSON: docs/ai-improvement-v2-long-results-gold.json
Bao cao: docs/ai-improvement-v2-long-gold.md (viet tay tu JSON)

Chi doc CSV local (+ manifest). Khong goi API, khong key. Deterministic,
seed 42.
"""

import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402
from train_ai_trend_v3_long import (  # noqa: E402  (tai dung phuong phap B2)
    CONFIGS,
    THRESHOLDS_LONG,
    THRESHOLDS_M1,
    aggregate_closed,
    build_frame_features,
    closed_flags_m1,
    eval_metrics,
    fit_logreg_predict,
    fmt_ts,
    labels_from_ret,
    pooled,
)

SEED = 42
EPOCHS = 300  # nhu lan do cuoi cua B2 (hoi tu tu ~epoch 200, xem muc 2 bao cao B2)
L2 = 1e-3
MIN_MS = 60_000
LOOKBACK_BARS = 54


def gold_frame_validity(ts_m1, closed_m1, bar_ts, idx, minutes, horizon):
    """Mask hop le theo TIMESTAMP cho mau khung dai (xem docstring dau file).

    Cua so thoi gian cua mau tai nen gop k: [ts[k]-54*minutes,
    ts[k]+(H+1)*minutes). Hop le khi:
      (a) so nen M1 trong cua so dung (54+H+1)*minutes — tuc moi phut
          deu co nen, khong lo hong nao (bucket thieu nen cung bi bat
          vi thieu nen M1 trong cua so);
      (b) moc dau/cuoi khop dung (nen M1 dau tien = start, nen cuoi
          cung = end-1 phut) — cung (a) suy ra lien tuc tuyet doi;
      (c) khong nen M1 nao trong cua so roi vao cua so dong cua vang.
    Tra boolean mask cung do dai idx.
    """
    cs_closed = np.concatenate([[0], np.cumsum(closed_m1.astype(np.int64))])
    start = bar_ts[idx] - LOOKBACK_BARS * minutes * MIN_MS
    end = bar_ts[idx] + (horizon + 1) * minutes * MIN_MS
    i0 = np.searchsorted(ts_m1, start, side="left")
    i1 = np.searchsorted(ts_m1, end, side="left")
    expected = (LOOKBACK_BARS + horizon + 1) * minutes
    count_ok = (i1 - i0) == expected
    n_m1 = len(ts_m1)
    i0c = np.clip(i0, 0, n_m1 - 1)
    i1c = np.clip(i1 - 1, 0, n_m1 - 1)
    start_ok = ts_m1[i0c] == start
    end_ok = ts_m1[i1c] == (end - MIN_MS)
    closed_ok = (cs_closed[i1] - cs_closed[i0]) == 0
    return count_ok & start_ok & end_ok & closed_ok


def run_fold_gold(X, y, idx, ts_array, fold, horizon_minutes,
                  valid, epochs=EPOCHS, l2=L2, eval_val=True):
    """Fit train -> do val; fit lai train+val -> do test MOT LAN (y het B2).

    horizon_minutes: chan troi theo PHUT (M1: 5; khung dai: H*minutes).
    Tra (val_metrics | None, test_metrics | None, ranges, counts).
    counts = (n_train, n_val, n_test) theo mask hop le.
    """
    tr_m, va_m, te_m = C.gold_fold_sample_masks(idx, ts_array, fold,
                                                horizon_minutes, valid)
    tr, va, te = np.where(tr_m)[0], np.where(va_m)[0], np.where(te_m)[0]
    counts = (len(tr), len(va), len(te))
    if len(tr) == 0 or len(va) == 0 or len(te) == 0:
        return None, None, None, counts
    val_m = None
    if eval_val:
        pred_va = fit_logreg_predict(X[tr], y[tr], X[va], epochs=epochs, l2=l2)
        val_m = eval_metrics(y[va], pred_va)
    pred_te = fit_logreg_predict(X[np.concatenate([tr, va])], y[np.concatenate([tr, va])],
                                 X[te], epochs=epochs, l2=l2)
    test_m = eval_metrics(y[te], pred_te)
    ranges = {
        "train": (fmt_ts(int(ts_array[idx[tr[0]]])), fmt_ts(int(ts_array[idx[tr[-1]]]))),
        "val": (fmt_ts(int(ts_array[idx[va[0]]])), fmt_ts(int(ts_array[idx[va[-1]]]))),
        "test": (fmt_ts(int(ts_array[idx[te[0]]])), fmt_ts(int(ts_array[idx[te[-1]]]))),
    }
    return val_m, test_m, ranges, counts


def pooled_confusion(fold_rows):
    """Gop confusion matrix qua cac fold + P/R tung lop + phan bo lop."""
    cm = np.zeros((3, 3), dtype=int)
    for r in fold_rows:
        cm += np.array(r["confusion_matrix"], dtype=int)
    per_class = []
    for i in range(3):
        tp = int(cm[i, i])
        prec = tp / max(1, int(cm[:, i].sum()))
        rec = tp / max(1, int(cm[i, :].sum()))
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) > 0 else 0.0
        per_class.append({"class": ["up", "sideways", "down"][i],
                          "precision": round(prec, 4), "recall": round(rec, 4),
                          "f1": round(f1, 4), "support": int(cm[i, :].sum()),
                          "predicted": int(cm[:, i].sum())})
    n = int(cm.sum())
    acc = float(np.trace(cm) / n) if n else 0.0
    # Baseline gop theo 2 dinh nghia (ghi ca hai, khong tron lan):
    #  (a) weighted: trung binh co trong so theo n cua baseline tung fold
    #      — dinh nghia nhat quan voi Delta gop cua pooled();
    #  (b) pooled_counts: ty le lop that pho bien nhat trong tong mau gop.
    acc_w = sum(r["n"] * r["accuracy"] for r in fold_rows) / n if n else 0.0
    base_w = sum(r["n"] * r["baseline_majority"] for r in fold_rows) / n if n else 0.0
    base_pc = float(cm.sum(axis=1).max() / n) if n else 0.0
    return {"n": n, "accuracy": round(acc, 4),
            "accuracy_weighted": round(acc_w, 4),
            "baseline_majority_weighted": round(base_w, 4),
            "baseline_majority_pooled_counts": round(base_pc, 4),
            "confusion_matrix": cm.tolist(), "per_class": per_class,
            "true_counts": [int(v) for v in cm.sum(axis=1)],
            "pred_counts": [int(v) for v in cm.sum(axis=0)]}


def main():
    man = C.load_manifest()
    folds = C.get_gold_folds()
    data_path = REPO / "fixtures" / man["files"]["XAUUSD_MULTIYEAR"]["file"]
    candles = C.load_candles(data_path)
    ts_m1 = np.array([c["ts"] for c in candles], dtype=np.int64)
    n_m1 = len(candles)
    t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
    t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
    print(f"du lieu: {n_m1} nen M1 XAUUSD, {t0} -> {t1} UTC")
    print(f"gold folds: {len(folds)} fold, neo {folds[0]['train_start_utc']} "
          f"-> fold cuoi ket thuc {folds[-1]['fold_end_utc']}")
    closed_m1 = closed_flags_m1(candles)

    # --- Chuan bi frame (tinh 1 lan, dung cho moi fold) ---------------------
    agg_cache = {}
    frames = {}  # (minutes, horizon) -> (per_thr, ts_array, n_valid_total)
    for name, minutes, horizon, _note in CONFIGS:
        thresholds = THRESHOLDS_M1 if minutes == 1 else THRESHOLDS_LONG
        if minutes not in agg_cache:
            if minutes == 1:
                agg_cache[minutes] = (candles, closed_m1)
            else:
                agg_cache[minutes] = aggregate_closed(candles, minutes)
        _bars, _closed = agg_cache[minutes]
        X, idx, _closed2, bars, ret = build_frame_features(
            candles, minutes, horizon, bars=_bars, closed=_closed)
        ts_array = np.array([b["ts"] for b in bars], dtype=np.int64)
        if minutes == 1:
            valid = C.gold_validity_mask(candles, idx, horizon, LOOKBACK_BARS)
        else:
            valid = gold_frame_validity(ts_m1, closed_m1, ts_array, idx,
                                        minutes, horizon)
        print(f"  frame {name}: {len(bars)} nen gop, "
              f"{int(valid.sum())}/{len(idx)} mau hop le "
              f"(loai {int((~valid).sum())} cat lo hong/dong cua)")
        per_thr = {}
        for thr in thresholds:
            y = labels_from_ret(ret, thr)
            per_thr[thr] = (X[valid], y[valid], idx[valid])
        frames[(minutes, horizon)] = (per_thr, ts_array)

    results = {"symbol": "XAUUSD",
               "data_file": Path(data_path).name,
               "data_range_utc": [t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                  t1.strftime("%Y-%m-%dT%H:%M:%SZ")],
               "method": "B2-long (train_ai_trend_v3_long.py), ap dung tren "
                         "gold folds (timestamp) — xem docstring script",
               "seed": SEED, "epochs": EPOCHS, "l2": L2,
               "n_gold_folds": len(folds),
               "heldout_total_weeks_non_overlapping": 88,
               "configs": {}}

    for name, minutes, horizon, note in CONFIGS:
        thresholds = THRESHOLDS_M1 if minutes == 1 else THRESHOLDS_LONG
        horizon_minutes = horizon * minutes
        per_thr, ts_array = frames[(minutes, horizon)]
        cfg_rows, val_rows = [], []
        chosen_by_fold = []
        for fold in folds:
            regime = fold.get("regime", {}).get("XAUUSD", {}).get("label")
            fname = f"F{fold['id']}"
            # 1) Chon nguong tren VALIDATION (moi nguong: fit train).
            best = None
            for thr in thresholds:
                X, y, idx = per_thr[thr]
                val_m, _t, _r, counts = run_fold_gold(
                    X, y, idx, ts_array, fold, horizon_minutes,
                    np.ones(len(idx), dtype=bool))
                if val_m is None:
                    print(f"[{name} | {fname} | thr=±{thr}] khong du mau "
                          f"(train/val/test={counts}) — bo qua")
                    continue
                val_rows.append({"fold": fname, "config": name,
                                 "threshold": thr, "regime": regime,
                                 "n_train": counts[0], "n_val": counts[1],
                                 "n_test": counts[2], **val_m})
                if best is None or val_m["delta"] > best[0]["delta"]:
                    best = (val_m, thr)
            if best is None:
                print(f"[{name} | {fname}] khong du mau — bo qua")
                continue
            val_m, thr = best
            # 2) Fit lai tren train+val, do test MOT LAN.
            X, y, idx = per_thr[thr]
            _v, test_m, ranges, counts = run_fold_gold(
                X, y, idx, ts_array, fold, horizon_minutes,
                np.ones(len(idx), dtype=bool), eval_val=False)
            row = {"fold": fname, "config": name, "threshold": thr,
                   "regime": regime, "val_delta_pp": val_m["delta_pp"],
                   "n_train": counts[0], "n_val": counts[1],
                   "ranges": ranges, **test_m}
            cfg_rows.append(row)
            chosen_by_fold.append(thr)
            print(f"[{name} | {fname} | thr=±{thr} | regime={regime}] "
                  f"train/val/test={counts[0]}/{counts[1]}/{counts[2]} "
                  f"test {ranges['test'][0]}->{ranges['test'][1]} "
                  f"n={test_m['n']} acc={test_m['accuracy']:.4f} "
                  f"base={test_m['baseline_majority']:.4f} "
                  f"({test_m['majority_class']}) "
                  f"Delta={test_m['delta_pp']:+.2f}pp "
                  f"CI95=[{test_m['delta_ci95_pp'][0]:+.2f}, "
                  f"{test_m['delta_ci95_pp'][1]:+.2f}] "
                  f"pred_sideways={test_m['pred_counts'][1]}/"
                  f"{test_m['n']} (val Delta={val_m['delta_pp']:+.2f}pp)")
        if cfg_rows:
            pool = pooled(cfg_rows)
            # Gop theo che do thi truong.
            by_regime = {}
            if any(r.get("regime") for r in cfg_rows):
                groups = {}
                for r in cfg_rows:
                    groups.setdefault(r.get("regime"), []).append(r)
                by_regime = {k: pooled(v) for k, v in groups.items()}
            # Doi chieu so mau held-out M1-H5 voi manifest (Buoc A-vang).
            manifest_check = None
            if minutes == 1:
                manifest_check = {
                    r["fold"]: {"measured_heldout_n": r["n"],
                                "manifest_heldout_n":
                                    folds[int(r["fold"][1:])]["samples_base_H5"]["XAUUSD"]["heldout"],
                                "match": r["n"] == folds[int(r["fold"][1:])]["samples_base_H5"]["XAUUSD"]["heldout"]}
                    for r in cfg_rows}
                mism = [k for k, v in manifest_check.items() if not v["match"]]
                print(f"[{name}] doi chieu manifest M1-H5 held-out: "
                      f"{len(manifest_check) - len(mism)}/{len(manifest_check)} fold khop"
                      + (f" — KHOP SAI: {mism}" if mism else ""))
            print(f"[{name}] TONG HOP: n={pool['n_total']} "
                  f"Delta={pool['delta_pp']:+.2f}pp "
                  f"CI95=[{pool['delta_ci95_pp'][0]:+.2f}, "
                  f"{pool['delta_ci95_pp'][1]:+.2f}] "
                  f"CI loai 0: {pool['ci_excludes_zero']} | "
                  f"fold Delta>0: {pool['folds_delta_positive']}/{pool['n_folds']} | "
                  f"nguong chon: {chosen_by_fold}")
            for rg, p in by_regime.items():
                print(f"[{name}]   che do '{rg}': n={p['n_total']} "
                      f"Delta={p['delta_pp']:+.2f}pp "
                      f"CI95=[{p['delta_ci95_pp'][0]:+.2f}, "
                      f"{p['delta_ci95_pp'][1]:+.2f}] "
                      f"({p['n_folds']} fold)")
            results["configs"][name] = {
                "minutes_per_bar": minutes, "horizon_bars": horizon,
                "horizon_minutes": horizon_minutes,
                "note": note, "thresholds_tried": list(thresholds),
                "folds": cfg_rows, "pooled": pool,
                "pooled_confusion": pooled_confusion(cfg_rows),
                "pooled_by_regime": by_regime,
                "validation_by_threshold": val_rows,
                "manifest_heldout_check": manifest_check}
        else:
            results["configs"][name] = {"note": note, "folds": [],
                                        "pooled": None}

    # --- Cong poly2/cay: CHI neu logreg co Delta val duong (gop), nhu B2 ---
    print("\n-- cong extra-models (nhu B2): kiem tra Delta val gop --")
    gate = {}
    for name, minutes, horizon, _note in CONFIGS:
        if minutes == 1:
            continue
        cfg = results["configs"].get(name)
        if not cfg or not cfg.get("validation_by_threshold"):
            continue
        val_rows = cfg["validation_by_threshold"]
        tot_n = sum(r["n"] for r in val_rows)
        val_delta = sum(r["n"] * r["delta"] for r in val_rows) / tot_n
        gate[name] = round(val_delta * 100, 2)
        print(f"[{name}] Delta val gop (moi nguong, moi fold): "
              f"{val_delta * 100:+.2f}pp -> "
              f"{'MO poly2/cay' if val_delta > 0 else 'KHONG mo (logreg khong co tin hieu Delta duong tren val)'}")
    results["extra_models_gate"] = gate

    # --- Ket luan dat/khong dat ---------------------------------------------
    print("\nTong held-out: 88 tuan, 22 fold khong trung lap")
    verdicts = {}
    for name in ("H1-H1", "H1-H4", "H4-H1"):
        cfg = results["configs"].get(name)
        if not cfg or not cfg.get("pooled"):
            continue
        p = cfg["pooled"]
        ok = (p["delta_pp"] >= 3.0 and p["ci_excludes_zero"])
        verdicts[name] = ok
        print(f"[{name}] {'DAT' if ok else 'KHONG DAT'}: "
              f"Delta={p['delta_pp']:+.2f}pp CI95={p['delta_ci95_pp']} "
              f"(tieu chi: Delta>=+3pp, CI khong chua 0, >=28 ngay held-out)")
    results["verdicts_long_configs"] = verdicts

    out = REPO / "docs" / "ai-improvement-v2-long-results-gold.json"
    with out.open("w") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nda ket qua JSON: {out}")


if __name__ == "__main__":
    main()
