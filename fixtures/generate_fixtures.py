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
- TC-30 (V11-4b): fixtures/xauusd_h4_600.csv — 600 nen H4 XAUUSD
  (598 nen that tren luoi H4 gio mo cua + 2 nen filler thu Bay
  05/12/2026, seed 20261204, gia khoi diem 4260.00) va
  fixtures/reference/tc30_ema200_expected.json — EMA200 tham chieu
  (TA-Lib neu co, doi chieu cheo voi implementation EMA Python doc lap;
  neu khong co TA-Lib thi dung implementation doc lap, ghi ro trong
  meta). Xem ham gen_tc30().

Day la du lieu mau tong hop (random walk), KHONG phai gia that.
"""

import csv
import json
import math
import random
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent

DAY_START = int(datetime(2026, 11, 27, tzinfo=timezone.utc).timestamp() * 1000)
SUN_START = int(datetime(2026, 11, 29, tzinfo=timezone.utc).timestamp() * 1000)
MIN_MS = 60_000
H4_MS = 4 * 60 * MIN_MS
HEADER = ["ts", "open", "high", "low", "close", "volume"]

# --- TC-30 (V11-4b §12.5): 600 nen H4 XAUUSD -------------------------------
TC30_SEED = 20261204
TC30_START_PRICE = 4260.00
TC30_START = int(datetime(2026, 11, 30, tzinfo=timezone.utc).timestamp() * 1000)  # thu Hai
TC30_REAL = 598  # nen that (sau khi loc 2 nen filler -> warm-up dem 598)
TC30_FILLER_TS = [
    int(datetime(2026, 12, 5, 0, tzinfo=timezone.utc).timestamp() * 1000),  # thu Bay 00:00
    int(datetime(2026, 12, 5, 4, tzinfo=timezone.utc).timestamp() * 1000),  # thu Bay 04:00
]
TC30_EMA_PERIOD = 200


def _gold_closed(ts_ms: int) -> bool:
    """Ban sao logic goldMarketStatus (core/gold-market-hours.ts) cho XAUUSD:
    thu Sau >= 22:00 UTC, thu Bay ca ngay, Chu nhat < 22:00 UTC -> dong cua."""
    d = datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc)
    day = d.weekday()  # Mon=0 .. Sun=6
    if day == 4 and d.hour >= 22:
        return True
    if day == 5:
        return True
    if day == 6 and d.hour < 22:
        return True
    return False


def _is_filler_h4(ts_ms: int) -> bool:
    """M-01: 1 nen H4 la filler khi TOAN BO [ts, ts+4h) nam trong cua so
    thi truong dong cua (kiem tra 2 dau mut)."""
    return _gold_closed(ts_ms) and _gold_closed(ts_ms + H4_MS - 1)


def ema_series_independent(values, period: int):
    """EMA doc lap thu hai (khong dung code TypeScript, khong dung TA-Lib):
    seed = SMA cua `period` gia tri dau; EMA tai chi so period-1 = seed.
    Cung quy uoc voi fixtures/reference/reference.py (ema_series) va
    packages/indicators/src/ema.ts."""
    n = len(values)
    out: list[float | None] = [None] * n
    k = 2.0 / (period + 1)
    prev = None
    for i, v in enumerate(values):
        if i < period - 1:
            continue
        if i == period - 1:
            prev = sum(values[:period]) / period
        else:
            prev = v * k + prev * (1.0 - k)
        out[i] = prev
    return out


def gen_tc30() -> None:
    """600 nen H4 XAUUSD: 598 nen that (luoi H4 chi trong gio mo cua,
    bo qua cac slot nam tron trong cua so dong cua cuoi tuan) + 2 nen
    filler thu Bay 05/12/2026 (00:00 va 04:00 UTC, OHLC phang = gia
    dong nen that truoc do) chen theo dung thu tu thoi gian.

    EMA200 tham chieu: TA-Lib (neu co) tren 598 gia dong DA LOC filler;
    doi chieu cheo voi implementation EMA Python doc lap thu hai va ghi
    lech lon nhat vao meta. Neu TA-Lib khong co san, dung implementation
    doc lap lam tham chieu chinh (ghi ro trong meta + fixtures/README.md).
    """
    rng = random.Random(TC30_SEED)
    real: list[dict] = []
    ts = TC30_START
    prev = TC30_START_PRICE
    while len(real) < TC30_REAL:
        if not _is_filler_h4(ts):
            o = prev
            c = round(o + rng.gauss(0, 8), 2)
            h = round(max(o, c) + abs(rng.gauss(0, 5)), 2)
            low = round(min(o, c) - abs(rng.gauss(0, 5)), 2)
            v = round(rng.uniform(20, 240), 2)
            real.append({"ts": ts, "o": o, "h": h, "l": low, "c": c, "v": v})
            prev = c
        ts += H4_MS
    assert len(real) == TC30_REAL

    # 2 nen filler: gia phang = close cua nen that ngay truoc no.
    filler: list[dict] = []
    for fts in TC30_FILLER_TS:
        before = [c for c in real if c["ts"] < fts]
        assert before, "khong co nen that truoc filler"
        flat = before[-1]["c"]
        filler.append({"ts": fts, "o": flat, "h": flat, "l": flat, "c": flat, "v": 0})
    all_candles = sorted(real + filler, key=lambda c: c["ts"])
    assert len(all_candles) == 600
    assert [c["ts"] for c in all_candles if _is_filler_h4(c["ts"])] == TC30_FILLER_TS, (
        "chi dung 2 nen filler, dung 2 slot thu Bay da dinh"
    )
    assert all_candles[0]["ts"] == TC30_START
    write_csv(HERE / "xauusd_h4_600.csv", all_candles)
    print(f"xauusd_h4_600.csv: {len(all_candles)} nen H4 (598 that + 2 filler)")

    # EMA200 tham chieu tren 598 gia dong DA LOC filler.
    closes = [c["c"] for c in real]
    independent = ema_series_independent(closes, TC30_EMA_PERIOD)
    method = "independent-python-ema"
    talib_version = None
    reference = independent
    try:
        import talib  # type: ignore

        import numpy as np  # type: ignore

        arr = talib.EMA(np.array(closes, dtype=float), TC30_EMA_PERIOD)
        talib_values: list[float | None] = [
            None if (isinstance(x, float) and math.isnan(x)) else float(x) for x in arr
        ]
        max_diff = max(
            abs(a - b)
            for a, b in zip(talib_values, independent)
            if a is not None and b is not None
        )
        print(f"TC-30: TA-Lib EMA200 vs implementation doc lap, lech lon nhat = {max_diff:.3e}")
        assert max_diff < 1e-9, f"TA-Lib lech khoi implementation doc lap: {max_diff}"
        method = "TA-Lib"
        talib_version = talib.__version__
        reference = talib_values
    except ImportError:
        print("TC-30: TA-Lib khong co san — dung implementation EMA Python doc lap lam tham chieu")

    expected = {
        "meta": {
            "fixture": "xauusd_h4_600.csv",
            "symbol": "XAUUSD",
            "timeframe": "H4",
            "candles_total": 600,
            "candles_after_filter": len(real),
            "dropped_ts": TC30_FILLER_TS,
            "seed": TC30_SEED,
            "start_price": TC30_START_PRICE,
            "ema_period": TC30_EMA_PERIOD,
            "first_non_null_index": TC30_EMA_PERIOD - 1,
            "method": method,
            "talib_version": talib_version,
            "note": (
                "Gia tri EMA200 tham chieu, sap theo 598 nen DA LOC filler "
                "(null o 199 nen dau). Test TC-30 doi chieu 100 nen cuoi, "
                "lech toi da <= 1e-6."
            ),
        },
        "values": {"ema200": reference},
    }
    out_path = HERE / "reference" / "tc30_ema200_expected.json"
    out_path.write_text(json.dumps(expected, indent=2), encoding="utf-8")
    print(f"reference/tc30_ema200_expected.json: EMA200 tham chieu ({method})")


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

    # V11-4b TC-30: 600 nen H4 + EMA200 tham chieu TA-Lib.
    gen_tc30()


if __name__ == "__main__":
    main()
