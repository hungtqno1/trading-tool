#!/usr/bin/env python3
"""Tham chieu DOC LAP cho 15 chi bao chuan GoldPulse — Giai doan 2.

Viet TU DAC TA `docs/gd2-indicator-spec.md` muc 4 (khong doc code
TypeScript). Day la ground truth de doi chieu code TypeScript qua
`packages/indicators/src/reference.test.ts`.

Chay tu repo root:

    python3 fixtures/reference/reference.py

Doc fixture `fixtures/xauusd_m1_5000.csv` (5000 nen M1), ghi gia tri ky
vong ra `fixtures/reference/expected_5000.json` dang:

    {"meta": {...}, "values": {<id>: {<key>: [v | null, ... x5000]}}}

Tham so mac dinh (theo dac ta muc 4 / tai lieu thiet ke muc 7):
SMA 20, EMA 21, EMA Cloud 21/55, SuperTrend ATR 10 x3, PSAR af 0.02 /
step 0.02 / max 0.2, VWAP phien UTC, Bollinger 20 / 2 sigma, ATR 14,
RSI 14 (MA 9), Stochastic 14/3/3, MACD 12/26/9, ADX 14, Pivot Classic
ngay, Liquidity fractal 5, Order Block displacement 1.5 x ATR.

QUY UOC RIENG CAN CHU Y (da lua chon ro rang, ghi de dieu phoi vien
trong tai neu agent implement hieu khac):

1. MACD signal: seed = SMA cua 9 gia tri macd dau tien (nen 26..34);
   seed NAY CHINH LA gia tri signal tai nen 34. Signal khac null tu
   nen 34; tu nen 35 tro di signal = macd*k + signal_prev*(1-k).
   (ADR-0004 quyet dinh 3; ban dac ta truoc ghi nham 35.)

2. ADX: TR/+DM/-DM tai nen 1 coi bang 0; seed lam min Wilder = trung
   binh 14 gia tri dau (nen 1..14), gia tri lam min dau tien tai nen
   14; plusDi/minusDi khac null tu nen 15; seed adx = SMA cua 14 gia
   tri DX dau tien (nen 15..28), adx khac null tu nen 28 (ADR-0004
   quyet dinh 1 — khop TA-Lib toi ~4e-14).

3. Liquidity / Order Block — thu tu xu ly trong moi nen (commit):
   (a) quet / het hieu luc cac muc/OB dang hoat dong theo close cua
       nen hien tai; (b) kiem tra break doi voi swing GAN NHAT DA DUOC
       XAC NHAN TRUOC nen nay (khong tinh swing vua duoc xac nhan o
       nen nay — nen xac nhan khong the pha chinh swing do vi
       close <= high cua nen xac nhan <= high cua tam swing);
   (c) xac nhan swing moi (tam i = nen hien tai - 2).
   Mot swing chi gay break 1 lan (danh dau da-pha ngay o lan break
   dau tien, ke ca khi displacement < 1.5*ATR nen khong tao OB).
   Tim nen giam/tang: nen giam/tang GAN NHAT truoc nen break (khong
   gioi han cua so, khong tinh nen break). Chi xet swing DA XAC NHAN.
   Output la muc/OB dang hoat dong GAN NHAT; neu muc gan nhat bi
   quet/het hieu luc thi roi ve muc dang hoat dong gan nhat truoc do
   (neu con).

4. Pivot: muc cua ngay truoc chi co tu nen dau tien cua ngay 2 tro di;
   trong ngay 1 toan null. Ngay tinh theo UTC.

5. ATR: TR chi ton tai tu nen 2 (can gia dong nen truoc); seed ATR(N)
   = trung binh N TR dau (nen 2..N+1); ATR khac null tu nen N+1
   (ATR(14) tu nen 15, ATR(10) tu nen 11). Ap dung cung quy uoc cho
   ATR noi bo trong SuperTrend va Order Block (ADR-0004 quyet dinh 2).

6. PSAR: nen tinh dau tien (nen 3) KHONG clamp; kiem tra dao chieu
   tren SAR DA CLAMP voi so sanh bao gom bang (uptrend dao khi
   low <= SAR, downtrend dao khi high >= SAR); khi dao, SAR moi = EP
   (da cap nhat voi cuc tri nen hien tai neu co) (ADR-0004 quyet
   dinh 5).
"""

import csv
import json
import math
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
FIXTURE = REPO / "fixtures" / "xauusd_m1_5000.csv"
OUT = HERE / "expected_5000.json"

# --- Tham so mac dinh (dac ta muc 4) ---------------------------------------
P = {
    "sma": {"period": 20},
    "ema": {"period": 21},
    "ema-cloud": {"fast": 21, "slow": 55},
    "supertrend": {"atrPeriod": 10, "multiplier": 3.0},
    "psar": {"af": 0.02, "step": 0.02, "max": 0.2},
    "vwap": {"session": "UTC"},
    "bollinger": {"period": 20, "stdDev": 2.0},
    "atr": {"period": 14},
    "rsi": {"period": 14, "signalMa": 9},
    "stochastic": {"kPeriod": 14, "smooth": 3, "dPeriod": 3},
    "macd": {"fast": 12, "slow": 26, "signal": 9},
    "adx": {"period": 14},
    "pivot": {},
    "liquidity": {"fractal": 5},
    "order-block": {"displacementAtr": 1.5},
}

INDICATOR_IDS = list(P.keys())


def load_candles(path: Path):
    with path.open(newline="") as f:
        rows = list(csv.DictReader(f))
    return [
        {
            "ts": int(r["ts"]),
            "o": float(r["open"]),
            "h": float(r["high"]),
            "l": float(r["low"]),
            "c": float(r["close"]),
            "v": float(r["volume"]),
        }
        for r in rows
    ]


def nulls(n: int):
    return [None] * n


# --- Cac ham phu ------------------------------------------------------------
def sma_series(values, period: int):
    """SMA; None truoc nen `period` (chi so period-1)."""
    n = len(values)
    out = nulls(n)
    s = 0.0
    for i, v in enumerate(values):
        s += v
        if i >= period:
            s -= values[i - period]
        if i >= period - 1:
            out[i] = s / period
    return out


def ema_series(values, period: int):
    """EMA, seed = SMA cua `period` gia tri dau; EMA tai nen `period` = seed."""
    n = len(values)
    out = nulls(n)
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


def wilder_smooth(values, period: int):
    """Lam min Wilder: seed = trung binh `period` gia tri dau tien (chi so
    0..period-1), sau do (prev*(period-1)+v)/period. Output tu chi so
    period-1. Dung cho ATR / RSI avg / ADX smoothed / DX."""
    n = len(values)
    out = nulls(n)
    prev = None
    for i, v in enumerate(values):
        if i < period - 1:
            continue
        if i == period - 1:
            prev = sum(values[:period]) / period
        else:
            prev = (prev * (period - 1) + v) / period
        out[i] = prev
    return out


def true_ranges(candles):
    """TR tung nen. Nen 1 coi TR = 0 (chua co nen truoc): dung de seed
    ADX (ADR-0004 quyet dinh 1). ATR KHONG dung TR nen 1 — cac ham ATR
    goi wilder_smooth(tr[1:], N) roi chen None o dau (seed nen 2..N+1)."""
    tr = []
    for i, c in enumerate(candles):
        if i == 0:
            tr.append(0.0)
        else:
            pc = candles[i - 1]["c"]
            tr.append(max(c["h"] - c["l"], abs(c["h"] - pc), abs(c["l"] - pc)))
    return tr


# --- Từng chỉ báo (mục 4) ---------------------------------------------------
def calc_sma(candles):
    n = len(candles)
    close = [c["c"] for c in candles]
    return {"value": sma_series(close, P["sma"]["period"])}


def calc_ema(candles):
    close = [c["c"] for c in candles]
    return {"value": ema_series(close, P["ema"]["period"])}


def calc_ema_cloud(candles):
    close = [c["c"] for c in candles]
    return {
        "fast": ema_series(close, P["ema-cloud"]["fast"]),
        "slow": ema_series(close, P["ema-cloud"]["slow"]),
    }


def calc_atr(candles):
    # TR chi tu nen 2; seed = trung binh N TR dau (nen 2..N+1), ATR khac
    # null tu nen N+1 (ATR(14) tu nen 15) — ADR-0004 quyet dinh 2.
    tr = true_ranges(candles)
    return {"value": [None] + wilder_smooth(tr[1:], P["atr"]["period"])}


def calc_supertrend(candles):
    n = len(candles)
    # ATR(10) theo quy uoc ADR-0004 (TR tu nen 2): khac null tu nen 11.
    atr_vals = [None] + wilder_smooth(
        true_ranges(candles)[1:], P["supertrend"]["atrPeriod"]
    )
    mult = P["supertrend"]["multiplier"]
    value, direction = nulls(n), nulls(n)
    prev_upper = prev_lower = None
    prev_close = None
    trend = 1
    for i, c in enumerate(candles):
        a = atr_vals[i]
        if a is None:
            prev_close = c["c"]
            continue
        hl2 = (c["h"] + c["l"]) / 2.0
        basic_upper = hl2 + mult * a
        basic_lower = hl2 - mult * a
        if prev_upper is None:  # nen dau tien tinh duoc (nen 11)
            trend = 1
            prev_upper, prev_lower = basic_upper, basic_lower
        else:
            if basic_upper < prev_upper or prev_close > prev_upper:
                prev_upper = basic_upper
            if basic_lower > prev_lower or prev_close < prev_lower:
                prev_lower = basic_lower
            if trend == 1 and c["c"] <= prev_upper:
                trend = -1
            elif trend == -1 and c["c"] >= prev_lower:
                trend = 1
        value[i] = prev_lower if trend == 1 else prev_upper
        direction[i] = trend
        prev_close = c["c"]
    return {"value": value, "dir": direction}


def calc_psar(candles):
    """PSAR Wilder, khoi tao theo dac ta muc 4; quy tac clamp/flip theo
    ADR-0004 quyet dinh 5 (da xac minh khop TA-Lib toi ~5e-13)."""
    n = len(candles)
    value = nulls(n)
    if n < 2:
        return {"value": value}
    af0 = P["psar"]["af"]
    step = P["psar"]["step"]
    max_af = P["psar"]["max"]
    # Khoi tao tu 2 nen dong dau tien (chi so 0, 1).
    if candles[1]["c"] >= candles[0]["c"]:
        trend_up = True
        sar = candles[0]["l"]
        ep = max(candles[0]["h"], candles[1]["h"])
    else:
        trend_up = False
        sar = candles[0]["h"]
        ep = min(candles[0]["l"], candles[1]["l"])
    af = step
    value[1] = sar  # khac null tu nen 2
    for i in range(2, n):
        c = candles[i]
        sar = sar + af * (ep - sar)
        # Clamp theo cuc tri 2 nen truoc, NHUNG khong dung nen khoi tao
        # (nen 1) lam moc: nen tinh dau tien (nen 3, i == 2) KHONG clamp.
        if trend_up:
            if i > 2:
                sar = min(sar, candles[i - 1]["l"], candles[i - 2]["l"])
            if c["h"] > ep:
                ep = c["h"]
                af = min(af + step, max_af)
            # Dao chieu tren SAR DA CLAMP, so sanh BAO GOM BANG.
            if c["l"] <= sar:
                trend_up = False
                sar = ep  # ep da cap nhat voi high nen hien tai neu co
                ep = c["l"]
                af = step
        else:
            if i > 2:
                sar = max(sar, candles[i - 1]["h"], candles[i - 2]["h"])
            if c["l"] < ep:
                ep = c["l"]
                af = min(af + step, max_af)
            if c["h"] >= sar:
                trend_up = True
                sar = ep
                ep = c["h"]
                af = step
        value[i] = sar
    return {"value": value}


def calc_vwap(candles):
    n = len(candles)
    value = nulls(n)
    day = None
    cum_pv = 0.0
    cum_v = 0.0
    for i, c in enumerate(candles):
        d = datetime.fromtimestamp(c["ts"] / 1000, tz=timezone.utc).date()
        if d != day:  # doi ngay UTC -> reset phien
            day = d
            cum_pv = 0.0
            cum_v = 0.0
        typical = (c["h"] + c["l"] + c["c"]) / 3.0
        cum_pv += typical * c["v"]
        cum_v += c["v"]
        value[i] = cum_pv / cum_v if cum_v != 0 else None
    return {"value": value}


def calc_bollinger(candles):
    n = len(candles)
    close = [c["c"] for c in candles]
    period = P["bollinger"]["period"]
    sd_mult = P["bollinger"]["stdDev"]
    middle = sma_series(close, period)
    upper, lower = nulls(n), nulls(n)
    for i in range(n):
        if middle[i] is None:
            continue
        window = close[i - period + 1 : i + 1]
        mean = middle[i]
        var = sum((x - mean) ** 2 for x in window) / period  # do lech chuan QUAN THE
        sd = math.sqrt(var)
        upper[i] = mean + sd_mult * sd
        lower[i] = mean - sd_mult * sd
    return {"upper": upper, "middle": middle, "lower": lower}


def calc_rsi(candles):
    n = len(candles)
    period = P["rsi"]["period"]
    ma_period = P["rsi"]["signalMa"]
    changes = [0.0] * n
    for i in range(1, n):
        changes[i] = candles[i]["c"] - candles[i - 1]["c"]
    gains = [max(x, 0.0) for x in changes]
    losses = [max(-x, 0.0) for x in changes]
    # avgGain/avgLoss: seed = trung binh N gain/loss dau tien (nen 2..N+1,
    # tuc chi so 1..N); Wilder sau do. wilder_smooth tren gains[1:] cho
    # ket qua tai chi so goc i.
    avg_gain = wilder_smooth(gains[1:], period)
    avg_loss = wilder_smooth(losses[1:], period)
    value = nulls(n)
    for j in range(len(avg_gain)):
        i = j + 1
        if avg_gain[j] is None:
            continue
        ag, al = avg_gain[j], avg_loss[j]
        if al == 0 and ag > 0:
            value[i] = 100.0
        elif ag == 0 and al > 0:
            value[i] = 0.0
        elif ag == 0 and al == 0:
            value[i] = 50.0
        else:
            rs = ag / al
            value[i] = 100.0 - 100.0 / (1.0 + rs)
    # ma = SMA(9) cua cac gia tri RSI (chi tinh tren cac gia tri khac null).
    ma = nulls(n)
    rsi_vals = [v for v in value if v is not None]
    ma_filled = sma_series(rsi_vals, ma_period)
    for k, mv in enumerate(ma_filled):
        if mv is not None:
            # gia tri RSI thu k (0-based trong rsi_vals) ung voi chi so
            # goc: RSI dau tien o chi so `period` (nen 15).
            ma[period + k] = mv
    return {"value": value, "ma": ma}


def calc_stochastic(candles):
    n = len(candles)
    k_period = P["stochastic"]["kPeriod"]
    smooth = P["stochastic"]["smooth"]
    d_period = P["stochastic"]["dPeriod"]
    raw_k = nulls(n)
    for i in range(n):
        if i < k_period - 1:
            continue
        window = candles[i - k_period + 1 : i + 1]
        ll = min(c["l"] for c in window)
        hh = max(c["h"] for c in window)
        raw_k[i] = 50.0 if hh == ll else 100.0 * (candles[i]["c"] - ll) / (hh - ll)
    # k = SMA(smooth) cua rawK; d = SMA(dPeriod) cua k. Chi tinh tren cac
    # gia tri khac null, giu nguyen vi tri chi so goc.
    k = _sma_skip_null(raw_k, smooth)
    d = _sma_skip_null(k, d_period)
    return {"k": k, "d": d}


def _sma_skip_null(values, period: int):
    """SMA tren chuoi co null: bo qua null, ket qua dat tai vi tri cua gia
    tri thu `period` (tinh tu gia tri khac null dau tien)."""
    n = len(values)
    out = nulls(n)
    idx = [i for i, v in enumerate(values) if v is not None]
    if len(idx) < period:
        return out
    s = 0.0
    for j, i in enumerate(idx):
        s += values[i]
        if j >= period:
            s -= values[idx[j - period]]
        if j >= period - 1:
            out[i] = s / period
    return out


def calc_macd(candles):
    n = len(candles)
    close = [c["c"] for c in candles]
    fast = P["macd"]["fast"]
    slow = P["macd"]["slow"]
    sig = P["macd"]["signal"]
    ema_fast = ema_series(close, fast)
    ema_slow = ema_series(close, slow)
    macd = nulls(n)
    for i in range(n):
        if ema_fast[i] is not None and ema_slow[i] is not None:
            macd[i] = ema_fast[i] - ema_slow[i]
    # signal: seed = SMA cua 9 gia tri macd dau tien (nen 26..34, chi so
    # 25..33); seed NAY CHINH LA gia tri signal tai nen 34 (chi so 33);
    # tu nen 35 tro di signal = macd*k + signal_prev*(1-k) — ADR-0004
    # quyet dinh 3 (xem ghi chu 1 o dau file).
    signal = nulls(n)
    k = 2.0 / (sig + 1)
    first_macd = [v for v in macd if v is not None]
    seed = sum(first_macd[:sig]) / sig
    signal[slow - 1 + sig - 1] = seed  # chi so 33 = nen 34
    prev = seed
    for i in range(slow - 1 + sig, n):  # tu chi so 34 = nen 35
        prev = macd[i] * k + prev * (1.0 - k)
        signal[i] = prev
    histogram = nulls(n)
    for i in range(n):
        if macd[i] is not None and signal[i] is not None:
            histogram[i] = macd[i] - signal[i]
    return {"macd": macd, "signal": signal, "histogram": histogram}


def calc_adx(candles):
    n = len(candles)
    period = P["adx"]["period"]
    tr = true_ranges(candles)
    plus_dm = [0.0] * n
    minus_dm = [0.0] * n
    for i in range(1, n):
        up = candles[i]["h"] - candles[i - 1]["h"]
        down = candles[i - 1]["l"] - candles[i]["l"]
        plus_dm[i] = up if (up > 0 and up > down) else 0.0
        minus_dm[i] = down if (down > 0 and down > up) else 0.0
    # Lam min Wilder: seed = trung binh 14 gia tri dau KE CA nen 1 (= 0),
    # tuc chi so 0..13; gia tri lam min dau tien tai nen 14 (chi so 13);
    # plusDi/minusDi khac null tu nen 15 (chi so 14) — ADR-0004 quyet
    # dinh 1. wilder_smooth tren toan bo mang cho dung quy uoc nay
    # (seed chi so 0..13, output dau tai chi so 13; gia tri tai chi so
    # 13 chi lam "prev" cho buoc Wilder o nen 15).
    s_tr = wilder_smooth(tr, period)
    s_plus = wilder_smooth(plus_dm, period)
    s_minus = wilder_smooth(minus_dm, period)
    plus_di, minus_di, dx = nulls(n), nulls(n), nulls(n)
    for i in range(period, n):  # tu chi so 14 = nen 15
        plus_di[i] = 100.0 * s_plus[i] / s_tr[i]
        minus_di[i] = 100.0 * s_minus[i] / s_tr[i]
        denom = plus_di[i] + minus_di[i]
        dx[i] = 0.0 if denom == 0 else 100.0 * abs(plus_di[i] - minus_di[i]) / denom
    # adx = lam min Wilder cua DX, seed SMA cua 14 gia tri DX dau tien
    # (nen 15..28); adx[27] (nen 28) = seed.
    adx = _wilder_skip_null(dx, period)
    return {"adx": adx, "plusDi": plus_di, "minusDi": minus_di}


def _wilder_skip_null(values, period: int):
    """Wilder smoothing tren chuoi co null (giong _sma_skip_null nhung
    cong thuc Wilder); seed = trung binh `period` gia tri khac null dau
    tien, output tai chinh gia tri do."""
    n = len(values)
    out = nulls(n)
    idx = [i for i, v in enumerate(values) if v is not None]
    if len(idx) < period:
        return out
    prev = sum(values[i] for i in idx[:period]) / period
    out[idx[period - 1]] = prev
    for j in range(period, len(idx)):
        i = idx[j]
        prev = (prev * (period - 1) + values[i]) / period
        out[i] = prev
    return out


def calc_pivot(candles):
    n = len(candles)
    keys = ["p", "r1", "r2", "r3", "s1", "s2", "s3"]
    out = {k: nulls(n) for k in keys}
    day = None
    day_h = day_l = day_c = None
    prev_levels = None
    for i, c in enumerate(candles):
        d = datetime.fromtimestamp(c["ts"] / 1000, tz=timezone.utc).date()
        if d != day:
            if day is not None:
                # Ngay truoc da dong du -> tinh muc cho ngay moi.
                h, lo, cl = day_h, day_l, day_c
                p = (h + lo + cl) / 3.0
                prev_levels = {
                    "p": p,
                    "r1": 2 * p - lo,
                    "s1": 2 * p - h,
                    "r2": p + (h - lo),
                    "s2": p - (h - lo),
                    "r3": h + 2 * (p - lo),
                    "s3": lo - 2 * (h - p),
                }
            day = d
            day_h, day_l = c["h"], c["l"]
        else:
            day_h = max(day_h, c["h"])
            day_l = min(day_l, c["l"])
        day_c = c["c"]
        if prev_levels is not None:
            for k in keys:
                out[k][i] = prev_levels[k]
    return out


def _swing_centers(candles):
    """Tra ve 2 set chi so tam: swing high / swing low (fractal 5).
    Tam i: high[i] > high[i-1], high[i] > high[i-2], high[i] >= high[i+1],
    high[i] >= high[i+2] (low doi dau)."""
    n = len(candles)
    highs, lows = set(), set()
    for i in range(2, n - 2):
        h, l = candles[i]["h"], candles[i]["l"]
        if (
            h > candles[i - 1]["h"]
            and h > candles[i - 2]["h"]
            and h >= candles[i + 1]["h"]
            and h >= candles[i + 2]["h"]
        ):
            highs.add(i)
        if (
            l < candles[i - 1]["l"]
            and l < candles[i - 2]["l"]
            and l <= candles[i + 1]["l"]
            and l <= candles[i + 2]["l"]
        ):
            lows.add(i)
    return highs, lows


def calc_liquidity(candles):
    """Swing high/low dang hoat dong gan nhat (null neu chua co)."""
    n = len(candles)
    highs, lows = _swing_centers(candles)
    out_h, out_l = nulls(n), nulls(n)
    active_h: list[tuple[int, float]] = []  # (chi so tam, muc)
    active_l: list[tuple[int, float]] = []
    for i, c in enumerate(candles):
        # (a) quet: close vuot muc -> muc het hoat dong.
        active_h = [(j, lv) for (j, lv) in active_h if not (c["c"] > lv)]
        active_l = [(j, lv) for (j, lv) in active_l if not (c["c"] < lv)]
        # (c) xac nhan swing moi: tam i-2 duoc xac nhan khi commit nen i.
        j = i - 2
        if j in highs:
            active_h.append((j, candles[j]["h"]))
        if j in lows:
            active_l.append((j, candles[j]["l"]))
        out_h[i] = active_h[-1][1] if active_h else None
        out_l[i] = active_l[-1][1] if active_l else None
    return {"swingHigh": out_h, "swingLow": out_l}


def calc_order_block(candles):
    """OB dang hoat dong gan nhat moi phia. Quy uoc xem ghi chu 3."""
    n = len(candles)
    # ATR(14) theo quy uoc ADR-0004 (TR tu nen 2): khac null tu nen 15.
    atr_vals = [None] + wilder_smooth(true_ranges(candles)[1:], P["atr"]["period"])
    disp_mult = P["order-block"]["displacementAtr"]
    highs, lows = _swing_centers(candles)
    buy_top, buy_bottom = nulls(n), nulls(n)
    sell_top, sell_bottom = nulls(n), nulls(n)
    # Swing gan nhat da xac nhan: (chi so tam, muc, da_pha?)
    last_h: list = [None, None, False]  # [idx, level, consumed]
    last_l: list = [None, None, False]
    active_buy: list[dict] = []  # {top, bottom}
    active_sell: list[dict] = []
    for i, c in enumerate(candles):
        # (a) OB het hieu luc khi close xuyen qua hop.
        active_buy = [ob for ob in active_buy if not (c["c"] < ob["bottom"])]
        active_sell = [ob for ob in active_sell if not (c["c"] > ob["top"])]
        # (b) break doi voi swing gan nhat DA XAC NHAN truoc nen nay.
        if last_h[0] is not None and not last_h[2] and c["c"] > last_h[1]:
            last_h[2] = True
            down_idx = _last_down_before(candles, i)
            if down_idx is not None and atr_vals[i] is not None:
                disp = c["c"] - candles[down_idx]["l"]
                if disp >= disp_mult * atr_vals[i]:
                    active_buy.append(
                        {"top": candles[down_idx]["h"], "bottom": candles[down_idx]["l"]}
                    )
        if last_l[0] is not None and not last_l[2] and c["c"] < last_l[1]:
            last_l[2] = True
            up_idx = _last_up_before(candles, i)
            if up_idx is not None and atr_vals[i] is not None:
                disp = candles[up_idx]["h"] - c["c"]
                if disp >= disp_mult * atr_vals[i]:
                    active_sell.append(
                        {"top": candles[up_idx]["h"], "bottom": candles[up_idx]["l"]}
                    )
        # (c) xac nhan swing moi (tam i-2).
        j = i - 2
        if j in highs:
            last_h = [j, candles[j]["h"], False]
        if j in lows:
            last_l = [j, candles[j]["l"], False]
        if active_buy:
            buy_top[i] = active_buy[-1]["top"]
            buy_bottom[i] = active_buy[-1]["bottom"]
        if active_sell:
            sell_top[i] = active_sell[-1]["top"]
            sell_bottom[i] = active_sell[-1]["bottom"]
    return {
        "buyTop": buy_top,
        "buyBottom": buy_bottom,
        "sellTop": sell_top,
        "sellBottom": sell_bottom,
    }


def _last_down_before(candles, i: int):
    """Chi so nen GIAM (close < open) gan nhat truoc nen i, hoac None."""
    for j in range(i - 1, -1, -1):
        if candles[j]["c"] < candles[j]["o"]:
            return j
    return None


def _last_up_before(candles, i: int):
    """Chi so nen TANG (close > open) gan nhat truoc nen i, hoac None."""
    for j in range(i - 1, -1, -1):
        if candles[j]["c"] > candles[j]["o"]:
            return j
    return None


CALCULATORS = {
    "sma": calc_sma,
    "ema": calc_ema,
    "ema-cloud": calc_ema_cloud,
    "supertrend": calc_supertrend,
    "psar": calc_psar,
    "vwap": calc_vwap,
    "bollinger": calc_bollinger,
    "atr": calc_atr,
    "rsi": calc_rsi,
    "stochastic": calc_stochastic,
    "macd": calc_macd,
    "adx": calc_adx,
    "pivot": calc_pivot,
    "liquidity": calc_liquidity,
    "order-block": calc_order_block,
}


def compute_all(candles):
    return {ind: CALCULATORS[ind](candles) for ind in INDICATOR_IDS}


def first_non_null(values):
    for i, v in enumerate(values):
        if v is not None:
            return i + 1  # so nen (1-based)
    return None


def main() -> None:
    candles = load_candles(FIXTURE)
    assert len(candles) == 5000, f"ky vong 5000 nen, duoc {len(candles)}"
    values = compute_all(candles)
    for ind, keys in values.items():
        for k, arr in keys.items():
            assert len(arr) == 5000, f"{ind}.{k}: {len(arr)}"
    meta = {
        "fixture": "xauusd_m1_5000.csv",
        "candles": 5000,
        "generated_by": "fixtures/reference/reference.py",
        "spec": "docs/gd2-indicator-spec.md (muc 4)",
        "note": "Du lieu random walk mau, KHONG phai gia that.",
        "defaults": P,
        "first_non_null_candle": {
            ind: {k: first_non_null(arr) for k, arr in keys.items()}
            for ind, keys in values.items()
        },
    }
    with OUT.open("w") as f:
        json.dump({"meta": meta, "values": values}, f)
    print(f"expected_5000.json: {len(candles)} nen, {len(values)} chi bao")
    for ind, keys in values.items():
        print(
            " ",
            ind,
            {k: f"nen {first_non_null(a)}" for k, a in keys.items()},
        )


if __name__ == "__main__":
    main()
