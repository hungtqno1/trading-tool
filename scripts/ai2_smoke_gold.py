#!/usr/bin/env python3
"""Smoke test vang nhieu nam qua module cap nhat — Vong cai thien AI 2,
Buoc A-vang. Nhanh (khong tinh lai dac trung): kiem tra wiring cua
gold_gap_mask / gold_validity_mask / gold_fold_sample_masks /
get_gold_folds() tren cac truong hop biet truoc, va tuong thich nguoc
(get_folds() cho BTC/ETH khong doi).

Cach chay (tu repo root):
    python3 scripts/ai2_smoke_gold.py
"""
import sys
from datetime import datetime, timezone

import numpy as np

REPO = __import__("pathlib").Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402


def ms(y, mo, d, h=0, mi=0):
    return int(datetime(y, mo, d, h, mi, tzinfo=timezone.utc).timestamp() * 1000)


def at(ts, target):
    """Chi so cua nen co ts == target (phai ton tai)."""
    i = int(np.searchsorted(ts, target))
    assert ts[i] == target, f"khong co nen tai {target}"
    return i


def main():
    ok = True

    def check(name, cond):
        nonlocal ok
        print(("PASS " if cond else "FAIL ") + name)
        ok = ok and bool(cond)

    # 1. Tuong thich nguoc: get_folds() van 22 fold BTC/ETH.
    folds = C.get_folds()
    check("get_folds() tra 22 fold", len(folds) == 22)
    check("fold 0 BTC train giu nguyen 120901",
          folds[0]["samples_base_H5"]["BTCUSDT"]["train"] == 120901)
    check("fold 21 BTC/ETH giu nguyen",
          folds[21]["samples_base_H5"]["ETHUSDT"]["heldout"] == 40315)

    # 2. Gold folds.
    gf = C.get_gold_folds()
    check("get_gold_folds() tra 22 fold", len(gf) == 22)
    check("gold fold 0 train_start 2024-11-08T01:13:00Z",
          gf[0]["train_start_utc"] == "2024-11-08T01:13:00Z")
    check("gold fold 21 ket thuc 2026-11-06T01:13:00Z",
          gf[21]["fold_end_utc"] == "2026-11-06T01:13:00Z")
    check("gold held-out khong trung lap",
          all(gf[k]["fold_end_ts"] <= gf[k + 1]["heldout_start_ts"]
              for k in range(21)))

    candles = C.load_candles(C.GOLD_MULTIYEAR)
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    check("load 915.000 nen vang nhieu nam", len(candles) == 915000)

    # 3. Mask tren cac truong hop biet truoc (H=5, lookback=54).
    idx = np.arange(54, len(candles) - 5)
    gap_ok = C.gold_gap_mask(candles, idx, 5, 54)
    wk_ok = C.validity_mask(candles, idx, 5, 54)
    valid = C.gold_validity_mask(candles, idx, 5, 54)
    check("gold_validity_mask = gap & weekend",
          bool(np.array_equal(valid, gap_ok & wk_ok)))

    def mask_at(target_ms):
        i = at(ts, target_ms)
        j = int(np.searchsorted(idx, i))
        assert idx[j] == i
        return bool(gap_ok[j]), bool(wk_ok[j]), bool(valid[j])

    # a. Nghi ngay 06/01/2025 (thu 2): nen 21:58 la nen cuoi truoc lo
    #    22:00-23:00 -> mau tai 21:58 cat lo -> gap=False; mau tai
    #    20:49 (cua so ket thuc 20:54) khong cat lo -> gap=True.
    g, w, v = mask_at(ms(2025, 1, 6, 21, 58))
    check("mau 2025-01-06 21:58 cat lo nghi ngay (gap=False)", g is False)
    g, w, v = mask_at(ms(2025, 1, 6, 20, 49))
    check("mau 2025-01-06 20:49 khong cat lo (gap=True)", g is True)
    # b. Cuoi tuan 10-12/01/2025: mau Fri 21:58 (nen cuoi truoc lo cuoi
    #    tuan) co cua so [21:04, 22:03] cat lo -> gap=False, nhung
    #    khong cham nen filler nao (tat ca nen trong cua so la Fri
    #    21:xx, chua toi 22:00) -> weekend=True. Truong hop chi mask
    #    lo hong moi bat duoc.
    g, w, v = mask_at(ms(2025, 1, 10, 21, 58))
    check("mau Fri 2025-01-10 21:58 cat lo cuoi tuan (gap=False, wk=True)",
          g is False and w is True)
    # c. Nen filler cuoi tuan 02/2026: mau Sat 12:00 nam giua cac nen
    #    cuoi tuan -> weekend=False, gap=True (lien tuc).
    g, w, v = mask_at(ms(2026, 2, 7, 12, 0))
    check("mau Sat 2026-02-07 12:00 cham nen filler (gap=True, wk=False)",
          g is True and w is False)
    # d. Ngung feed 14-17/04/2025: mau Mon 10:09 cat lo 3 ngay.
    g, w, v = mask_at(ms(2025, 4, 14, 10, 9))
    check("mau 2025-04-14 10:09 cat lo ngung feed (gap=False)", g is False)
    # e. Cua so 45 ngay gan day lien tuc: mau thu 2 16/11/2026 12:00 hop le.
    g, w, v = mask_at(ms(2026, 11, 16, 12, 0))
    check("mau 2026-11-16 12:00 hop le ca 2 mask", g is True and w is True)

    # 4. Chia fold 0 / 21 bang timestamp: so mau khop manifest.
    for k in (0, 21):
        tr, va, te = C.gold_fold_sample_masks(idx, ts, gf[k], 5, valid)
        exp = gf[k]["samples_base_H5"]["XAUUSD"]
        check(f"gold fold {k} train/val/heldout khop manifest "
              f"({int(tr.sum())}/{int(va.sum())}/{int(te.sum())})",
              int(tr.sum()) == exp["train"] and int(va.sum()) == exp["val"]
              and int(te.sum()) == exp["heldout"])

    # 5. Khong co mau nao roi vao ca train va held-out (chong lan).
    tr, va, te = C.gold_fold_sample_masks(idx, ts, gf[0], 5, valid)
    check("fold 0: train/val/held-out roi nhau",
          not (tr & va).any() and not (tr & te).any() and not (va & te).any())

    print("SMOKE " + ("PASS" if ok else "FAIL"))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
