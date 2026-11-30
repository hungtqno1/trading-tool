#!/usr/bin/env python3
"""Tai nen M1 XAU/USD nhieu nam tu Twelve Data (can key, dung 1 lan).

Vong cai thien AI 2 — Buoc A (Du lieu), GoldPulse Desktop.
Key lay tu bien moi truong TWELVEDATA_API_KEY, KHONG ghi vao file/log,
KHONG in URL co key. Chi in so trang, khoang ngay, so nen, trang thai.

Cach chay (tu repo root):
    TWELVEDATA_API_KEY=... python3 scripts/ai2_download_xauusd.py --test
    TWELVEDATA_API_KEY=... python3 scripts/ai2_download_xauusd.py --start 2020-01-01 --end 2026-11-30
    python3 scripts/ai2_download_xauusd.py --merge-only

Thiet ke:
  - Phan trang nguoc tu end ve start, moi trang toi da 5000 nen
    (outputsize=5000, 1 credit/lan goi). Moi trang luu rieng
    fixtures/.ai2_chunks_xau/page_NNNN.csv nen resume duoc
    (ca khi VM restart — chunk nam trong repo, khong phai /tmp).
  - Gioi han 8 credit/phut (goi Free): ngu 8 giay giua cac lan goi.
    Gap 429 -> ngu 60 giay, thu lai toi da 3 lan; het credit ngay thi
    dung sach, in tien do de hom sau chay tiep.
  - Gop: khu trung theo ts, sap xep tang dan, ghi
    fixtures/xauusd_m1_multiyear.csv (ts,open,high,low,close,volume,
    ts = epoch ms UTC, giong file hien co). Kiem tra lien tuc 60.000 ms.
  - Khong bao gio bia du lieu de lap day.
"""
import argparse
import csv
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
CHUNK_DIR = REPO / "fixtures" / ".ai2_chunks_xau"
OUT = REPO / "fixtures" / "xauusd_m1_multiyear.csv"
FIXTURE_45D = REPO / "fixtures" / "xauusd_m1_45d.csv"
BASE = "https://api.twelvedata.com/time_series"
SYMBOL = "XAU/USD"
PAGE_SIZE = 5000
SLEEP_S = 8.0
MIN_MS = 60_000


class NoDataError(RuntimeError):
    """API bao khong co du lieu trong khoang ngay — het lich su."""


def dt_to_ms(s):
    """'2026-11-29 13:42:00' (UTC) -> epoch ms."""
    return int(
        datetime.strptime(s, "%Y-%m-%d %H:%M:%S")
        .replace(tzinfo=timezone.utc)
        .timestamp()
        * 1000
    )


def ms_to_dt(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime(
        "%Y-%m-%d %H:%M:%S"
    )


def fetch_page(api_key, end_ms, start_ms, tries=3):
    """1 trang: toi da 5000 nen moi nhat trong [start_ms, end_ms]."""
    params = {
        "symbol": SYMBOL,
        "interval": "1min",
        "outputsize": str(PAGE_SIZE),
        "start_date": ms_to_dt(start_ms),
        "end_date": ms_to_dt(end_ms),
        "timezone": "UTC",
        "apikey": api_key,
    }
    url = f"{BASE}?{urllib.parse.urlencode(params)}"
    last_err = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(
                url, headers={"User-Agent": "GoldPulse-AI2/1.0"}
            )
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = json.loads(resp.read().decode())
            if data.get("status") == "error":
                code = data.get("code")
                msg = data.get("message", "")
                if "No data is available" in msg:
                    raise NoDataError(msg)
                if code == 429:
                    print(
                        f"[429] {msg} — doi 60s (lan {attempt + 1}/{tries})",
                        flush=True,
                    )
                    time.sleep(60)
                    continue
                raise RuntimeError(f"API error code={code}: {msg}")
            values = data.get("values") or []
            rows = []
            for v in values:
                rows.append(
                    {
                        "ts": dt_to_ms(v["datetime"]),
                        "open": v["open"],
                        "high": v["high"],
                        "low": v["low"],
                        "close": v["close"],
                        "volume": v.get("volume", "0"),
                    }
                )
            return rows
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:300]
            if e.code == 400 and "No data is available" in body:
                raise NoDataError(body)
            if e.code == 429:
                print(
                    f"[HTTP 429] doi 60s (lan {attempt + 1}/{tries})",
                    flush=True,
                )
                time.sleep(60)
                continue
            raise RuntimeError(f"HTTP {e.code}: {body}")
        except Exception as e:  # noqa: BLE001 - retry roi moi bao loi
            last_err = e
            print(f"[loi] {e} — thu lai sau {2 ** attempt * 5}s", flush=True)
            time.sleep(2**attempt * 5)
    raise RuntimeError(f"that bai sau {tries} lan: {last_err}")


def test(api_key):
    """Kiem tra nhanh: (1) key hop le + khop file 45 ngay hien co,
    (2) lich su thang 01/2020 co tai duoc tren goi Free khong."""
    print("Test 1: goi gan nhat, doi chieu file 45 ngay...", flush=True)
    end_ms = dt_to_ms("2026-11-29 13:42:00")
    rows = fetch_page(api_key, end_ms, dt_to_ms("2026-11-29 13:00:00"))
    print(f"  tra ve {len(rows)} nen, moi nhat {ms_to_dt(rows[0]['ts']) if rows else '-'}", flush=True)
    ref = {}
    with FIXTURE_45D.open() as f:
        for row in csv.DictReader(f):
            ref[int(row["ts"])] = row["close"]
    ok = bad = missing = 0
    for r in rows:
        if r["ts"] not in ref:
            missing += 1
        elif abs(float(r["close"]) - float(ref[r["ts"]])) < 1e-9:
            ok += 1
        else:
            bad += 1
            print(f"  LECH ts={r['ts']} api={r['close']} fixture={ref[r['ts']]}", flush=True)
    print(f"  doi chieu: khop={ok} lech={bad} khong-co-trong-fixture={missing}", flush=True)
    if bad:
        raise SystemExit("Test 1 THAT BAI: gia API lech file hien co — dung lai.")

    print("Test 2: lich su thang 01/2020...", flush=True)
    rows2 = fetch_page(
        api_key, dt_to_ms("2020-01-08 00:00:00"), dt_to_ms("2020-01-01 00:00:00")
    )
    if rows2:
        print(
            f"  tra ve {len(rows2)} nen, {ms_to_dt(rows2[-1]['ts'])} -> {ms_to_dt(rows2[0]['ts'])}",
            flush=True,
        )
    else:
        print("  tra ve 0 nen — goi Free co the khong cho lich su 2020.", flush=True)
    print("Test xong.", flush=True)
    return bool(rows2)


def fetch_all(start_ms, end_ms):
    api_key = os.environ.get("TWELVEDATA_API_KEY")
    if not api_key:
        sys.exit("Thieu TWELVEDATA_API_KEY")
    CHUNK_DIR.mkdir(parents=True, exist_ok=True)
    existing = sorted(CHUNK_DIR.glob("page_*.csv"))
    cursor = end_ms
    page_no = len(existing)
    if existing:
        min_ts = None
        for p in existing:
            with p.open() as f:
                for row in csv.DictReader(f):
                    ts = int(row["ts"])
                    min_ts = ts if min_ts is None else min(min_ts, ts)
        if min_ts is not None:
            cursor = min_ts - MIN_MS
            print(
                f"Resume: {len(existing)} trang da co, tiep tuc tu {ms_to_dt(cursor)}",
                flush=True,
            )
    total = 0
    while cursor >= start_ms:
        try:
            rows = fetch_page(api_key, cursor, start_ms)
        except NoDataError:
            print(f"Het du lieu lich su tai {ms_to_dt(cursor)} — dung.", flush=True)
            break
        except RuntimeError as e:
            print(f"Dung vi loi: {e} — giu lai {page_no} trang da tai.", flush=True)
            break
        if not rows:
            print(f"Het du lieu tai {ms_to_dt(cursor)} — dung.", flush=True)
            break
        rows.sort(key=lambda r: r["ts"])
        page_no += 1
        path = CHUNK_DIR / f"page_{page_no:04d}.csv"
        with path.open("w", newline="") as f:
            w = csv.DictWriter(
                f, fieldnames=["ts", "open", "high", "low", "close", "volume"]
            )
            w.writeheader()
            w.writerows(rows)
        total += len(rows)
        earliest = rows[0]["ts"]
        print(
            f"Trang {page_no}: {len(rows)} nen, {ms_to_dt(rows[0]['ts'])} -> "
            f"{ms_to_dt(rows[-1]['ts'])}, tong {total}",
            flush=True,
        )
        if earliest <= start_ms:
            break
        cursor = earliest - MIN_MS
        time.sleep(SLEEP_S)
    print(f"Tai xong: tong {total} nen tren {page_no} trang.", flush=True)
    merge()


def merge():
    pages = sorted(CHUNK_DIR.glob("page_*.csv"))
    if not pages:
        sys.exit("Khong co chunk nao de gop.")
    rows = {}
    for p in pages:
        with p.open() as f:
            for row in csv.DictReader(f):
                rows[int(row["ts"])] = row
    ts_list = sorted(rows)
    gaps = []
    for a, b in zip(ts_list, ts_list[1:]):
        if b - a != MIN_MS:
            gaps.append((a, b, (b - a) // MIN_MS - 1))
    with OUT.open("w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["ts", "open", "high", "low", "close", "volume"])
        for ts in ts_list:
            r = rows[ts]
            w.writerow([ts, r["open"], r["high"], r["low"], r["close"], r["volume"]])
    print(
        f"Gop xong: {len(ts_list)} nen, {ms_to_dt(ts_list[0])} -> "
        f"{ms_to_dt(ts_list[-1])}, {len(gaps)} khoang trong",
        flush=True,
    )
    for a, b, n in gaps[:20]:
        print(f"  gap: {ms_to_dt(a)} -> {ms_to_dt(b)} thieu {n} nen", flush=True)
    print(f"File: {OUT}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", action="store_true")
    ap.add_argument("--merge-only", action="store_true")
    ap.add_argument("--start", default="2020-01-01")
    ap.add_argument("--end", default="2026-11-30")
    args = ap.parse_args()

    if args.merge_only:
        merge()
        return
    api_key = os.environ.get("TWELVEDATA_API_KEY")
    if not api_key:
        sys.exit("Thieu TWELVEDATA_API_KEY")
    if args.test:
        test(api_key)
        return
    start_ms = dt_to_ms(f"{args.start} 00:00:00")
    end_ms = dt_to_ms(f"{args.end} 00:00:00")
    fetch_all(start_ms, end_ms)


if __name__ == "__main__":
    main()
