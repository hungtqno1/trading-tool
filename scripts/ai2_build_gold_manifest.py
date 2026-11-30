#!/usr/bin/env python3
"""Xay fold walk-forward cho VANG NHIEU NAM + cap nhat manifest — Vong cai
thien AI 2, Buoc A-vang.

Doc fixtures/xauusd_m1_multiyear.csv (915.000 nen M1 XAU/USD,
08/11/2024 -> 30/11/2026, Twelve Data); dinh nghia fold walk-forward
theo DUNG giao thuc Buoc A (12 tuan train + 4 tuan val + 4 tuan
held-out, buoc nhay 4 tuan, rolling) nhung neo theo TIMESTAMP (moc =
nen dau tien 2024-11-08 01:13 UTC) vi file vang co lo hong thoi gian
that nen khong co luoi M1 chung nhu BTC/ETH.

Mau hop le (bo co ban H=5): gold_validity_mask() — loai mau co cua so
[t-54, t+5] cat qua bat ky lo hong nao >60s (theo timestamp that) HOAC
cham cua so dong cua Fri 22:00-Sun 22:00 UTC. So mau bi loai duoc tach
rieng theo ly do: chi-lo-hong / chi-filler-cuoi-tuan / ca-hai.
Khong noi suy, khong lap nen gia.

Che do thi truong held-out: cung quy tac z-score Buoc A
(ai2_common.classify_regime_gold — gia dong ngay lay theo timestamp
that, vi chi so [1439::1440] khong con la 1 ngay tren du lieu co lo).

Cap nhat fixtures/ai2_manifest.json: CHI THEM — files.XAUUSD_MULTIYEAR,
gold_folds, gold_gap_filled, regime_rule.atr_pct_median_heldout.XAUUSD.
KHONG sua "folds" (22 fold BTC/ETH), "fold_definition",
files.BTCUSDT/ETHUSDT/XAUUSD, "gold_gap" (ghi lich su Buoc A).

Can chay truoc: python3 scripts/ai2_verify_gold.py (sinh
fixtures/ai2_gold_multiyear_verification.json — thong ke lo hong).

Cach chay (tu repo root):
    python3 scripts/ai2_build_gold_manifest.py
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402

WEEK_MS = 7 * 24 * 60 * 60 * 1000
TRAIN_W, VAL_W, HELD_W, STEP_W = 12, 4, 4, 4
HORIZON = 5


def iso(ts_ms):
    return datetime.fromtimestamp(ts_ms / 1000, timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")


def main():
    ver_path = REPO / "fixtures" / "ai2_gold_multiyear_verification.json"
    if not ver_path.exists():
        print("THIEU file kiem chung: chay truoc "
              "python3 scripts/ai2_verify_gold.py")
        sys.exit(1)
    with ver_path.open() as f:
        ver = json.load(f)

    candles = C.load_candles(C.GOLD_MULTIYEAR)
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    close = np.array([c["c"] for c in candles], dtype=float)
    start_ts, last_ts = int(ts[0]), int(ts[-1])
    print(f"vang nhieu nam: {len(candles)} nen, "
          f"{iso(start_ts)} -> {iso(last_ts)}")

    # --- Fold: neo theo timestamp, moc = nen dau tien -------------------
    total_weeks = (last_ts - start_ts) / WEEK_MS
    n_folds = int((total_weeks - (TRAIN_W + VAL_W + HELD_W)) // STEP_W + 1)
    print(f"tong {total_weeks:.2f} tuan; so fold: {n_folds}")
    folds_meta = []
    for k in range(n_folds):
        w0 = k * STEP_W
        folds_meta.append({
            "id": k,
            "train_start_ts": start_ts + w0 * WEEK_MS,
            "val_start_ts": start_ts + (w0 + TRAIN_W) * WEEK_MS,
            "heldout_start_ts": start_ts + (w0 + TRAIN_W + VAL_W) * WEEK_MS,
            "fold_end_ts": start_ts + (w0 + TRAIN_W + VAL_W + HELD_W) * WEEK_MS,
        })
    assert folds_meta[-1]["fold_end_ts"] <= last_ts, \
        "fold cuoi vuot qua nen cuoi — kiem tra lai so fold"

    # --- Dac trung + mask (bo co ban H=5, lookback 54) ------------------
    print("tinh dac trung co ban H=5 (co the mat 1-3 phut)...", flush=True)
    X, y, idx, atr = C.build_features_labels(
        candles, horizon=HORIZON, extended=False, first_idx=54)
    print(f"  mau co ban: {len(idx)} (idx 54..{idx[-1]}); "
          f"X {X.shape}, huu han: {bool(np.isfinite(X).all())}", flush=True)
    gap_ok = C.gold_gap_mask(candles, idx, HORIZON, 54)
    wk_ok = C.validity_mask(candles, idx, HORIZON, 54)
    valid = gap_ok & wk_ok
    print(f"  hop le ca 2 mask: {int(valid.sum())} / {len(idx)}; "
          f"loai do lo hong (ke ca trung filler): {int((~gap_ok).sum())}; "
          f"loai do filler cuoi tuan (ke ca trung lo): {int((~wk_ok).sum())}; "
          f"loai do ca hai: {int(((~gap_ok) & (~wk_ok)).sum())}", flush=True)

    # --- Dac trung mo rong H=5 (chi thong ke toan file, nhu muc 45d) ----
    print("tinh dac trung mo rong H=5...", flush=True)
    X2, y2, idx2, _ = C.build_features_labels(
        candles, horizon=HORIZON, extended=True, first_idx=224)
    valid2 = C.gold_validity_mask(candles, idx2, HORIZON, 224)
    gap_ok2 = C.gold_gap_mask(candles, idx2, HORIZON, 224)
    wk_ok2 = C.validity_mask(candles, idx2, HORIZON, 224)
    print(f"  mau mo rong: {len(idx2)}; hop le: {int(valid2.sum())}; "
          f"loai do lo hong: {int((~gap_ok2).sum())}; "
          f"loai do filler: {int((~wk_ok2).sum())}", flush=True)

    # --- Che do thi truong tung held-out (z-score, timestamp that) ------
    atr_pcts = []
    for f in folds_meta:
        hs = int(np.searchsorted(ts, f["heldout_start_ts"]))
        he = int(np.searchsorted(ts, f["fold_end_ts"]))
        atr_pcts.append(float(np.nanmean(atr[hs:he])
                              / np.nanmean(close[hs:he]) * 100))
    med = float(np.median(atr_pcts))
    print(f"  trung vi atr_pct held-out vang: {med:.4f}")

    # --- Dem mau + loai tru tung fold ------------------------------------
    folds = []
    for f in folds_meta:
        k = f["id"]
        hs = int(np.searchsorted(ts, f["heldout_start_ts"]))
        he = int(np.searchsorted(ts, f["fold_end_ts"]))
        tr, va, te = C.gold_fold_sample_masks(idx, ts, f, HORIZON, valid)
        tr0, va0, te0 = C.gold_fold_sample_masks(idx, ts, f, HORIZON, None)

        def breakdown(mask_all, mask_valid):
            """Trong 1 tap (train/val/held-out): tach so mau bi loai
            theo ly do — chi-lo-hong / chi-filler / ca-hai."""
            excl = mask_all & (~mask_valid)
            gap_only = excl & (~gap_ok) & wk_ok
            wk_only = excl & gap_ok & (~wk_ok)
            both = excl & (~gap_ok) & (~wk_ok)
            return {"total": int(excl.sum()),
                    "gap_only": int(gap_only.sum()),
                    "weekend_filler_only": int(wk_only.sum()),
                    "both": int(both.sum())}

        # Mask ung vien (khong xet hop le) + mask hop le, theo tung tap.
        tr_all, va_all, te_all = tr0, va0, te0
        fold = {
            "id": k,
            "train_start_ts": f["train_start_ts"],
            "train_start_utc": iso(f["train_start_ts"]),
            "val_start_ts": f["val_start_ts"],
            "val_start_utc": iso(f["val_start_ts"]),
            "heldout_start_ts": f["heldout_start_ts"],
            "heldout_start_utc": iso(f["heldout_start_ts"]),
            "fold_end_ts": f["fold_end_ts"],
            "fold_end_utc": iso(f["fold_end_ts"]),
            "train_weeks": TRAIN_W, "val_weeks": VAL_W,
            "heldout_weeks": HELD_W,
            "heldout_candles": he - hs,
            "heldout_nominal_minutes": HELD_W * 7 * 24 * 60,
            "heldout_missing_candles": HELD_W * 7 * 24 * 60 - (he - hs),
            "regime": {"XAUUSD": C.classify_regime_gold(
                close, atr, ts, f["heldout_start_ts"], f["fold_end_ts"], med)},
            "samples_base_H5": {"XAUUSD": {
                "fold": k, "train": int(tr.sum()),
                "val": int(va.sum()), "heldout": int(te.sum())}},
            "excluded_base_H5": {"XAUUSD": {
                "train": breakdown(tr_all, tr),
                "val": breakdown(va_all, va),
                "heldout": breakdown(te_all, te)}},
        }
        folds.append(fold)
        r = fold["regime"]["XAUUSD"]
        print(f"  fold {k:2d} held-out {fold['heldout_start_utc'][:10]} -> "
              f"{fold['fold_end_utc'][:10]} | {r['label']} (ret {r['ret_pct']}%, "
              f"z {r['trend_z']}, ATR% {r['atr_pct']}, bien dong {r['volatility']}) "
              f"| mau tr/va/te {int(tr.sum())}/{int(va.sum())}/{int(te.sum())} "
              f"| loai held-out {fold['excluded_base_H5']['XAUUSD']['heldout']['total']}",
              flush=True)

    # --- Cap nhat manifest (CHI THEM) ------------------------------------
    manifest = C.load_manifest()
    assert len(manifest["folds"]) == 22, "22 fold BTC/ETH goc da thay doi!"
    assert "gold_folds" not in manifest, "gold_folds da ton tai — dung tay kiem tra"
    gaps = ver["gaps"]
    wk = ver["weekend"]
    manifest["files"]["XAUUSD_MULTIYEAR"] = {
        "file": "xauusd_m1_multiyear.csv",
        "symbol": "XAUUSD",
        "candles": len(candles),
        "start_utc": iso(start_ts),
        "end_utc": iso(last_ts),
        "source": ("Twelve Data M1 (tai 2026-11-30 qua "
                   "scripts/ai2_download_xauusd.py, 183 chunk, dung som do "
                   "mang timeout 3 lan lien tiep o trang 184 — khong phai "
                   "het du lieu/het credit; tai tiep duoc ve ~06/2020 neu "
                   "co key)"),
        "gap_count": gaps["gap_count"],
        "total_missing_candles": gaps["total_missing_candles"],
        "gaps_by_kind": gaps["by_kind"],
        "missing_candles_by_kind": gaps["missing_candles_by_kind"],
        "largest_gap": gaps["largest_gaps"][0],
        "last_gap_iso": gaps["last_gap_iso"],
        "weekend_filler_candles": wk["weekend_filler_candles_total"],
        "weekend_filler_candles_before_2026_10_15": wk["weekend_filler_candles_before_2026_10_15"],
        "frozen_runs_ge_60min": wk["frozen_runs_ge_60min"],
        "gold_valid_samples_base_H5": int(valid.sum()),
        "gold_excluded_samples_base_H5": int((~valid).sum()),
        "gold_excluded_gap_only_base_H5": int(((~gap_ok) & wk_ok).sum()),
        "gold_excluded_weekend_only_base_H5": int((gap_ok & (~wk_ok)).sum()),
        "gold_excluded_both_base_H5": int(((~gap_ok) & (~wk_ok)).sum()),
        "gold_exclusion_rule": (
            "loai mau co cua so [t-54, t+5] cat qua bat ky lo hong nao "
            ">60s (theo timestamp that) HOAC cham cua so dong cua "
            "Fri 22:00-Sun 22:00 UTC"),
        "gold_valid_samples_extended_H5": int(valid2.sum()),
        "gold_excluded_samples_extended_H5": int((~valid2).sum()),
        "gold_excluded_gap_only_extended_H5": int(((~gap_ok2) & wk_ok2).sum()),
        "gold_excluded_weekend_only_extended_H5": int((gap_ok2 & (~wk_ok2)).sum()),
        "gold_excluded_both_extended_H5": int(((~gap_ok2) & (~wk_ok2)).sum()),
        "verification_file": "fixtures/ai2_gold_multiyear_verification.json",
    }
    manifest["gold_folds"] = {
        "fold_definition": {
            "type": "rolling walk-forward",
            "train_weeks": TRAIN_W, "val_weeks": VAL_W,
            "heldout_weeks": HELD_W, "step_weeks": STEP_W,
            "n_folds": n_folds,
            "heldout_total_weeks_non_overlapping": n_folds * HELD_W,
            "anchor": ("moc thoi gian = nen dau tien cua file vang nhieu "
                       "nam (2024-11-08 01:13 UTC); ranh gioi fold la "
                       "TIMESTAMP (epoch ms), khong phai chi so luoi M1, "
                       "vi file co lo hong. Cung giao thuc Buoc A nhu "
                       "22 fold BTC/ETH."),
            "note": ("Fold cuoi ket thuc 2026-11-06 01:13 UTC; cac nen "
                     "24 ngay cuoi du lieu (06-30/11/2026) nam ngoai "
                     "fold cuoi, khong dung. Held-out moi fold thieu 1 "
                     "so nen so voi 40.320 phut danh nghia do lo hong "
                     "(xem heldout_missing_candles tung fold)."),
        },
        "folds": folds,
    }
    manifest["gold_gap_filled"] = {
        "statement": ("Khoang trong vang dai han cua Buoc A DA LAP (2 nam, "
                      "915.000 nen M1, 08/11/2024 -> 30/11/2026). Vang gio "
                      "co fold walk-forward rieng (xem gold_folds) va la DU "
                      "LIEU CHINH cho vang cua vong 2, thay cho file 45 ngay "
                      "(chi con dung de doi chieu)."),
        "gold_file": "xauusd_m1_multiyear.csv",
        "gold_candles": len(candles),
        "gold_range_utc": f"{iso(start_ts)} -> {iso(last_ts)}",
        "limitation": ("Chi 2 nam thay vi ~6,5 nam nhu du dinh (tai dung "
                       "som do mang timeout o trang 184/2026-11-30). Tai "
                       "tiep ve ~06/2020 duoc tu 183 chunk da luu "
                       "(fixtures/.ai2_chunks_xau/) neu nguoi dung gui lai "
                       "key Twelve Data — gia tri key KHONG luu o dau."),
        "gap_summary": ("6.939 lo hong that cua nguon (khong phai loi tai): "
                        "weekend 61, holiday 2, long_outage 1 "
                        "(14-17/04/2025, lo lon nhat 65,85 gio), "
                        "daily_break 94, scattered 6.781; tong 167.808 nen "
                        "thieu. Chi tiet: fixtures/ai2_gold_multiyear_"
                        "verification.json + docs/ai-improvement-v2-data.md "
                        "muc 5."),
    }
    manifest["regime_rule"]["atr_pct_median_heldout"]["XAUUSD"] = round(med, 4)
    manifest["updated_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest["updated_by"] = ("Buoc A-vang (Du lieu vang) — Vong cai thien "
                              "AI 2: them gold folds + thong ke lo hong")

    out = REPO / "fixtures" / "ai2_manifest.json"
    with out.open("w") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    total_held = sum(f["samples_base_H5"]["XAUUSD"]["heldout"] for f in folds)
    print(f"da ghi manifest: {out} ({n_folds} fold vang)")
    print(f"tong mau held-out vang (co ban H=5): {total_held}")


if __name__ == "__main__":
    main()
