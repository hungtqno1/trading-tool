#!/usr/bin/env python3
"""Sinh fixtures GoldPulse Giai doan 1 (TC-01 / TC-10 / TC-11).

Chay tu repo root:  python3 fixtures/generate_fixtures.py

- fixtures/xauusd_m1_1day.csv: 1440 nen M1 XAUUSD, thu Sau 2026-11-27
  00:00 -> 24:00 UTC (random walk tu ~3669, seed co dinh).
- fixtures/xauusd_m9_expected.csv: nen M9 ky vong, gop DOC LAP bang
  chinh script nay (bucket UTC tu 00:00, khong dung code TypeScript).
  Phai ra dung 160 nen.
- fixtures/xauusd_m1_weekend.csv: 2 khoi — thu Sau 2026-11-27
  21:00-23:00 UTC va Chu nhat 2026-11-29 21:00-23:00 UTC (120 nen/khoi),
  dung cho TC-11 (thi truong vang dong cua cuoi tuan).
- fixtures/xauusd_m1_5000.csv: 5000 nen M1 XAUUSD, thu Sau 2026-11-27
  00:00 UTC -> thu Hai 2026-11-30 11:19 UTC (Giai doan 2, doi chieu
  15 chi bao — TC-02). Cung seed 20261127 va gia khoi diem 3669.00 nhu
  file 1day nen 1440 nen dau TIEN GIONG HET file xauusd_m1_1day.csv;
  5000 nen nay noi tiep random walk do (khong phai gia that).

Day la du lieu mau tong hop (random walk), KHONG phai gia that.
"""

import csv
import random
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent

DAY_START = int(datetime(2026, 11, 27, tzinfo=timezone.utc).timestamp() * 1000)
SUN_START = int(datetime(2026, 11, 29, tzinfo=timezone.utc).timestamp() * 1000)
MIN_MS = 60_000
HEADER = ["ts", "open", "high", "low", "close", "volume"]


def gen_walk(rng: random.Random, start_price: float, n: int):
    """Random walk: moi nen o = close nen truoc, bien dong ~N(0, 1.2)."""
    candles = []
    prev = start_price
    for _ in range(n):
        o = prev
        c = round(o + rng.gauss(0, 1.2), 2)
        h = round(max(o, c) + abs(rng.gauss(0, 0.8)), 2)
        low = round(min(o, c) - abs(rng.gauss(0, 0.8)), 2)
        v = round(rng.uniform(5, 60), 2)
        candles.append({"o": o, "h": h, "l": low, "c": c, "v": v})
        prev = c
    return candles


def with_ts(candles, start_ts: int):
    return [
        {"ts": start_ts + i * MIN_MS, **c} for i, c in enumerate(candles)
    ]


def write_csv(path: Path, candles) -> None:
    with path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(HEADER)
        for c in candles:
            w.writerow(
                [
                    c["ts"],
                    f"{c['o']:.2f}",
                    f"{c['h']:.2f}",
                    f"{c['l']:.2f}",
                    f"{c['c']:.2f}",
                    f"{c['v']:.2f}",
                ]
            )


def aggregate_m9(candles, day_start: int):
    """Gop M1 -> M9 doc lap: bucket UTC tu 00:00, moi 9 phut."""
    buckets: dict[int, dict] = {}
    for c in candles:
        b = (c["ts"] - day_start) // (9 * MIN_MS)
        cur = buckets.get(b)
        if cur is None:
            buckets[b] = {
                "ts": day_start + b * 9 * MIN_MS,
                "o": c["o"],
                "h": c["h"],
                "l": c["l"],
                "c": c["c"],
                "v": c["v"],
            }
        else:
            cur["h"] = max(cur["h"], c["h"])
            cur["l"] = min(cur["l"], c["l"])
            cur["c"] = c["c"]
            cur["v"] = round(cur["v"] + c["v"], 2)
    return [buckets[b] for b in sorted(buckets)]


def main() -> None:
    # 1 ngay thu Sau 27/11/2026: 1440 nen M1.
    day = with_ts(gen_walk(random.Random(20261127), 3669.00, 1440), DAY_START)
    assert len(day) == 1440
    assert day[0]["ts"] == DAY_START
    assert day[-1]["ts"] == DAY_START + 1439 * MIN_MS
    write_csv(HERE / "xauusd_m1_1day.csv", day)

    # Nen M9 ky vong, gop doc lap bang Python.
    m9 = aggregate_m9(day, DAY_START)
    assert len(m9) == 160, f"ky vong 160 nen M9, duoc {len(m9)}"
    assert m9[0]["ts"] == DAY_START
    write_csv(HERE / "xauusd_m9_expected.csv", m9)

    # Cuoi tuan: tiep tuc walk tu close cuoi ngay thu Sau.
    weekend_walk = gen_walk(random.Random(20261129), day[-1]["c"], 240)
    fri_block = with_ts(weekend_walk[:120], DAY_START + 21 * 60 * MIN_MS)
    sun_block = with_ts(weekend_walk[120:], SUN_START + 21 * 60 * MIN_MS)
    weekend = fri_block + sun_block
    assert len(weekend) == 240
    assert weekend[0]["ts"] == DAY_START + 21 * 60 * MIN_MS
    assert weekend[120]["ts"] == SUN_START + 21 * 60 * MIN_MS
    write_csv(HERE / "xauusd_m1_weekend.csv", weekend)

    print(f"xauusd_m1_1day.csv: {len(day)} nen M1")
    print(f"xauusd_m9_expected.csv: {len(m9)} nen M9")
    print(f"xauusd_m1_weekend.csv: {len(weekend)} nen M1 (2 khoi x 120)")

    # Giai doan 2: 5000 nen M1, cung seed 20261127 / gia 3669.00 nhu file
    # 1day -> 1440 nen dau giong het xauusd_m1_1day.csv, noi tiep sau do.
    # 27/11 00:00 UTC -> 30/11 11:19 UTC (4 ngay UTC: pivot/VWAP reset).
    long = with_ts(gen_walk(random.Random(20261127), 3669.00, 5000), DAY_START)
    assert len(long) == 5000
    assert long[0]["ts"] == DAY_START
    assert long[-1]["ts"] == DAY_START + 4999 * MIN_MS
    assert [ (c["ts"], c["o"], c["h"], c["l"], c["c"], c["v"]) for c in long[:1440] ] == [
        (c["ts"], c["o"], c["h"], c["l"], c["c"], c["v"]) for c in day
    ], "1440 nen dau cua file 5000 phai giong het file 1day"
    write_csv(HERE / "xauusd_m1_5000.csv", long)
    print(f"xauusd_m1_5000.csv: {len(long)} nen M1")


if __name__ == "__main__":
    main()
