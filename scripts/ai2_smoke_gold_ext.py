#!/usr/bin/env python3
"""Smoke test bo fold vang MO RONG 4,6 nam — Vong cai thien AI 2, Buoc A-vang-ext.

Kiem tra (khong sua du lieu, khong tai them):
  1. get_gold_folds() van tra 22 fold 2 nam, hash + ranh gioi fold 0/21
     khong doi; get_folds() van tra 22 fold BTC/ETH khong doi.
  2. get_gold_folds_ext() tra 56 fold; ranh gioi lien tuc buoc 4 tuan,
     held-out khong trung lap; fold 0 va fold 55 cho dung so mau nhu
     manifest; train/val/held-out khong giao nhau trong moi fold.
  3. Mask hoat dong tren phan mo rong: mau cat qua lo nghi ngay
     2022-04-05 bi gold_gap_mask loai; mau o vung sach 2023 hop le;
     mau Sat 07/02/2026 cham nen filler cuoi tuan (chi mask lich bat
     duoc, mask lo hong khong bat); mau cat qua lo weekend Giang sinh
     2023 bi loai.
  4. Che do held-out: trung vi ATR% rieng cua bo mo rong = 0,0267
     (khac 0,0318 cua bo 2 nam) — dung classify_regime_gold voi median
     cua bo mo rong.

Cach chay (tu repo root):
    python3 scripts/ai2_smoke_gold_ext.py
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402

WEEK_MS = 7 * 24 * 60 * 60 * 1000
GOLD_FOLDS_SHA256 = ("d00ff2f0e114492d789dbe5fd2852cbf38530333b5ad1846cd3bc20e6bba0a8c")
FOLDS_SHA256 = ("64f364267c959235afe49de811d1856e97b4ae0052eece029566dbf632fc7e7b")

PASS = []


def check(name, ok, detail=""):
    PASS.append(bool(ok))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))
    return ok


def _sha(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True).encode()).hexdigest()


def main():
    m = C.load_manifest()

    # --- 1. Bo cu khong doi ----------------------------------------------
    folds = C.get_folds(m)
    check("get_folds() = 22 fold BTC/ETH", len(folds) == 22, f"n={len(folds)}")
    check("folds BTC/ETH hash khong doi", _sha(folds) == FOLDS_SHA256)
    gf = C.get_gold_folds(m)
    check("get_gold_folds() = 22 fold vang 2 nam", len(gf) == 22, f"n={len(gf)}")
    check("gold_folds hash khong doi", _sha(m["gold_folds"]) == GOLD_FOLDS_SHA256)
    check("gold fold 0 ran gioi cu",
          gf[0]["train_start_utc"] == "2024-11-08T01:13:00Z"
          and gf[0]["fold_end_utc"] == "2025-03-28T01:13:00Z")
    check("gold fold 21 ran gioi cu",
          gf[21]["heldout_start_utc"] == "2026-10-09T01:13:00Z"
          and gf[21]["fold_end_utc"] == "2026-11-06T01:13:00Z")
    check("gold fold 0 mau cu",
          gf[0]["samples_base_H5"]["XAUUSD"] == {"fold": 0, "train": 75481,
                                                 "val": 26213, "heldout": 26429})
    check("gold fold 21 mau cu",
          gf[21]["samples_base_H5"]["XAUUSD"] == {"fold": 21, "train": 85409,
                                                  "val": 28559, "heldout": 28559})

    # --- 2. Bo mo rong -----------------------------------------------------
    gfe = C.get_gold_folds_ext(m)
    check("get_gold_folds_ext() = 56 fold", len(gfe) == 56, f"n={len(gfe)}")
    fd = m["gold_folds_ext"]["fold_definition"]
    check("moc neo mo rong 2022-04-05 03:11 UTC",
          gfe[0]["train_start_utc"] == "2022-04-05T03:11:00Z",
          gfe[0]["train_start_utc"])
    check("fold cuoi ket thuc 2026-11-10 03:11 UTC",
          gfe[-1]["fold_end_utc"] == "2026-11-10T03:11:00Z",
          gfe[-1]["fold_end_utc"])
    contig = all(gfe[k + 1]["train_start_ts"] - gfe[k]["train_start_ts"]
                 == 4 * WEEK_MS for k in range(55))
    check("ranh gioi lien tuc buoc 4 tuan", contig)
    held_no_overlap = all(gfe[k + 1]["heldout_start_ts"] >= gfe[k]["fold_end_ts"]
                          for k in range(55))
    check("held-out khong trung lap giua cac fold", held_no_overlap)
    check("tong tuan held-out khong trung lap = 224",
          fd["heldout_total_weeks_non_overlapping"] == 224)
    check("trung vi ATR% bo mo rong = 0,0267",
          fd["atr_pct_median_heldout_XAUUSD_ext"] == 0.0267
          and m["regime_rule"]["atr_pct_median_heldout"]["XAUUSD_EXT"] == 0.0267)
    check("trung vi ATR% bo 2 nam van 0,0318",
          m["regime_rule"]["atr_pct_median_heldout"]["XAUUSD"] == 0.0318)

    # --- Dem mau fold dau/cuoi qua module --------------------------------
    candles = C.load_candles(C.GOLD_MULTIYEAR)
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    close = np.array([c["c"] for c in candles], dtype=float)
    check("file vang mo rong 1.830.000 nen", len(candles) == 1830000,
          f"n={len(candles)}")
    X, y, idx, atr = C.build_features_labels(candles, horizon=5,
                                             extended=False, first_idx=54)
    valid = C.gold_validity_mask(candles, idx, 5, 54)
    for k, expect in ((0, (76888, 26258, 26348)),
                      (55, (85409, 28559, 28559))):
        tr, va, te = C.gold_fold_sample_masks(idx, ts, gfe[k], 5, valid)
        got = (int(tr.sum()), int(va.sum()), int(te.sum()))
        check(f"fold ext {k} mau tr/va/te nhu manifest", got == expect,
              f"{got} vs {expect}")
        man = gfe[k]["samples_base_H5"]["XAUUSD"]
        check(f"fold ext {k} manifest khop", (man["train"], man["val"],
                                              man["heldout"]) == expect)
        check(f"fold ext {k} train/val/held-out khong giao nhau",
              not (np.any(tr & va) or np.any(tr & te) or np.any(va & te)))
        # Loai tru: tong mau ung vien - mau hop le = tong loai trong manifest.
        tr0, va0, te0 = C.gold_fold_sample_masks(idx, ts, gfe[k], 5, None)
        for name, a, b, key in (("train", tr0, tr, "train"),
                                ("val", va0, va, "val"),
                                ("heldout", te0, te, "heldout")):
            excl = int(a.sum()) - int(b.sum())
            check(f"fold ext {k} {name}: loai = manifest",
                  excl == gfe[k]["excluded_base_H5"]["XAUUSD"][key]["total"],
                  f"{excl}")

    # --- 3. Mask tren phan mo rong -----------------------------------------
    def idx_of(iso):
        from datetime import datetime, timezone
        t = int(datetime.strptime(iso, "%Y-%m-%dT%H:%M:%SZ")
                .replace(tzinfo=timezone.utc).timestamp() * 1000)
        j = int(np.searchsorted(ts, t))
        assert ts[j] == t, f"khong co nen tai {iso}"
        return j

    def sample_masks_at(iso):
        j = idx_of(iso)
        pos = int(np.searchsorted(idx, j))
        assert idx[pos] == j
        return (bool(C.gold_gap_mask(candles, idx[pos:pos + 1], 5, 54)[0]),
                bool(C.validity_mask(candles, idx[pos:pos + 1], 5, 54)[0]))

    # Lo nghi ngay dau tien cua file: lo sau nen 2022-04-05 20:58.
    gap_ok, wk_ok = sample_masks_at("2022-04-05T22:00:00Z")
    check("mau 2022-04-05 22:00 cat lo nghi ngay: gap mask loai",
          gap_ok is False, f"gap_ok={gap_ok}")
    # Vung sach giua tuan 2023.
    gap_ok, wk_ok = sample_masks_at("2023-06-14T12:00:00Z")
    check("mau 2023-06-14 12:00 hop le ca 2 mask",
          gap_ok is True and wk_ok is True, f"gap_ok={gap_ok}, wk_ok={wk_ok}")
    # Nen filler cuoi tuan Sat 07/02/2026 12:00: chi mask lich bat.
    gap_ok, wk_ok = sample_masks_at("2026-02-07T12:00:00Z")
    check("mau Sat 07/02/2026 12:00: gap mask OK, mask lich loai",
          gap_ok is True and wk_ok is False, f"gap_ok={gap_ok}, wk_ok={wk_ok}")
    # Lo weekend Giang sinh 2023: nen dau sau lo Mon 25/12/2023 23:01.
    gap_ok, wk_ok = sample_masks_at("2023-12-25T23:01:00Z")
    check("mau 2023-12-25 23:01 cat lo weekend Giang sinh: gap mask loai",
          gap_ok is False, f"gap_ok={gap_ok}")
    # Mau hop le gan cuoi file (trong fold 55).
    gap_ok, wk_ok = sample_masks_at("2026-11-09T12:00:00Z")
    check("mau 2026-11-09 12:00 hop le ca 2 mask",
          gap_ok is True and wk_ok is True, f"gap_ok={gap_ok}, wk_ok={wk_ok}")

    # --- 4. Che do held-out: tinh lai fold 0 bang median bo mo rong -----
    r0 = C.classify_regime_gold(close, atr, ts,
                                gfe[0]["heldout_start_ts"],
                                gfe[0]["fold_end_ts"], 0.0267)
    check("fold ext 0 regime tinh lai khop manifest",
          r0 == gfe[0]["regime"]["XAUUSD"], f"{r0}")

    # --- 5. Manifest: gold_gap_filled + file ext --------------------------
    gg = m["gold_gap_filled"]
    check("gold_gap_filled ghi 1.830.000 nen 4,6 nam",
          gg["gold_candles"] == 1830000
          and gg["gold_range_utc"].startswith("2022-04-05T03:11:00Z"))
    check("gold_gap_filled giu lai trang thai 2 nam cu",
          gg["previous_2y_state"]["gold_candles"] == 915000)
    check("files.XAUUSD_MULTIYEAR_EXT co du",
          m["files"]["XAUUSD_MULTIYEAR_EXT"]["candles"] == 1830000
          and m["files"]["XAUUSD_MULTIYEAR_EXT"]["gap_count"] == 7823)
    check("files.XAUUSD_MULTIYEAR (2 nam) giu nguyen",
          m["files"]["XAUUSD_MULTIYEAR"]["candles"] == 915000
          and m["files"]["XAUUSD_MULTIYEAR"]["gap_count"] == 6939)

    n_pass = sum(PASS)
    print(f"\n{n_pass}/{len(PASS)} PASS")
    sys.exit(0 if n_pass == len(PASS) else 1)


if __name__ == "__main__":
    main()
