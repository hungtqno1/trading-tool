#!/usr/bin/env python3
"""Do nhanh lich su XAU/USD M1 bat dau tu nam nao tren goi Free.

Dung lai fetch_page cua ai2_download_xauusd (key tu env, khong in key).
"""
import os
import sys

sys.path.insert(0, "scripts")
from ai2_download_xauusd import dt_to_ms, fetch_page, ms_to_dt

key = os.environ["TWELVEDATA_API_KEY"]
windows = [
    ("2021-01-04", "2021-01-11"),
    ("2022-01-03", "2022-01-10"),
    ("2023-01-02", "2023-01-09"),
    ("2024-01-02", "2024-01-09"),
    ("2025-01-02", "2025-01-09"),
]
for s, e in windows:
    try:
        rows = fetch_page(key, dt_to_ms(f"{e} 00:00:00"), dt_to_ms(f"{s} 00:00:00"))
        span = (
            f", {ms_to_dt(rows[-1]['ts'])} -> {ms_to_dt(rows[0]['ts'])}"
            if rows
            else ""
        )
        print(f"{s}..{e}: {len(rows)} nen{span}", flush=True)
    except Exception as ex:  # noqa: BLE001 - in ket qua do
        print(f"{s}..{e}: LOI {ex}", flush=True)
