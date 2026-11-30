#!/usr/bin/env python3
"""Module dung chung — Vong cai thien AI 2, GoldPulse Desktop (Buoc A).

Muc dich: moi agent thu nghiem (B1/B2/B3) dung CHUNG mot dinh nghia du
lieu, dac trung, validity mask va chia fold — tranh moi nguoi tu dinh
nghia khac nhau roi ket qua khong so sanh duoc.

TAI DUNG (khong viet lai logic):
  - 10 dac trung goc + 4 dac trung mo rong, validity mask loai nen dong
    cua vang, ham is_closed: tu scripts/train_ai_trend_v2.py (import
    truc tiep; file do chi chay main() khi __main__).
  - Chi bao chuan: fixtures/reference/reference.py (qua v2).

QUY TAC BAT BUOC KHI DUNG MODULE NAY (xem ADR-0008 + ADR-0011):
  - Moi lua chon mo hinh chi duoc quyet tren VALIDATION cua fold.
  - Held-out cua fold chi danh gia MOT LAN cho cau hinh da chot.
  - Mau train phai co nhan (close[t+H]) hoan toan truoc ranh gioi val;
    mau val phai co nhan truoc ranh gioi held-out (khong de nhan lan
    qua ranh gioi). Ham fold_sample_masks() da ap dung quy tac nay.
  - Chuan hoa (mean/std) chi tinh tren mau TRAIN cua fold dang xet.
  - Cua so dong cua vang Fri 22:00 -> Sun 22:00 UTC: mau chi hop le khi
    khong co nen nao trong [t-lookback, t+H] roi vao cua so do
    (lookback = 54 bo co ban, 224 bo mo rong). BTC/ETH giao dich 24/7
    nen validity_mask = True toan bo (van kiem tra dong bang gia rieng).

Du lieu (xem fixtures/ai2_manifest.json):
  - fixtures/btcusdt_m1_2y.csv, fixtures/ethusdt_m1_2y.csv:
    nen M1 that Binance public REST, 2024-11-30 -> 2026-11-29 UTC.
  - fixtures/xauusd_m1_45d.csv: vang 45 ngay (15/10-29/11/2026).
  - fixtures/xauusd_m1_multiyear.csv: vang NHIEU NAM (2 nam,
    08/11/2024 -> 30/11/2026, 915.000 nen, Twelve Data) — them
    2026-11-30 (Buoc A-vang). File nay CO LO HONG THOI GIAN THAT
    (6.939 lo >60s): khong duoc gia dinh luoi M1 lien tuc. Dung
    gold_validity_mask() (lo hong theo timestamp that + cua so dong
    cua Fri 22:00-Sun 22:00 UTC) va gold_fold_sample_masks() (chia
    fold theo TIMESTAMP, khong theo chi so luoi) cho vang nhieu nam.
    Xem docs/ai-improvement-v2-data.md muc 5-6 (cap nhat).
    File nay sau do dai gap doi (Buoc A-vang-ext, cung ngay
    2026-11-30): 1.830.000 nen, 05/04/2022 -> 30/11/2026 (~4,6 nam),
    7.823 lo >60s — bo fold mo rong lay qua get_gold_folds_ext(),
    xem fixtures/ai2_gold_multiyear_ext_verification.json.
    File nay sau do dai toi DAU du lieu (Buoc A-vang-full, cung ngay
    2026-11-30): 2.530.315 nen, 06/04/2020 -> 30/11/2026 (~6,6 nam),
    8.659 lo >60s — bo fold DAY DU (CUOI CUNG) lay qua
    get_gold_folds_full(), xem
    fixtures/ai2_gold_multiyear_full_verification.json. Twelve Data
    khong co XAU/USD M1 truoc 2020-04-06 nen khong mo rong them duoc.

Cach dung:
    from scripts.ai2_common import load_candles, load_manifest, get_folds
    from scripts.ai2_common import build_features_labels, fold_sample_masks
    candles = load_candles("fixtures/btcusdt_m1_2y.csv")
    folds = get_folds()                       # 22 fold, dinh nghia chung
    X, y, idx, atr = build_features_labels(candles, horizon=5,
                                           extended=False, first_idx=54)
    tr, va, te = fold_sample_masks(idx, folds[0], horizon=5, lookback=54,
                                   valid=None)  # valid=None -> BTC/ETH
"""
import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import train_ai_trend_v2 as v2  # noqa: E402  (tai dung dac trung + mask)

# --- Tai dung truc tiep tu v2 (khong dinh nghia lai) ------------------------
is_closed = v2.is_closed
validity_mask = v2.validity_mask
build_features_labels = v2.build_features_labels
BASE_FEATURES = v2.BASE_FEATURES
EXTRA_FEATURES = v2.EXTRA_FEATURES
CLASSES = v2.CLASSES
SIDEWAYS_ATR = v2.SIDEWAYS_ATR
WARMUP = v2.WARMUP

MANIFEST_PATH = REPO / "fixtures" / "ai2_manifest.json"

BTC_2Y = REPO / "fixtures" / "btcusdt_m1_2y.csv"
ETH_2Y = REPO / "fixtures" / "ethusdt_m1_2y.csv"
GOLD_45D = REPO / "fixtures" / "xauusd_m1_45d.csv"
GOLD_MULTIYEAR = REPO / "fixtures" / "xauusd_m1_multiyear.csv"

MIN_MS = 60_000


def load_candles(path):
    """Doc CSV ts,open,high,low,close,volume -> list dict (giong v2)."""
    with Path(path).open(newline="") as f:
        return [
            {"ts": int(r["ts"]), "o": float(r["open"]), "h": float(r["high"]),
             "l": float(r["low"]), "c": float(r["close"]), "v": float(r["volume"])}
            for r in csv.DictReader(f)
        ]


def load_manifest(path=MANIFEST_PATH):
    with Path(path).open() as f:
        return json.load(f)


def get_folds(manifest=None):
    """Tra list fold (dinh nghia chung cua vong 2), moi fold la dict
    tu manifest: id, ranh gioi ISO UTC, chi so nen (tren luoi M1 chung
    bat dau 2024-11-30 00:00 UTC), che do thi truong tung held-out."""
    m = manifest or load_manifest()
    return m["folds"]


def get_gold_folds(manifest=None):
    """Tra list fold VANG (them 2026-11-30, Buoc A-vang): dinh nghia
    giong 22 fold BTC/ETH (12 tuan train + 4 tuan val + 4 tuan
    held-out, buoc nhay 4 tuan, rolling) nhung neo theo TIMESTAMP
    (moc = nen dau tien cua file vang nhieu nam, 2024-11-08 01:13 UTC)
    vi file vang co lo hong nen khong co luoi M1 chung. Moi fold co
    *_ts (epoch ms) + *_utc; dung gold_fold_sample_masks() de chia mau,
    khong dung fold_sample_masks() (chi so luoi)."""
    m = manifest or load_manifest()
    return m["gold_folds"]["folds"]


def get_gold_folds_ext(manifest=None):
    """Tra list fold VANG MO RONG 4,6 nam (them 2026-11-30, Buoc
    A-vang-ext): cung giao thuc Buoc A nhu get_gold_folds() (12 tuan
    train + 4 tuan val + 4 tuan held-out, buoc nhay 4 tuan, rolling,
    neo theo TIMESTAMP) nhung moc = nen dau tien cua file vang mo
    rong, 2022-04-05 03:11 UTC. Doc tu manifest["gold_folds_ext"].
    Luu y: ranh gioi lech so voi bo 22 fold 2 nam (moc neo khac) nen
    held-out hai bo TRUNG NHAU MOT PHAN theo thoi gian — KHONG cong
    don ket qua hai bo. Dung gold_fold_sample_masks() de chia mau."""
    m = manifest or load_manifest()
    return m["gold_folds_ext"]["folds"]


def get_gold_folds_full(manifest=None):
    """Tra list fold VANG DAY DU 6,6 nam, CUOI CUNG (them 2026-11-30,
    Buoc A-vang-full): cung giao thuc Buoc A nhu get_gold_folds()
    (12 tuan train + 4 tuan val + 4 tuan held-out, buoc nhay 4 tuan,
    rolling, neo theo TIMESTAMP) nhung moc = nen dau tien cua file
    vang day du, 2020-04-06 06:40 UTC. Doc tu manifest["gold_folds_full"].
    Twelve Data khong co XAU/USD M1 truoc 2020-04-06 nen bo nay khong
    mo rong them duoc. Ranh gioi lech so voi bo 22 fold 2 nam va bo 56
    fold 4,6 nam (moc neo khac) nen held-out ba bo TRUNG NHAU MOT PHAN
    theo thoi gian — KHONG cong don ket qua ba bo. Dung
    gold_fold_sample_masks() de chia mau."""
    m = manifest or load_manifest()
    return m["gold_folds_full"]["folds"]


def check_continuity(candles):
    """Tra list gap (ts_truoc, ts_sau, so_nen_thieu); rong = lien tuc."""
    gaps = []
    for a, b in zip(candles, candles[1:]):
        d = b["ts"] - a["ts"]
        if d != MIN_MS:
            gaps.append({"after_ts": a["ts"],
                         "after_iso": datetime.fromtimestamp(a["ts"] / 1000,
                                                             timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                         "next_ts": b["ts"],
                         "missing_candles": d // MIN_MS - 1})
    return gaps


def check_frozen_runs(candles, min_minutes=60):
    """Phat hien chuoi nen lien tiep co gia dong KHONG DOI (dau hieu
    filler / san dong cua / du lieu tong hop). Tra list run >= min_minutes.
    BTC/ETH ky vong: rong. Vang cuoi tuan: run dai (da biet, xem v2)."""
    close = [c["c"] for c in candles]
    runs = []
    start = 0
    for i in range(1, len(close) + 1):
        if i == len(close) or close[i] != close[start]:
            if i - start >= min_minutes:
                runs.append({
                    "start_iso": datetime.fromtimestamp(
                        candles[start]["ts"] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "end_iso": datetime.fromtimestamp(
                        candles[i - 1]["ts"] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "minutes": i - start,
                    "frozen_close": close[start]})
            start = i
    return runs


def fold_sample_masks(idx, fold, horizon, lookback=54, valid=None):
    """Chia mau (chi so trong mang idx) cua 1 fold thanh train/val/held-out.

    idx: mang chi so nen goc tra ve boi build_features_labels.
    fold: dict tu get_folds() (co train_start_idx, val_start_idx,
          heldout_start_idx, fold_end_idx — chi so NEN, khong phai mau).
    valid: boolean mask hop le (vang: validity_mask(...); BTC/ETH: None
           = tat ca hop le).
    Quy tac chong lan nhan qua ranh gioi (giong v2):
      train: idx + H < val_start_idx
      val:   val_start_idx <= idx  va  idx + H < heldout_start_idx
      held:  heldout_start_idx <= idx  va  idx + H < fold_end_idx
    Mau ngoai 3 vung hoac khong hop le (valid=False) khong thuoc tap nao.
    """
    ok = np.ones(len(idx), dtype=bool) if valid is None else np.asarray(valid, dtype=bool)
    tr = ok & (idx + horizon < fold["val_start_idx"])
    va = ok & (idx >= fold["val_start_idx"]) & (idx + horizon < fold["heldout_start_idx"])
    te = ok & (idx >= fold["heldout_start_idx"]) & (idx + horizon < fold["fold_end_idx"])
    # Chi lay mau trong pham vi fold (train bat dau tu train_start_idx).
    tr &= idx >= fold["train_start_idx"]
    return tr, va, te


def gold_gap_mask(candles, idx, horizon, lookback=54):
    """True neu cua so [t-lookback, t+H] cua mau KHONG cat qua bat ky
    lo hong thoi gian nao (>60 giay giua 2 nen lien tiep), xet theo
    TIMESTAMP THAT — khong gia dinh luoi M1 lien tuc.

    File vang nhieu nam co 6.939 lo hong that cua nguon Twelve Data
    (nghi ngay ~62 phut, dong cua cuoi tuan, lo rai rac 1-8 phut,
    ngung feed 14-17/04/2025). Neu cua so khong co lo nao thi cac
    nen trong cua so cach nhau dung 60.000 ms, nen dac trung / nhan
    tinh theo CHI SO (build_features_labels) trung voi tinh theo
    THOI GIAN cho mau hop le. Mau cat qua lo bi loai, khong noi suy.
    lo = idx - lookback, hi = idx + horizon: dem cac lo giua 2 nen
    lien tiep j -> j+1 voi j trong [lo, hi)."""
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    gap_after = np.zeros(len(ts), dtype=np.int64)
    gap_after[:-1] = (np.diff(ts) > MIN_MS).astype(np.int64)
    cs = np.concatenate([[0], np.cumsum(gap_after)])  # cs[i] = sum gap_after[:i]
    lo = np.maximum(np.asarray(idx) - lookback, 0)
    hi = np.asarray(idx) + horizon
    return (cs[hi] - cs[lo]) == 0


def gold_validity_mask(candles, idx, horizon, lookback=54):
    """Mask hop le DAY DU cho vang nhieu nam: True neu mau khong cat
    qua lo hong nao (gold_gap_mask) VA khong cham cua so dong cua
    Fri 22:00-Sun 22:00 UTC (validity_mask cua v2 — van can, vi file
    co 168.173 nen cuoi tuan: mot phan tu 04/2025, day du tu cuoi
    01/2026; khong chi o cua so 45 ngay). Dung mask nay (khong dung
    validity_mask don thuan) cho moi mau vang nhieu nam."""
    return (gold_gap_mask(candles, idx, horizon, lookback)
            & validity_mask(candles, idx, horizon, lookback))


def gold_fold_sample_masks(idx, ts, fold, horizon, valid=None):
    """Chia mau VANG cua 1 fold theo TIMESTAMP (khong theo chi so luoi
    M1, vi file vang co lo hong nen chi so nen khong ung voi thoi gian).

    idx: mang chi so nen goc tra ve boi build_features_labels.
    ts: mang timestamp (epoch ms) cua TOAN BO nen (candles), cung thu
        tu voi idx.
    fold: dict fold vang tu get_gold_folds() (co train_start_ts,
        val_start_ts, heldout_start_ts, fold_end_ts — epoch ms).
    valid: boolean mask hop le (vang nhieu nam: gold_validity_mask(...);
        None = tat ca hop le).
    Quy tac chong lan nhan qua ranh gioi (dich tu fold_sample_masks
    sang timestamp; t = ts cua mau, nhan o t+H):
      train: t >= train_start_ts  va  t + H < val_start_ts
      val:   t >= val_start_ts    va  t + H < heldout_start_ts
      held:  t >= heldout_start_ts va t + H < fold_end_ts
    Mau ngoai 3 vung hoac khong hop le (valid=False) khong thuoc tap nao.
    """
    t = np.asarray(ts, dtype=np.int64)[np.asarray(idx)]
    h_ms = horizon * MIN_MS
    ok = np.ones(len(idx), dtype=bool) if valid is None else np.asarray(valid, dtype=bool)
    tr = ok & (t >= fold["train_start_ts"]) & (t + h_ms < fold["val_start_ts"])
    va = ok & (t >= fold["val_start_ts"]) & (t + h_ms < fold["heldout_start_ts"])
    te = ok & (t >= fold["heldout_start_ts"]) & (t + h_ms < fold["fold_end_ts"])
    return tr, va, te


def classify_regime(close, atr, start_idx, end_idx, atr_pct_median):
    """Phan loai che do thi truong cua 1 doan [start_idx, end_idx) bang
    quy tac don gian, co the kiem chung (ghi trong manifest):
      ret = ln(close[cuoi] / close[dau]) — loi nhuan log ca doan
      sigma_d = do lech chuan loi nhuan log NGAY trong doan
      z = ret / (sigma_d * sqrt(so_ngay)) — do manh xu huong so voi
          bien dong ngau nhien ky vong trong cung khoang thoi gian
        |z| >= 2        -> xu huong manh (tang/giam theo dau ret)
        1 <= |z| < 2    -> xu huong (tang/giam)
        |z| < 1         -> di ngang
      bien dong: atr_pct = ATR_tb / close_tb * 100; 'cao' neu >
      trung vi atr_pct cua cac held-out cung symbol, nguoc lai 'thap'.
    Ghi chu ve lua chon: do doc EMA55 theo don vi ATR KHONG dung duoc
    cho cua so 4 tuan — EMA55 dich chuyen hang tram ATR trong 4 tuan
    (vi du BTC fold 1: 410 ATR) nen moi doan deu roi vao 'manh', mat
    kha nang phan biet. z-score tren moi truong theo ngay moi co
    nguong co y nghia thong ke.
    Tra dict {label, ret_pct, trend_z, atr_pct, volatility}.
    """
    seg_close = close[start_idx:end_idx]
    seg_atr = atr[start_idx:end_idx]
    ret = float(np.log(seg_close[-1] / seg_close[0]))
    ret_pct = float((seg_close[-1] / seg_close[0] - 1.0) * 100.0)
    # Loi nhuan log ngay: lay gia dong cuoi moi ngay trong doan.
    daily_close = seg_close[1439::1440]
    if len(daily_close) >= 3:
        daily_ret = np.diff(np.log(daily_close))
        sigma_d = float(np.std(daily_ret, ddof=1))
    else:
        sigma_d = float("nan")
    n_days = (end_idx - start_idx) / 1440.0
    z = float(ret / (sigma_d * np.sqrt(n_days))) if sigma_d and sigma_d > 0 else 0.0
    if z >= 2:
        base = "tăng mạnh"
    elif z >= 1:
        base = "tăng"
    elif z <= -2:
        base = "giảm mạnh"
    elif z <= -1:
        base = "giảm"
    else:
        base = "đi ngang"
    mean_atr = float(np.nanmean(seg_atr))
    atr_pct = float(mean_atr / np.nanmean(seg_close) * 100.0)
    vol = "cao" if atr_pct > atr_pct_median else "thấp"
    return {"label": base, "ret_pct": round(ret_pct, 2),
            "trend_z": round(z, 2), "atr_pct": round(atr_pct, 4),
            "volatility": vol}


def classify_regime_gold(close, atr, ts, held_start_ts, fold_end_ts,
                         atr_pct_median):
    """Nhu classify_regime (cung nguong z-score, cung quy tac bien dong)
    nhung cho VANG NHIEU NAM: lay gia dong NGAY theo TIMESTAMP THAT
    (nen cuoi cung truoc moi moc 00:00 UTC trong held-out), vi file
    vang co lo hong nen chi so [1439::1440] khong con la 1 ngay
    (1440 nen ~ 1 ngay + cac lo nghi ngay/cuoi tuan ben trong).
    ret, z, atr_pct tinh tren doan held-out [held_start_ts, fold_end_ts)
    theo chi so tim bang searchsorted tren ts. n_days = so ngay thuc
    cua held-out (28.0). Tra cung dict {label, ret_pct, trend_z,
    atr_pct, volatility} nhu classify_regime."""
    from datetime import timedelta
    ts = np.asarray(ts, dtype=np.int64)
    hs = int(np.searchsorted(ts, held_start_ts))
    he = int(np.searchsorted(ts, fold_end_ts))
    seg_close = np.asarray(close, dtype=float)[hs:he]
    seg_atr = np.asarray(atr, dtype=float)[hs:he]
    ret = float(np.log(seg_close[-1] / seg_close[0]))
    ret_pct = float((seg_close[-1] / seg_close[0] - 1.0) * 100.0)
    # Gia dong cuoi moi ngay UTC: nen cuoi truoc moi moc 00:00 trong
    # (held_start_ts, fold_end_ts]; them gia dau doan lam moc ngay dau.
    start_dt = datetime.fromtimestamp(held_start_ts / 1000, timezone.utc)
    first_midnight = (start_dt.replace(hour=0, minute=0, second=0,
                                       microsecond=0) + timedelta(days=1))
    daily_close = [float(seg_close[0])]
    m = first_midnight
    end_dt = datetime.fromtimestamp(fold_end_ts / 1000, timezone.utc)
    while m <= end_dt:
        j = int(np.searchsorted(ts, int(m.timestamp() * 1000), side="left")) - 1
        if hs <= j < he:
            daily_close.append(float(close[j]))
        m += timedelta(days=1)
    if len(daily_close) >= 3:
        daily_ret = np.diff(np.log(np.array(daily_close, dtype=float)))
        sigma_d = float(np.std(daily_ret, ddof=1))
    else:
        sigma_d = float("nan")
    n_days = (fold_end_ts - held_start_ts) / 86_400_000.0
    z = float(ret / (sigma_d * np.sqrt(n_days))) if sigma_d and sigma_d > 0 else 0.0
    if z >= 2:
        base = "tăng mạnh"
    elif z >= 1:
        base = "tăng"
    elif z <= -2:
        base = "giảm mạnh"
    elif z <= -1:
        base = "giảm"
    else:
        base = "đi ngang"
    mean_atr = float(np.nanmean(seg_atr))
    atr_pct = float(mean_atr / np.nanmean(seg_close) * 100.0)
    vol = "cao" if atr_pct > atr_pct_median else "thấp"
    return {"label": base, "ret_pct": round(ret_pct, 2),
            "trend_z": round(z, 2), "atr_pct": round(atr_pct, 4),
            "volatility": vol}
