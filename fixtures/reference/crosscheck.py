#!/usr/bin/env python3
"""Doi chieu tham chieu doc lap (reference.py) voi TA-Lib that va pandas-ta.

TA-Lib:  pip install --break-system-packages TA-Lib   (wheel manylinux,
       da bundle libta-lib, cai duoc ngay 2026-11-29, khong can build C)
pandas-ta: pip install truc tiep LOI (doi go numpy 1.26.4 cua Debian,
       RECORD file not found). Cai duoc trong venv rieng:
       python3 -m venv /tmp/pta_venv && /tmp/pta_venv/bin/pip install pandas-ta
       (0.4.71b0). Chay script nay bang python cua venv do de co ca 2 cot.

Chay:
    python3 fixtures/reference/crosscheck.py            # chi TA-Lib
    /tmp/pta_venv/bin/python fixtures/reference/crosscheck.py   # ca pandas-ta

Chi bao cao SAI LECH, khong dung lam ground truth: dac ta GD2 muc 4
la chuan; TA-Lib/pandas-ta chi de phat hien loi hieu dac ta.
Sau ADR-0004 (2026-11-29): PSAR khop TA-Lib toi ~5e-13 nho quy tac
clamp/flip da chot; ATR/ADX khop TA-Lib nho quy uoc seed da chot;
MACD signal bat dau nen 34 (seed chinh la gia tri tai 34). Chi con
MACD (macd/signal/histogram) lech TRANSIENT vs ham MACD cua TA-Lib
(toi da ~0.034 o nen 34, duoi 1e-6 tu nen ~100) do seed noi bo cua
ham MACD TA-Lib khac dinh nghia chuan — dinh nghia chuan duoc giu vi
khop pandas-ta tuyet doi (0.0).
"""

import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from reference import INDICATOR_IDS, compute_all, load_candles  # noqa: E402

FIXTURE = HERE.parent / "xauusd_m1_5000.csv"


def max_diff(ref, other):
    """Sai lech tuyet doi lon nhat tren vung ca 2 deu co gia tri (khong NaN /
    khong None). Tra ve (max, idx_dau_tien_dat_max, so_nen_so_sanh_duoc,
    idx_dau_tien_ca_2_co_gia_tri)."""
    best, best_i, count, first_both = 0.0, -1, 0, -1
    for i, (a, b) in enumerate(zip(ref, other)):
        if a is None or b is None or (isinstance(b, float) and np.isnan(b)):
            continue
        if first_both < 0:
            first_both = i
        count += 1
        d = abs(a - b)
        if d > best:
            best, best_i = d, i
    return best, best_i, count, first_both


def first_idx(values):
    for i, v in enumerate(values):
        if v is not None and not (isinstance(v, float) and np.isnan(v)):
            return i  # 0-based
    return -1


def report(name, ref, other):
    md, mi, cnt, fb = max_diff(ref, other)
    fr = first_idx(ref)
    fo = first_idx(other)
    print(
        f"  {name:<28} max_diff={md:.3e} @nen {mi + 1 if mi >= 0 else '-'}"
        f" | so sanh {cnt} nen | bat dau: ref nen {fr + 1}, lib nen {fo + 1}"
    )
    return md


def main() -> None:
    candles = load_candles(FIXTURE)
    ref = compute_all(candles)
    o = np.array([c["o"] for c in candles], dtype=float)
    h = np.array([c["h"] for c in candles], dtype=float)
    l = np.array([c["l"] for c in candles], dtype=float)
    c = np.array([c["c"] for c in candles], dtype=float)
    v = np.array([c["v"] for c in candles], dtype=float)

    print("== TA-Lib (that, 0.8.3) vs tham chieu GD2 ==")
    try:
        import talib

        print("  -- SMA/EMA/ATR/RSI/BBANDS --")
        report("SMA(20)", ref["sma"]["value"], talib.SMA(c, 20))
        report("EMA(21)", ref["ema"]["value"], talib.EMA(c, 21))
        report("EMA-cloud fast(21)", ref["ema-cloud"]["fast"], talib.EMA(c, 21))
        report("EMA-cloud slow(55)", ref["ema-cloud"]["slow"], talib.EMA(c, 55))
        report("ATR(14)", ref["atr"]["value"], talib.ATR(h, l, c, 14))
        report("RSI(14)", ref["rsi"]["value"], talib.RSI(c, 14))
        upper, middle, lower = talib.BBANDS(c, 20, 2, 2)
        report("BBANDS upper", ref["bollinger"]["upper"], upper)
        report("BBANDS middle", ref["bollinger"]["middle"], middle)
        report("BBANDS lower", ref["bollinger"]["lower"], lower)
        print("  -- MACD / STOCH / ADX --")
        macd, signal, hist = talib.MACD(c, 12, 26, 9)
        report("MACD macd", ref["macd"]["macd"], macd)
        report("MACD signal", ref["macd"]["signal"], signal)
        report("MACD histogram", ref["macd"]["histogram"], hist)
        slowk, slowd = talib.STOCH(h, l, c, 14, 3, 0, 3, 0)
        report("STOCH k (slowk)", ref["stochastic"]["k"], slowk)
        report("STOCH d (slowd)", ref["stochastic"]["d"], slowd)
        report("ADX(14)", ref["adx"]["adx"], talib.ADX(h, l, c, 14))
        report("ADX +DI", ref["adx"]["plusDi"], talib.PLUS_DI(h, l, c, 14))
        report("ADX -DI", ref["adx"]["minusDi"], talib.MINUS_DI(h, l, c, 14))
        print("  -- PSAR (quy tac clamp/flip theo ADR-0004) --")
        sar = talib.SAR(h, l, 0.02, 0.2)
        report("PSAR", ref["psar"]["value"], sar)
        # PSAR: dem so nen khac nhau > 1e-6 va lan dau tien khop lien tuc
        diffs = [
            i
            for i, (a, b) in enumerate(zip(ref["psar"]["value"], sar))
            if a is not None and not np.isnan(b) and abs(a - b) > 1e-6
        ]
        print(f"  PSAR: {len(diffs)} nen lech > 1e-6 / 5000; nen lech dau: "
              f"{diffs[0] + 1 if diffs else '-'}, nen lech cuoi: "
              f"{diffs[-1] + 1 if diffs else '-'}")
        # MACD signal: ca TA-Lib va GD2 deu bat dau nen 34 (ADR-0004
        # quyet dinh 3). Gia tri tai nen 34 lech nhau vi seed = TB 9
        # gia tri macd dau, ma macd cua TA-Lib lech transient do seed
        # noi bo cua ham MACD TA-Lib (quyet dinh 4) — lech giam dan
        # va duoi 1e-6 tu nen ~100 (xem bao cao chi tiet).
        sig_first_talib = first_idx(signal)
        sig_first_ref = first_idx(ref["macd"]["signal"])
        print(f"  MACD signal: TA-Lib bat dau nen {sig_first_talib + 1}, "
              f"GD2 bat dau nen {sig_first_ref + 1}; "
              f"gia tri tai nen 34: TA-Lib {signal[sig_first_talib]:.6f}, "
              f"GD2 {ref['macd']['signal'][sig_first_ref]:.6f}")
    except ImportError:
        print("  TA-Lib chua cai duoc — bo qua.")

    print("== pandas-ta vs tham chieu GD2 ==")
    try:
        import pandas as pd
        import pandas_ta as pta  # noqa: F401

        df = pd.DataFrame({"open": o, "high": h, "low": l, "close": c, "volume": v})
        report("SMA(20)", ref["sma"]["value"], df.ta.sma(length=20).to_numpy())
        report("EMA(21)", ref["ema"]["value"], df.ta.ema(length=21).to_numpy())
        report("ATR(14)", ref["atr"]["value"], df.ta.atr(length=14).to_numpy())
        report("RSI(14)", ref["rsi"]["value"], df.ta.rsi(length=14).to_numpy())
        bb = df.ta.bbands(length=20, std=2)
        report("BBANDS upper", ref["bollinger"]["upper"], bb["BBU_20_2.0_2.0"].to_numpy())
        report("BBANDS middle", ref["bollinger"]["middle"], bb["BBM_20_2.0_2.0"].to_numpy())
        report("BBANDS lower", ref["bollinger"]["lower"], bb["BBL_20_2.0_2.0"].to_numpy())
        m = df.ta.macd(fast=12, slow=26, signal=9)
        report("MACD macd", ref["macd"]["macd"], m["MACD_12_26_9"].to_numpy())
        report("MACD signal", ref["macd"]["signal"], m["MACDs_12_26_9"].to_numpy())
        report("MACD histogram", ref["macd"]["histogram"], m["MACDh_12_26_9"].to_numpy())
        st = df.ta.stoch(k=14, d=3, smooth_k=3)
        report("STOCH k", ref["stochastic"]["k"], st["STOCHk_14_3_3"].to_numpy())
        report("STOCH d", ref["stochastic"]["d"], st["STOCHd_14_3_3"].to_numpy())
        ax = df.ta.adx(length=14)
        report("ADX(14)", ref["adx"]["adx"], ax["ADX_14"].to_numpy())
        report("ADX +DI", ref["adx"]["plusDi"], ax["DMP_14"].to_numpy())
        report("ADX -DI", ref["adx"]["minusDi"], ax["DMN_14"].to_numpy())
        ps = df.ta.psar(af=0.02, max_af=0.2)
        psar_col = [col for col in ps.columns if col.startswith("PSARl_")][0]
        report("PSAR (long)", ref["psar"]["value"], ps[psar_col].to_numpy())
        # VWAP: pandas-ta vwap can chi so thoi gian; bo qua (khac phien UTC).
        print("  (VWAP / SuperTrend / Pivot / Liquidity / Order Block: "
              "pandas-ta khong co tuong duong truc tiep — khong doi chieu)")
    except ImportError:
        print("  pandas-ta chua cai duoc — bo qua. Cai trong venv: "
              "python3 -m venv /tmp/pta_venv && /tmp/pta_venv/bin/pip install pandas-ta")


if __name__ == "__main__":
    main()
