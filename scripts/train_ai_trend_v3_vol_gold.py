#!/usr/bin/env python3
"""Huong B3 — Vong cai thien AI 2: PHU LUC VANG (XAUUSD nhieu nam).

Tai dung NGUYEN VEN phuong phap B3 (scripts/train_ai_trend_v3_vol.py):
cung dinh nghia nhan (bien dong / dao chieu / bien do), cung 22 dac
trung, cung logistic numpy (Adam lr=0,05, L2=1e-3, seed 42), cung ky
luat (chon cau hinh tren validation, held-out moi fold do mot lan,
guard suy bien nhan val ngoai [5%, 95%], epoch 150 — da kiem chung
tuong duong 1500 epoch o B3 muc 4). Chi thay phan load fold/mask:

  - Fold: 22 gold fold cua fixtures/ai2_manifest.json
    (get_gold_folds — ranh gioi TIMESTAMP, neo 2024-11-08 01:13 UTC).
  - Mask: gold_validity_mask() (lo hong timestamp that + cua so dong
    cua Fri 22:00-Sun 22:00 UTC) + gold_fold_sample_masks() (chia theo
    timestamp, khong theo chi so luoi M1).
  - Regime held-out lay tu manifest (fold["regime"]["XAUUSD"]).

LUU Y KY THUAT: ai2_common.gold_gap_mask() khong kep hi ve n nen
idx+60 >= n se tran chi so. Universe mau duoc cat ve idx+60 < n
(~60 mau cuoi file, deu nam ngoai fold 21 ket thuc 2026-11-06) truoc
khi dung mask — khong anh huong fold nao.

KHONG sua docs/ai-improvement-v2-vol.md hay JSON B3 da chot. Ket qua
ghi vao docs/ai-improvement-v2-vol-gold-manifest.json (mac dinh).

Cach chay (tu repo root):
    python3 scripts/train_ai_trend_v3_vol_gold.py --epochs 150 \
        --out docs/ai-improvement-v2-vol-gold-manifest.json
"""

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402
import train_ai_trend_v3_vol as V  # noqa: E402

SYMBOL = "XAUUSD"
GOLD_CSV = REPO / "fixtures" / "xauusd_m1_multiyear.csv"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=150,
                    help="so epoch logistic (B3: 150, da kiem chung = 1500)")
    ap.add_argument("--fold-limit", type=int, default=None)
    ap.add_argument("--tasks", default="vol,reversal,range")
    ap.add_argument("--out", default="docs/ai-improvement-v2-vol-gold-manifest.json")
    args = ap.parse_args()

    tasks = [t.strip() for t in args.tasks.split(",") if t.strip()]
    manifest = C.load_manifest()
    folds = C.get_gold_folds(manifest)
    if args.fold_limit:
        folds = folds[:args.fold_limit]
    print(f"GOLD FOLDS: {len(folds)} fold "
          f"(train {manifest['gold_folds']['fold_definition']['train_weeks']} tuan + "
          f"val {manifest['gold_folds']['fold_definition']['val_weeks']} tuan + "
          f"held-out {manifest['gold_folds']['fold_definition']['heldout_weeks']} tuan, "
          f"buoc {manifest['gold_folds']['fold_definition']['step_weeks']} tuan) — "
          f"tong held-out khong trung lap: "
          f"{manifest['gold_folds']['fold_definition']['heldout_total_weeks_non_overlapping']} tuan")

    candles = C.load_candles(GOLD_CSV)
    print(f"du lieu: {len(candles)} nen M1 {SYMBOL} — file {GOLD_CSV.name}")
    X, idx, atr, close = V.build_X(candles, SYMBOL)
    # Xem docstring: cat universe mau ve idx+60 < n (gold_gap_mask khong kep hi).
    keep = idx + 60 < len(candles)
    print(f"mau features: {len(idx)} -> {int(keep.sum())} sau khi cat idx+60>=n "
          f"({int((~keep).sum())} mau cuoi file, ngoai moi fold)")
    X, idx = X[keep], idx[keep]
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)

    # Cache mask theo H MỘT LẦN (gold_validity_mask tinh lai mang dong cua
    # 915k nen moi lan goi — ket qua giong het, chi tiet kiem thoi gian).
    VALID = {h: C.gold_validity_mask(candles, idx, h, lookback=V.LOOKBACK)
             for h in (5, 60)}

    def masks_for_fold(fold, horizon, _idx=idx, _candles=candles, _ts=ts):
        return C.gold_fold_sample_masks(_idx, _ts, fold, horizon,
                                        valid=VALID[horizon])

    def valid_fn(h, _idx=idx, _candles=candles):
        return VALID[h]

    def annotate(results, folds_used):
        for f in results["folds"]:
            fold = folds_used[f["fold"]]
            f["regime"] = fold["regime"]["XAUUSD"]["label"]
            f["heldout_start_utc"] = fold["heldout_start_utc"]
            f["heldout_end_utc"] = fold["fold_end_utc"]
        return results

    all_results = {"mode": "manifest-gold", "symbol": SYMBOL,
                   "method": "B3 (train_ai_trend_v3_vol.py), chi thay fold/mask sang vang",
                   "epochs": args.epochs, "tasks": {}}

    if "vol" in tasks or "range" in tasks:
        print(f"\n=== BAI VOL + RANGE — {SYMBOL} (gold manifest, chung fit) ===")
        vr = V.run_vol_range_task(X, close, atr, idx, candles,
                                  SYMBOL, folds, args.epochs, masks_for_fold)
        for t in ("vol", "range"):
            if t in tasks:
                all_results["tasks"][t] = annotate(vr[t], folds)
    if "reversal" in tasks:
        print(f"\n=== BAI REVERSAL — {SYMBOL} (gold manifest) ===")
        res = V.run_task("reversal", V.REV_CONFIGS, X, close, atr, idx,
                         valid_fn, candles, SYMBOL, folds, args.epochs,
                         masks_for_fold)
        all_results["tasks"]["reversal"] = annotate(res, folds)

    out = Path(args.out)
    with out.open("w") as f:
        json.dump(all_results, f, indent=2, ensure_ascii=False)
    print(f"\nda ghi ket qua JSON: {out}")
    print("\nHOAN TAT. Nhac lai: tieu chi dat nhu B3 — accuracy >= 80% KEM "
          "Delta >= +3 diem, CI 95% cua Delta khong chua 0, >= 4 tuan "
          "held-out khong trung lap. Accuracy cao nhung Delta ~= 0 => KHONG dat.")


if __name__ == "__main__":
    main()
