#!/usr/bin/env python3
"""Smoke test bo fold vang DAY DU 6,6 nam, CUOI CUNG — Vong cai thien AI 2,
Buoc A-vang-full.

Kiem tra (khong sua du lieu, khong tai them):
  1. get_folds() van tra 22 fold BTC/ETH, get_gold_folds() van tra 22 fold
     vang 2 nam, get_gold_folds_ext() van tra 56 fold vang 4,6 nam —
     hash + ranh gioi + mau fold dau/cuoi khong doi.
  2. get_gold_folds_full() tra 82 fold; ranh gioi lien tuc buoc 4 tuan,
     held-out khong trung lap; fold 0 va fold 81 cho dung so mau nhu
     manifest; train/val/held-out khong giao nhau trong moi fold.
  3. Mask hoat dong tren phan mo rong moi 2020-2022: mau cat qua lo nghi
     ngay dau tien cua file 2020-04-06 bi gold_gap_mask loai; mau o vung
     sach 2021 hop le; mau cat qua lo weekend Giang sinh 2020 bi loai;
     mau Sat 07/02/2026 cham nen filler cuoi tuan (chi mask lich bat
     duoc, mask lo hong khong bat).
  4. Che do held-out: trung vi ATR% rieng cua bo day du = 0,0272
     (khac 0,0267 cua bo 4,6 nam va 0,0318 cua bo 2 nam) — dung
     classify_regime_gold voi median cua bo day du.
  5. Manifest: gold_gap_filled ghi 2.530.315 nen 6,6 nam + giu lai
     trang thai 4,6 nam (previous_4y6_state) va 2 nam long nhau;
     files.XAUUSD_MULTIYEAR_FULL co du; hai muc file cu khong doi.

Cach chay (tu repo root):
    python3 scripts/ai2_smoke_gold_full.py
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
GOLD_FOLDS_EXT_SHA256 = ("dfeb12e8683f76b002d3d011b66810b7604ee6fb26ea9f1bdee500d719d611af")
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
    gfe = C.get_gold_folds_ext(m)
    check("get_gold_folds_ext() = 56 fold vang 4,6 nam", len(gfe) == 56,
          f"n={len(gfe)}")
    check("gold_folds_ext hash khong doi",
          _sha(m["gold_folds_ext"]) == GOLD_FOLDS_EXT_SHA256)
    check("gold ext fold 0 ran gioi cu",
          gfe[0]["train_start_utc"] == "2022-04-05T03:11:00Z"
          and gfe[0]["fold_end_utc"] == "2022-08-23T03:11:00Z")
    check("gold ext fold 55 ran gioi cu",
          gfe[55]["heldout_start_utc"] == "2026-10-13T03:11:00Z"
          and gfe[55]["fold_end_utc"] == "2026-11-10T03:11:00Z")
    check("gold ext fold 0 mau cu",
          gfe[0]["samples_base_H5"]["XAUUSD"] == {"fold": 0, "train": 76888,
                                                  "val": 26258, "heldout": 26348})
    check("gold ext fold 55 mau cu",
          gfe[55]["samples_base_H5"]["XAUUSD"] == {"fold": 55, "train": 85409,
                                                   "val": 28559, "heldout": 28559})

    # --- 2. Bo day du ------------------------------------------------------
    gff = C.get_gold_folds_full(m)
    check("get_gold_folds_full() = 82 fold", len(gff) == 82, f"n={len(gff)}")
    fd = m["gold_folds_full"]["fold_definition"]
    check("moc neo day du 2020-04-06 06:40 UTC",
          gff[0]["train_start_utc"] == "2020-04-06T06:40:00Z",
          gff[0]["train_start_utc"])
    check("fold cuoi ket thuc 2026-11-09 06:40 UTC",
          gff[-1]["fold_end_utc"] == "2026-11-09T06:40:00Z",
          gff[-1]["fold_end_utc"])
    contig = all(gff[k + 1]["train_start_ts"] - gff[k]["train_start_ts"]
                 == 4 * WEEK_MS for k in range(81))
    check("ranh gioi lien tuc buoc 4 tuan", contig)
    held_no_overlap = all(gff[k + 1]["heldout_start_ts"] >= gff[k]["fold_end_ts"]
                          for k in range(81))
    check("held-out khong trung lap giua cac fold", held_no_overlap)
    check("tong tuan held-out khong trung lap = 328",
          fd["heldout_total_weeks_non_overlapping"] == 328)
    check("trung vi ATR% bo day du = 0,0272",
          fd["atr_pct_median_heldout_XAUUSD_full"] == 0.0272
          and m["regime_rule"]["atr_pct_median_heldout"]["XAUUSD_FULL"] == 0.0272)
    check("trung vi ATR% bo 4,6 nam van 0,0267",
          m["regime_rule"]["atr_pct_median_heldout"]["XAUUSD_EXT"] == 0.0267)
    check("trung vi ATR% bo 2 nam van 0,0318",
          m["regime_rule"]["atr_pct_median_heldout"]["XAUUSD"] == 0.0318)

    # --- Dem mau fold dau/cuoi qua module --------------------------------
    candles = C.load_candles(C.GOLD_MULTIYEAR)
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    close = np.array([c["c"] for c in candles], dtype=float)
    check("file vang day du 2.530.315 nen", len(candles) == 2530315,
          f"n={len(candles)}")
    X, y, idx, atr = C.build_features_labels(candles, horizon=5,
                                             extended=False, first_idx=54)
    valid = C.gold_validity_mask(candles, idx, 5, 54)
    for k, expect in ((0, (77032, 26104, 26169)),
                      (81, (85409, 28559, 28559))):
        tr, va, te = C.gold_fold_sample_masks(idx, ts, gff[k], 5, valid)
        got = (int(tr.sum()), int(va.sum()), int(te.sum()))
        check(f"fold full {k} mau tr/va/te nhu manifest", got == expect,
              f"{got} vs {expect}")
        man = gff[k]["samples_base_H5"]["XAUUSD"]
        check(f"fold full {k} manifest khop", (man["train"], man["val"],
                                               man["heldout"]) == expect)
        check(f"fold full {k} train/val/held-out khong giao nhau",
              not (np.any(tr & va) or np.any(tr & te) or np.any(va & te)))
        # Loai tru: tong mau ung vien - mau hop le = tong loai trong manifest.
        tr0, va0, te0 = C.gold_fold_sample_masks(idx, ts, gff[k], 5, None)
        for name, a, b, key in (("train", tr0, tr, "train"),
                                ("val", va0, va, "val"),
                                ("heldout", te0, te, "heldout")):
            excl = int(a.sum()) - int(b.sum())
            check(f"fold full {k} {name}: loai = manifest",
                  excl == gff[k]["excluded_base_H5"]["XAUUSD"][key]["total"],
                  f"{excl}")

    # --- 3. Mask tren phan mo rong moi 2020-2022 ---------------------------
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

    # Lo nghi ngay DAU TIEN cua file: lo sau nen 2020-04-06 20:59 (60 phut).
    gap_ok, wk_ok = sample_masks_at("2020-04-06T22:00:00Z")
    check("mau 2020-04-06 22:00 cat lo nghi ngay dau file: gap mask loai",
          gap_ok is False, f"gap_ok={gap_ok}")
    # Vung sach giua tuan 2021.
    gap_ok, wk_ok = sample_masks_at("2021-06-16T12:00:00Z")
    check("mau 2021-06-16 12:00 hop le ca 2 mask",
          gap_ok is True and wk_ok is True, f"gap_ok={gap_ok}, wk_ok={wk_ok}")
    # Lo weekend Giang sinh 2020 (lo lon nhat toan file): nen dau sau lo.
    gap_ok, wk_ok = sample_masks_at("2020-12-27T23:00:00Z")
    check("mau 2020-12-27 23:00 cat lo weekend Giang sinh 2020: gap mask loai",
          gap_ok is False, f"gap_ok={gap_ok}")
    # Nen filler cuoi tuan Sat 07/02/2026 12:00: chi mask lich bat.
    gap_ok, wk_ok = sample_masks_at("2026-02-07T12:00:00Z")
    check("mau Sat 07/02/2026 12:00: gap mask OK, mask lich loai",
          gap_ok is True and wk_ok is False, f"gap_ok={gap_ok}, wk_ok={wk_ok}")
    # Mau hop le gan cuoi file (trong fold 81).
    gap_ok, wk_ok = sample_masks_at("2026-11-06T12:00:00Z")
    check("mau 2026-11-06 12:00 hop le ca 2 mask",
          gap_ok is True and wk_ok is True, f"gap_ok={gap_ok}, wk_ok={wk_ok}")

    # --- 4. Che do held-out: tinh lai fold 0 bang median bo day du ------
    r0 = C.classify_regime_gold(close, atr, ts,
                                gff[0]["heldout_start_ts"],
                                gff[0]["fold_end_ts"], 0.0272)
    check("fold full 0 regime tinh lai khop manifest",
          r0 == gff[0]["regime"]["XAUUSD"], f"{r0}")

    # --- 5. Manifest: gold_gap_filled + file full -------------------------
    gg = m["gold_gap_filled"]
    check("gold_gap_filled ghi 2.530.315 nen 6,6 nam",
          gg["gold_candles"] == 2530315
          and gg["gold_range_utc"].startswith("2020-04-06T06:40:00Z"))
    check("gold_gap_filled giu lai trang thai 4,6 nam cu",
          gg["previous_4y6_state"]["gold_candles"] == 1830000)
    check("gold_gap_filled giu lai trang thai 2 nam long nhau",
          gg["previous_4y6_state"]["previous_2y_state"]["gold_candles"] == 915000)
    check("files.XAUUSD_MULTIYEAR_FULL co du",
          m["files"]["XAUUSD_MULTIYEAR_FULL"]["candles"] == 2530315
          and m["files"]["XAUUSD_MULTIYEAR_FULL"]["gap_count"] == 8659)
    check("files.XAUUSD_MULTIYEAR_EXT (4,6 nam) giu nguyen",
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
