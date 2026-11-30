#!/usr/bin/env python3
"""Tai nen M1 BTCUSDT / ETHUSDT nhieu nam tu Binance public REST (khong key).

Vong cai thien AI 2 — Buoc A (Du lieu), GoldPulse Desktop.
Nguon duy nhat: mirror https://data-api.binance.vision/api/v3/klines
(khong can API key; toi da 1000 nen/lan, phan trang theo thoi gian).

Cach chay (tu repo root):
    python3 scripts/ai2_download.py --symbol BTCUSDT --start 2024-11-30 --end 2026-11-29
    python3 scripts/ai2_download.py --symbol ETHUSDT --start 2024-11-30 --end 2026-11-29
    python3 scripts/ai2_download.py --symbol BTCUSDT --symbol ETHUSDT   # ca hai

Thiet ke:
  - Chia khoang thoi gian thanh chunk 7 ngay; moi chunk tai tuan tu
    (phan trang 1000 nen/lan), 10 worker song song o cac chunk khac nhau.
  - Moi chunk luu rieng xuong /tmp/ai2_chunks/<SYMBOL>/<idx>.csv nen co the
    resume: chunk nao da co va du so nen thi bo qua (co --force de tai lai).
  - Gop theo thu tu thoi gian, khu trung, sap xep, ghi CSV dich
    fixtures/<symbol_lower>_m1_2y.csv dang ts,open,high,low,close,volume
    (ts = epoch ms UTC, giong file hien co).
  - Kiem tra tinh lien tuc (moi nen cach nhau dung 60.000 ms) va in gap.
  - Retry toi da 3 lan moi request (backoff 2/4/8s); neu mot chunk that bai
    sau 3 lan thi dung lai va bao loi ro rang thay vi ghi du lieu thieu
    lang le (khong bao gio bia du lieu de lap day).

Ghi chu toc do thuc te (30/11/2026): ~2,6 giay/request 1000 nen o
moi truong nay; 2 nam = ~1052 request/symbol, 10 worker ~5 phut/symbol.
"""
import argparse
import csv
import json
import sys
import time
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MIRROR = "https://data-api.binance.vision/api/v3/klines"
# Chunk o trong repo (khong dung /tmp) de resume duoc ca khi VM restart
# giua chung — /tmp da bi xoa o lan chay truoc. Xoa sau khi gop xong.
CHUNK_DIR = REPO / "fixtures" / ".ai2_chunks"
CHUNK_DAYS = 7
WORKERS = 10
DAY_MS = 24 * 60 * 60 * 1000
MIN_MS = 60_000


def fetch_klines(symbol, start_ms, end_ms, tries=3):
    """Tai tat ca nen [start_ms, end_ms) cua 1 chunk; tra list row tho."""
    rows = []
    start = start_ms
    while start < end_ms:
        url = (f"{MIRROR}?symbol={symbol}&interval=1m&limit=1000"
               f"&startTime={start}&endTime={end_ms}")
        last_err = None
        for attempt in range(tries):
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "GoldPulse-AI2/1.0"})
                with urllib.request.urlopen(req, timeout=30) as r:
                    data = json.load(r)
                break
            except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError) as e:
                last_err = e
                time.sleep(2 ** (attempt + 1))
        else:
            raise RuntimeError(f"{symbol} chunk {start_ms}: het {tries} lan thu, loi cuoi: {last_err}")
        if not data:
            break
        rows.extend(data)
        start = data[-1][0] + MIN_MS
        time.sleep(0.05)
    return rows


def download_chunk(symbol, idx, start_ms, end_ms, force=False):
    out = CHUNK_DIR / symbol / f"{idx:04d}.csv"
    expected = (end_ms - start_ms) // MIN_MS
    if out.exists() and not force:
        with out.open() as f:
            n = sum(1 for _ in f) - 1
        if n == expected:
            return idx, n, "cached"
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = fetch_klines(symbol, start_ms, end_ms)
    with out.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["ts", "open", "high", "low", "close", "volume"])
        for k in rows:
            w.writerow([k[0], k[1], k[2], k[3], k[4], k[5]])
    return idx, len(rows), "downloaded"


def check_continuity(rows):
    gaps = []
    for a, b in zip(rows, rows[1:]):
        if b[0] - a[0] != MIN_MS:
            gaps.append((a[0], b[0], (b[0] - a[0]) // MIN_MS - 1))
    return gaps


def download_symbol(symbol, start_dt, end_dt, force=False):
    start_ms = int(start_dt.timestamp() * 1000)
    end_ms = int(end_dt.timestamp() * 1000)  # end_dt = 00:00 ngay sau ngay cuoi
    n_chunks = -(-(end_ms - start_ms) // (CHUNK_DAYS * DAY_MS))
    jobs = []
    for i in range(n_chunks):
        cs = start_ms + i * CHUNK_DAYS * DAY_MS
        ce = min(cs + CHUNK_DAYS * DAY_MS, end_ms)
        jobs.append((i, cs, ce))
    print(f"[{symbol}] {n_chunks} chunk x 7 ngay, "
          f"{start_dt.date()} -> {(end_dt - timedelta(days=1)).date()} "
          f"(ky vong {(end_ms - start_ms)//MIN_MS} nen)", flush=True)
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=WORKERS) as ex:
        futs = {ex.submit(download_chunk, symbol, i, cs, ce, force): i
                for i, cs, ce in jobs}
        done = 0
        for fut in as_completed(futs):
            idx, n, how = fut.result()
            done += 1
            if done % 20 == 0 or done == n_chunks:
                print(f"[{symbol}] chunk {done}/{n_chunks} xong "
                      f"({time.time()-t0:.0f}s)", flush=True)
    # Gop theo thu tu thoi gian.
    rows = []
    for i, _, _ in jobs:
        with (CHUNK_DIR / symbol / f"{i:04d}.csv").open(newline="") as f:
            for r in csv.DictReader(f):
                rows.append((int(r["ts"]), r["open"], r["high"], r["low"],
                             r["close"], r["volume"]))
    rows.sort(key=lambda r: r[0])
    dedup = []
    seen = set()
    for r in rows:
        if r[0] not in seen:
            seen.add(r[0])
            dedup.append(r)
    gaps = check_continuity(dedup)
    out_path = REPO / "fixtures" / f"{symbol.lower()}_m1_2y.csv"
    tmp_path = out_path.with_suffix(".tmp.csv")
    with tmp_path.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["ts", "open", "high", "low", "close", "volume"])
        w.writerows(dedup)
    tmp_path.replace(out_path)  # ghi xong moi doi ten: khong de file do
    t0s = datetime.fromtimestamp(dedup[0][0] / 1000, timezone.utc)
    t1s = datetime.fromtimestamp(dedup[-1][0] / 1000, timezone.utc)
    print(f"[{symbol}] GHI {out_path.name}: {len(dedup)} nen, "
          f"{t0s} -> {t1s} UTC, gap={len(gaps)}, "
          f"trung lap da loai={len(rows)-len(dedup)}, "
          f"thoi gian={time.time()-t0:.0f}s", flush=True)
    for g in gaps[:20]:
        print(f"[{symbol}] GAP: sau {datetime.fromtimestamp(g[0]/1000, timezone.utc)} "
              f"thieu {g[2]} nen, nen tiep theo "
              f"{datetime.fromtimestamp(g[1]/1000, timezone.utc)}", flush=True)
    import shutil
    shutil.rmtree(CHUNK_DIR / symbol, ignore_errors=True)
    return out_path, len(dedup), gaps


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--symbol", action="append", required=True,
                    help="BTCUSDT hoac ETHUSDT (lap lai de tai ca hai)")
    ap.add_argument("--start", default="2024-11-30",
                    help="ngay bat dau UTC, mac dinh 2024-11-30")
    ap.add_argument("--end", default="2026-11-29",
                    help="ngay cuoi UTC (bao gom), mac dinh 2026-11-29")
    ap.add_argument("--force", action="store_true", help="tai lai tat ca chunk")
    args = ap.parse_args()
    start_dt = datetime.fromisoformat(args.start).replace(tzinfo=timezone.utc)
    end_dt = (datetime.fromisoformat(args.end).replace(tzinfo=timezone.utc)
              + timedelta(days=1))
    for sym in args.symbol:
        download_symbol(sym.upper(), start_dt, end_dt, args.force)


if __name__ == "__main__":
    main()
