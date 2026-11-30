#!/usr/bin/env python3
"""Kiem tra lai file vang nhieu nam — Vong cai thien AI 2, Buoc A-vang.

Doc fixtures/xauusd_m1_multiyear.csv va doi chieu voi file 45 ngay
fixtures/xauusd_m1_45d.csv. KHONG tai them du lieu, KHONG dung key.

Kiem tra:
  1. So nen, khoang thoi gian, don dieu tang, trung lap, null, OHLC.
  2. Khop voi file 45 ngay tren phan chong lap (so nen chung, lech open/close).
  3. Lo hong thoi gian (>60 giay giua 2 nen lien tiep), phan loai:
       - "weekend": lo >= 12 gio (dong cua cuoi tuan Fri 22:00 -> Sun ~23:00 UTC)
       - "daily_break": phut thieu dau tien la 22:00 UTC, lo 30-180 phut
         (nghi giao dich vang moi ngay 22:00-23:00 UTC)
       - "scattered": cac lo con lai (1-8 phut)
     + phan bo lo theo thang.
  4. Nen filler cuoi tuan: nen co ts roi vao Fri >=22:00, Sat ca ngay,
     Sun <22:00 UTC (quy tac is_closed cua v2) — dem theo thang de xem
     co con nen cuoi tuan nao NGOAI cua so 45 ngay gan day khong.

Cach chay (tu repo root):
    python3 scripts/ai2_verify_gold.py
Ghi ket qua tom tat ra fixtures/ai2_gold_multiyear_verification.json
(full gap list co the tai tao bang ham classify_gaps trong file nay).
"""
import csv
import json
import sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import train_ai_trend_v2 as v2  # noqa: E402  (tai dung is_closed)

MIN_MS = 60_000
MULTI = REPO / "fixtures" / "xauusd_m1_multiyear.csv"
GOLD_45D = REPO / "fixtures" / "xauusd_m1_45d.csv"


def iso(ts_ms):
    return datetime.fromtimestamp(ts_ms / 1000, timezone.utc).strftime(
        "%Y-%m-%dT%H:%M:%SZ")


def load(path):
    with Path(path).open(newline="") as f:
        rows = list(csv.DictReader(f))
    ts = np.array([int(r["ts"]) for r in rows], dtype=np.int64)
    o = np.array([float(r["open"]) for r in rows], dtype=float)
    h = np.array([float(r["high"]) for r in rows], dtype=float)
    lo = np.array([float(r["low"]) for r in rows], dtype=float)
    c = np.array([float(r["close"]) for r in rows], dtype=float)
    v = np.array([float(r["volume"]) for r in rows], dtype=float)
    return {"rows": rows, "ts": ts, "o": o, "h": h, "l": lo, "c": c, "v": v}


def _contains_midnight(after_ts, next_ts, predicate):
    """True neu co moc 00:00 UTC trong (after_ts, next_ts] thoa predicate(date)."""
    d = datetime.fromtimestamp(after_ts / 1000, timezone.utc).date()
    end = datetime.fromtimestamp(next_ts / 1000, timezone.utc)
    cur = datetime(d.year, d.month, d.day, tzinfo=timezone.utc) + timedelta(days=1)
    while cur <= end:
        if predicate(cur):
            return True
        cur += timedelta(days=1)
    return False


def classify_gap(after_ts, next_ts):
    """Phan loai 1 lo hong (after_ts: nen cuoi truoc lo; next_ts: nen dau sau lo).
    Quy tac (do tu du lieu, xem bao cao):
      - "weekend": lo chua moc 00:00 UTC thu 7 hoac chu nhat
        (dong cua cuoi tuan dang day du Fri ~21:58 -> Sun ~23:05, hoac
        lo 24h Sat ~14:00 -> Sun ~14:00/22:00 trong giai doan 04-12/2025
        khi cuoi tuan chi co nen mot phan).
      - "holiday": lo chua 00:00 UTC ngay 25/12 hoac 01/01 (Nghi Le
        Giang sinh / Tet duong lich), khong phai cuoi tuan.
      - "long_outage": lo >= 12 gio khong phai weekend/holiday
        (ngung feed nhieu ngay, vd 14-17/04/2025).
      - "daily_break": lo 30-180 phut, phut thieu dau tien gio 20/21/22
        UTC ngay thu 2-thu 6 (nghi giao dich vang ~62 phut; gio dich theo
        DST My: 21:00-22:00 UTC mua he, 22:00-23:00 UTC mua dong).
      - "scattered": cac lo con lai (chu yeu 1-8 phut, rai rac ca ngay).
    Tra (loai, so_nen_thieu, gio cua phut thieu dau tien)."""
    diff_min = (next_ts - after_ts) // MIN_MS
    missing = int(diff_min - 1)
    first_missing = datetime.fromtimestamp(
        (after_ts + MIN_MS) / 1000, timezone.utc)
    if (missing >= 240 and _contains_midnight(after_ts, next_ts,
                                              lambda d: d.weekday() in (5, 6))):
        kind = "weekend"
    elif _contains_midnight(after_ts, next_ts,
                            lambda d: (d.month, d.day) in ((12, 25), (1, 1))):
        kind = "holiday"
    elif missing >= 720:
        kind = "long_outage"
    elif (30 <= missing <= 180 and first_missing.hour in (20, 21, 22)
          and first_missing.weekday() < 5):
        kind = "daily_break"
    else:
        kind = "scattered"
    return kind, missing, first_missing


def classify_gaps(ts):
    """Tra list dict cho moi lo hong >60s."""
    gaps = []
    d = np.diff(ts)
    for i in np.where(d != MIN_MS)[0]:
        kind, missing, first_missing = classify_gap(int(ts[i]), int(ts[i + 1]))
        gaps.append({
            "after_ts": int(ts[i]),
            "after_iso": iso(int(ts[i])),
            "next_ts": int(ts[i + 1]),
            "next_iso": iso(int(ts[i + 1])),
            "gap_minutes": int((int(ts[i + 1]) - int(ts[i])) // MIN_MS),
            "missing_candles": missing,
            "kind": kind,
            "first_missing_hour_utc": first_missing.hour,
        })
    return gaps


def main():
    m = load(MULTI)
    g = load(GOLD_45D)
    ts, o, h, lo, c, v = m["ts"], m["o"], m["h"], m["l"], m["c"], m["v"]
    n = len(ts)

    basic = {
        "file": "xauusd_m1_multiyear.csv",
        "candles": n,
        "start_utc": iso(int(ts[0])),
        "end_utc": iso(int(ts[-1])),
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
        "gold_45d_start_utc": iso(int(g["ts"][0])),
        "gold_45d_end_utc": iso(int(g["ts"][-1])),
        "overlap_candles": len(overlap_ts),
        "overlap_start_utc": iso(overlap_ts[0]) if overlap_ts else None,
        "overlap_end_utc": iso(overlap_ts[-1]) if overlap_ts else None,
        "mismatch_open_or_close": mismatch,
        "max_abs_close_diff": max_abs_close_diff,
        "multiyear_candles_inside_45d_range_not_in_45d_file":
            int(((ts >= g["ts"][0]) & (ts <= g["ts"][-1])).sum()) - len(overlap_ts),
    }

    # --- Lo hong ---------------------------------------------------------
    gaps = classify_gaps(ts)
    KINDS = ("weekend", "holiday", "long_outage", "daily_break", "scattered")
    by_kind = Counter(x["kind"] for x in gaps)
    missing_by_kind = Counter()
    for x in gaps:
        missing_by_kind[x["kind"]] += x["missing_candles"]
    # Phan bo theo thang (theo thang cua nen cuoi truoc lo).
    by_month = defaultdict(Counter)
    missing_by_month = defaultdict(Counter)
    for x in gaps:
        ym = x["after_iso"][:7]
        by_month[ym][x["kind"]] += 1
        missing_by_month[ym][x["kind"]] += x["missing_candles"]
    size_hist = {k: Counter(x["missing_candles"] for x in gaps if x["kind"] == k)
                 for k in KINDS}
    # So ngay co it nhat 1 lo, theo thang.
    days_with_gap = defaultdict(set)
    for x in gaps:
        days_with_gap[x["after_iso"][:7]].add(x["after_iso"][:10])
    # Lo 55-70 phut: gio bat dau theo thang (kiem tra DST cua gio nghi ngay).
    break_hours = defaultdict(Counter)
    for x in gaps:
        if 55 <= x["missing_candles"] <= 70:
            fm = datetime.fromtimestamp(
                (x["after_ts"] + MIN_MS) / 1000, timezone.utc)
            break_hours[x["after_iso"][:7]][fm.hour] += 1
    largest = sorted(gaps, key=lambda x: -x["missing_candles"])[:10]
    gap_stats = {
        "gap_count": len(gaps),
        "total_missing_candles": int(sum(x["missing_candles"] for x in gaps)),
        "by_kind": {k: int(by_kind[k]) for k in KINDS},
        "missing_candles_by_kind": {k: int(missing_by_kind[k]) for k in KINDS},
        "size_histograms": {k: {str(s): int(v) for s, v in sorted(size_hist[k].items())}
                            for k in KINDS},
        "largest_gaps": largest,
        "by_month": {ym: dict(by_month[ym]) for ym in sorted(by_month)},
        "missing_by_month": {ym: dict(missing_by_month[ym]) for ym in sorted(missing_by_month)},
        "days_with_gap_by_month": {ym: len(days_with_gap[ym]) for ym in sorted(days_with_gap)},
        "gap_55_70min_first_missing_hour_by_month": {
            ym: dict(break_hours[ym]) for ym in sorted(break_hours)},
        "first_gap_iso": gaps[0]["after_iso"] if gaps else None,
        "last_gap_iso": gaps[-1]["after_iso"] if gaps else None,
    }

    # --- Nen filler cuoi tuan (quy tac lich v2) --------------------------
    closed_flags = np.array([
        v2.is_closed(datetime.fromtimestamp(int(t) / 1000, timezone.utc))
        for t in ts], dtype=bool)
    closed_by_month = Counter()
    for t, flag in zip(ts, closed_flags):
        if flag:
            closed_by_month[iso(int(t))[:7]] += 1
    # Nen cuoi tuan ngoai cua so 45 ngay (truoc 2026-10-15)?
    before_45d = (ts < g["ts"][0])
    weekend = {
        "weekend_filler_candles_total": int(closed_flags.sum()),
        "weekend_filler_candles_before_2026_10_15": int((closed_flags & before_45d).sum()),
        "weekend_filler_candles_from_2026_10_15": int((closed_flags & ~before_45d).sum()),
        "weekend_filler_by_month": {ym: int(closed_by_month[ym])
                                    for ym in sorted(closed_by_month)},
    }
    # Kiem tra chuoi gia dong khong doi >=60 phut (dau hieu filler).
    runs = []
    start = 0
    for i in range(1, n + 1):
        if i == n or c[i] != c[start]:
            if i - start >= 60:
                runs.append({"start_iso": iso(int(ts[start])),
                             "end_iso": iso(int(ts[i - 1])),
                             "minutes": i - start,
                             "frozen_close": float(c[start])})
            start = i
    weekend["frozen_runs_ge_60min"] = runs

    out = {"basic": basic, "overlap_45d": overlap, "gaps": gap_stats,
           "weekend": weekend}
    out_path = REPO / "fixtures" / "ai2_gold_multiyear_verification.json"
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
    print(f"lo hong: {len(gaps)} (weekend {by_kind['weekend']}, holiday "
          f"{by_kind['holiday']}, long_outage {by_kind['long_outage']}, "
          f"daily_break {by_kind['daily_break']}, scattered {by_kind['scattered']}); "
          f"tong nen thieu: {gap_stats['total_missing_candles']}")
    print(f"lo lon nhat: {largest[0]['missing_candles']} nen thieu "
          f"({largest[0]['after_iso']} -> {largest[0]['next_iso']})")
    print(f"nen filler cuoi tuan: {weekend['weekend_filler_candles_total']} "
          f"(truoc 15/10/2026: {weekend['weekend_filler_candles_before_2026_10_15']}, "
          f"tu 15/10/2026: {weekend['weekend_filler_candles_from_2026_10_15']})")
    print(f"chuoi dong-bang >=60 phut: {len(runs)}")
    print(f"da ghi: {out_path}")


if __name__ == "__main__":
    main()
