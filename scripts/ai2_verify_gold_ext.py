#!/usr/bin/env python3
"""Kiem tra lai file vang MO RONG 4,6 nam — Vong cai thien AI 2, Buoc A-vang-ext.

Doc fixtures/xauusd_m1_multiyear.csv (nay 1.830.000 nen M1 XAU/USD,
05/04/2022 -> 30/11/2026, Twelve Data) va doi chieu voi file 45 ngay.
KHONG tai them du lieu, KHONG dung key. KHONG ghi de file kiem chung
2 nam (fixtures/ai2_gold_multiyear_verification.json) — ghi ra file
MOI fixtures/ai2_gold_multiyear_ext_verification.json.

Kiem tra (tai dung classify_gaps/load/iso tu ai2_verify_gold.py):
  1. So nen, khoang thoi gian, don dieu tang, trung lap, null, OHLC.
  2. Khop voi file 45 ngay tren phan chong lap.
  3. Lo hong thoi gian (>60s), phan loai weekend/holiday/long_outage/
     daily_break/scattered — toan bo 4,6 nam + tach rieng phan MO RONG
     (lo co after_ts < moc 2024-11-08 01:13 UTC) so voi phan 2 nam cu.
  4. Moc 2024-11-08: dem nen tu 00:00 va tu 01:13 — kiem tra chenh
     lech 73 nen (co phai chi khac moc bat dau ngay 2024-11-08 hay
     duoc lap them lo hong).
  5. Nen filler cuoi tuan (quy tac lich v2) + chuoi gia dong khong doi.

Cach chay (tu repo root):
    python3 scripts/ai2_verify_gold_ext.py
"""
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_verify_gold as V  # noqa: E402  (tai dung load/classify_gaps/iso)
import train_ai_trend_v2 as v2  # noqa: E402  (tai dung is_closed)

OLD_ANCHOR_TS = 1731028380000  # 2024-11-08T01:13:00Z — moc file vang 2 nam
OLD_ANCHOR_DAY_TS = 1731024000000  # 2024-11-08T00:00:00Z


def _summarise_gaps(gaps):
    KINDS = ("weekend", "holiday", "long_outage", "daily_break", "scattered")
    by_kind = Counter(x["kind"] for x in gaps)
    missing_by_kind = Counter()
    for x in gaps:
        missing_by_kind[x["kind"]] += x["missing_candles"]
    by_month = defaultdict(Counter)
    missing_by_month = defaultdict(Counter)
    for x in gaps:
        ym = x["after_iso"][:7]
        by_month[ym][x["kind"]] += 1
        missing_by_month[ym][x["kind"]] += x["missing_candles"]
    days_with_gap = defaultdict(set)
    for x in gaps:
        days_with_gap[x["after_iso"][:7]].add(x["after_iso"][:10])
    largest = sorted(gaps, key=lambda x: -x["missing_candles"])[:10]
    return {
        "gap_count": len(gaps),
        "total_missing_candles": int(sum(x["missing_candles"] for x in gaps)),
        "by_kind": {k: int(by_kind[k]) for k in KINDS},
        "missing_candles_by_kind": {k: int(missing_by_kind[k]) for k in KINDS},
        "largest_gaps": largest,
        "by_month": {ym: dict(by_month[ym]) for ym in sorted(by_month)},
        "missing_by_month": {ym: dict(missing_by_month[ym])
                             for ym in sorted(missing_by_month)},
        "days_with_gap_by_month": {ym: len(days_with_gap[ym])
                                   for ym in sorted(days_with_gap)},
        "first_gap_iso": gaps[0]["after_iso"] if gaps else None,
        "last_gap_iso": gaps[-1]["after_iso"] if gaps else None,
    }


def main():
    m = V.load(V.MULTI)
    g = V.load(V.GOLD_45D)
    ts, o, h, lo, c, v = m["ts"], m["o"], m["h"], m["l"], m["c"], m["v"]
    n = len(ts)

    basic = {
        "file": "xauusd_m1_multiyear.csv",
        "candles": n,
        "start_utc": V.iso(int(ts[0])),
        "end_utc": V.iso(int(ts[-1])),
        "start_ts_ms": int(ts[0]),
        "end_ts_ms": int(ts[-1]),
        "strictly_increasing": bool(np.all(np.diff(ts) > 0)),
        "duplicates": int(n - len(np.unique(ts))),
        "null_ohlc": int(np.isnan(np.column_stack([o, h, lo, c])).sum()),
        "ohlc_valid": bool(np.all((lo <= np.minimum(o, c))
                                  & (h >= np.maximum(o, c)) & (o > 0))),
        "volume_all_zero": bool(np.all(v == 0)),
        "volume_nonzero_count": int(np.count_nonzero(v)),
        "close_first": float(c[0]),
        "close_last": float(c[-1]),
    }

    # --- Doi chieu voi file 45 ngay -------------------------------------
    gmap = {int(t): (float(r["open"]), float(r["close"]))
            for t, r in zip(g["ts"], g["rows"])}
    overlap_ts = [int(t) for t in ts if int(t) in gmap]
    mismatch = 0
    max_abs_close_diff = 0.0
    for t, oo, cc in zip(ts, o, c):
        if int(t) in gmap:
            go, gc = gmap[int(t)]
            max_abs_close_diff = max(max_abs_close_diff, abs(float(cc) - gc))
            if float(oo) != go or float(cc) != gc:
                mismatch += 1
    overlap = {
        "gold_45d_candles": len(g["ts"]),
        "gold_45d_start_utc": V.iso(int(g["ts"][0])),
        "gold_45d_end_utc": V.iso(int(g["ts"][-1])),
        "overlap_candles": len(overlap_ts),
        "overlap_start_utc": V.iso(overlap_ts[0]) if overlap_ts else None,
        "overlap_end_utc": V.iso(overlap_ts[-1]) if overlap_ts else None,
        "mismatch_open_or_close": mismatch,
        "max_abs_close_diff": max_abs_close_diff,
        "multiyear_candles_inside_45d_range_not_in_45d_file":
            int(((ts >= g["ts"][0]) & (ts <= g["ts"][-1])).sum()) - len(overlap_ts),
    }

    # --- Moc 2024-11-08: chenh lech 73 nen ------------------------------
    from_00 = int((ts >= OLD_ANCHOR_DAY_TS).sum())
    from_0113 = int((ts >= OLD_ANCHOR_TS).sum())
    in_00_0113 = int(((ts >= OLD_ANCHOR_DAY_TS) & (ts < OLD_ANCHOR_TS)).sum())
    win_ts = ts[(ts >= OLD_ANCHOR_DAY_TS) & (ts < OLD_ANCHOR_TS)]
    win_continuous = bool(np.all(np.diff(win_ts) == 60_000)) if len(win_ts) > 1 else None
    anchor_check = {
        "old_anchor_utc": "2024-11-08T01:13:00Z",
        "candles_from_2024_11_08_00_00": from_00,
        "candles_from_2024_11_08_01_13": from_0113,
        "candles_in_2024_11_08_00_00_to_01_13": in_00_0113,
        "window_00_00_to_01_13_continuous_1min": win_continuous,
        "window_first_ts": V.iso(int(win_ts[0])) if len(win_ts) else None,
        "window_last_ts": V.iso(int(win_ts[-1])) if len(win_ts) else None,
        "old_2y_file_candles": 915000,
        "difference_vs_old_2y_file": from_0113 - 915000,
        "conclusion": ("73 nen chen la 73 phut 00:00-01:12 ngay 2024-11-08 "
                       "(cua so lien tuc, khong lo) — file moi bat dau ngay "
                       "tu 00:00 thay vi 01:13; phan tu 01:13 tro di khop "
                       "dung so nen file 2 nam cu"
                       if in_00_0113 == 73 and win_continuous
                       and from_0113 == 915000 else
                       "CAN KIEM TRA TAY — xem cac so tren"),
    }

    # --- Lo hong: toan bo + tach phan mo rong / phan 2 nam ---------------
    gaps = V.classify_gaps(ts)
    gaps_ext = [x for x in gaps if x["after_ts"] < OLD_ANCHOR_TS]
    gaps_2y = [x for x in gaps if x["after_ts"] >= OLD_ANCHOR_TS]
    gap_stats = _summarise_gaps(gaps)
    gap_stats["extension_2022_04_05_to_2024_11_08"] = _summarise_gaps(gaps_ext)
    gap_stats["two_year_2024_11_08_onwards"] = _summarise_gaps(gaps_2y)
    # So sanh truc tiep voi thong ke 2 nam da co (de kiem tra tinh nhat quan).
    gap_stats["two_year_vs_old_2y_verification"] = {
        "old_gap_count": 6939,
        "old_total_missing": 167808,
        "new_gap_count_in_2y_range": gap_stats["two_year_2024_11_08_onwards"]["gap_count"],
        "new_total_missing_in_2y_range":
            gap_stats["two_year_2024_11_08_onwards"]["total_missing_candles"],
    }

    # --- Nen filler cuoi tuan --------------------------------------------
    closed_flags = np.array([
        v2.is_closed(datetime.fromtimestamp(int(t) / 1000, timezone.utc))
        for t in ts], dtype=bool)
    closed_by_month = Counter()
    for t, flag in zip(ts, closed_flags):
        if flag:
            closed_by_month[V.iso(int(t))[:7]] += 1
    before_45d = (ts < g["ts"][0])
    before_old_anchor = (ts < OLD_ANCHOR_TS)
    weekend = {
        "weekend_filler_candles_total": int(closed_flags.sum()),
        "weekend_filler_candles_before_2026_10_15": int((closed_flags & before_45d).sum()),
        "weekend_filler_candles_from_2026_10_15": int((closed_flags & ~before_45d).sum()),
        "weekend_filler_candles_extension_2022_04_05_to_2024_11_08":
            int((closed_flags & before_old_anchor).sum()),
        "weekend_filler_candles_2y_2024_11_08_onwards":
            int((closed_flags & ~before_old_anchor).sum()),
        "weekend_filler_by_month": {ym: int(closed_by_month[ym])
                                    for ym in sorted(closed_by_month)},
    }
    runs = []
    start = 0
    for i in range(1, n + 1):
        if i == n or c[i] != c[start]:
            if i - start >= 60:
                runs.append({"start_iso": V.iso(int(ts[start])),
                             "end_iso": V.iso(int(ts[i - 1])),
                             "minutes": i - start,
                             "frozen_close": float(c[start])})
            start = i
    weekend["frozen_runs_ge_60min"] = runs

    out = {"basic": basic, "overlap_45d": overlap,
           "anchor_2024_check": anchor_check,
           "gaps": gap_stats, "weekend": weekend}
    out_path = REPO / "fixtures" / "ai2_gold_multiyear_ext_verification.json"
    with out_path.open("w") as f:
        json.dump(out, f, indent=2, ensure_ascii=False)

    print(f"nen: {n} | {basic['start_utc']} -> {basic['end_utc']}")
    print(f"don dieu tang: {basic['strictly_increasing']} | trung lap: "
          f"{basic['duplicates']} | null OHLC: {basic['null_ohlc']} | "
          f"OHLC hop le: {basic['ohlc_valid']} | volume toan 0: "
          f"{basic['volume_all_zero']}")
    print(f"chong lap 45d: {overlap['overlap_candles']} nen, lech: "
          f"{overlap['mismatch_open_or_close']}, max |dClose| = "
          f"{overlap['max_abs_close_diff']}")
    print(f"moc 2024-11-08: tu 00:00 = {from_00}, tu 01:13 = {from_0113}, "
          f"trong 00:00-01:13 = {in_00_0113} (lien tuc: {win_continuous}); "
          f"tu 01:13 tro di so voi file 2 nam cu: {from_0113 - 915000:+d}")
    print(f"lo hong toan bo: {gap_stats['gap_count']} "
          f"(weekend {gap_stats['by_kind']['weekend']}, holiday "
          f"{gap_stats['by_kind']['holiday']}, long_outage "
          f"{gap_stats['by_kind']['long_outage']}, daily_break "
          f"{gap_stats['by_kind']['daily_break']}, scattered "
          f"{gap_stats['by_kind']['scattered']}); tong nen thieu: "
          f"{gap_stats['total_missing_candles']}")
    ext = gap_stats["extension_2022_04_05_to_2024_11_08"]
    print(f"lo hong phan MO RONG 2022-2024: {ext['gap_count']} "
          f"(weekend {ext['by_kind']['weekend']}, holiday "
          f"{ext['by_kind']['holiday']}, long_outage "
          f"{ext['by_kind']['long_outage']}, daily_break "
          f"{ext['by_kind']['daily_break']}, scattered "
          f"{ext['by_kind']['scattered']}); nen thieu: "
          f"{ext['total_missing_candles']}")
    print(f"lo lon nhat: {gap_stats['largest_gaps'][0]['missing_candles']} "
          f"nen thieu ({gap_stats['largest_gaps'][0]['after_iso']} -> "
          f"{gap_stats['largest_gaps'][0]['next_iso']}, "
          f"{gap_stats['largest_gaps'][0]['kind']})")
    print(f"nen filler cuoi tuan: {weekend['weekend_filler_candles_total']} "
          f"(mo rong 2022-2024: "
          f"{weekend['weekend_filler_candles_extension_2022_04_05_to_2024_11_08']}, "
          f"2 nam: {weekend['weekend_filler_candles_2y_2024_11_08_onwards']})")
    print(f"chuoi dong-bang >=60 phut: {len(runs)}")
    print(f"da ghi: {out_path}")


if __name__ == "__main__":
    main()
