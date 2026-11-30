#!/usr/bin/env python3
"""Huong B3 — Vong cai thien AI 2: doi bai toan (bien dong / dao chieu / bien do).

DOI BAI TOAN thay vi du bao HUONG gia 5 phut (vong 1: moi ho mo hinh hoi
tu ve baseline, H=5 vang chi 0,3806 vs baseline 0,3950 — xem
`docs/ai-improvement-experiments.md` muc 8). Ba bai toan o day deu la
QUAN LY RUI RO, khong phai tin hieu huong mua/ban.

BAI 1 — DU BAO BIEN DONG (nhi phan).
  Nhan tai t: E(H) = max_{s=1..H} |c[t+s] - c[t]| / ATR[t] (do lech cuc dai
  trong H nen toi, theo don vi ATR hien tai); y = 1 neu E(H) > k, 0 neu
  khong. Thu H in {5, 60}, k in {1,0, 2,0}.
  Baseline: (a) lop da so; (b) quy tac "bien dong trung binh qua khu":
  du doan 1 neu trung binh |return 1 phut| 60 nen gan nhat (chia ATR[t])
  vuot trung vi cua cung dai luong do tren tap fit (nguong fit tren
  train / train-sub, khong nhin tuong lai).
  Cach dung neu thang: bien dong cao sap toi -> tam dung canh bao /
  giam khoi luong / mo rong SL-TP theo ATR.

BAI 2 — DU BAO DAO CHIEU (nhi phan, chi tren mau co "nhip chay").
  Nhip chay tai t: r60 = (c[t] - c[t-60]) / ATR[t], |r60| >= 1,5, huong
  d = sign(r60). Chi nhung mau thoa dieu kien nay moi duoc xet (mau
  khac loai khoi ca train lan danh gia — ti le lop chi tinh trong tap
  mau chay).
  Nhan: y = 1 neu trong H nen toi gia dao chieu >= 0,5 ATR nguoc huong
  chay, tuc neu d=+1: min_{s=1..H} (c[t+s]-c[t])/ATR[t] <= -0,5;
  neu d=-1: max_{s=1..H} (c[t+s]-c[t])/ATR[t] >= +0,5. Thu H in {5, 60}.
  Baseline: (a) lop da so trong tap mau chay; (b) quy tac "chay cang
  manh cang de dao": du doan 1 neu |r60| >= 2,5 (nguong co dinh, khong
  fit — ghi ro la heuristic, khong phai mo hinh hoc duoc).
  CANH BAO: dao chieu hiem — neu lop thieu so < 5% hoac < 30 mau trong
  mot tap, script in canh bao va so do khong du tin cay de ket luan.
  Cach dung neu thang: dao chieu sap toi -> canh bao thoat lenh / chot
  loi som, khong phai tin hieu mo lenh nguoc.

BAI 3 — DU BAO BIEN DO ("gia se KHONG di qua X", nhi phan).
  Nhan tai t: y = 1 ("o trong bien") neu E(H) <= X, 0 neu vuot bien.
  Thu X in {0,5, 1,0}, H in {5, 60}. Lop "o trong bien" thuong chiem
  da so — bao cao Delta so baseline, dung de so tuyet doi cao danh lua
  (bai hoc vong 1: accuracy tang theo H chi vi baseline tang).
  Baseline: (a) lop da so; (b) quy tac "ATR thap -> o trong bien":
  du doan 1 neu ATR[t] < trung vi ATR tren tap fit.
  Cach dung neu thang: thi truong sap di ngang -> khong giao dich
  breakout / giam ky vong bien dong, chi dung lam bo loc dieu kien.

DAC TRUNG (chi tu nen DA DONG tai t, khong look-ahead):
  Tai dung bo 14 dac trung cua v2 (`scripts/train_ai_trend_v2.py`,
  build_features_labels extended: 10 dac trung goc + ema21_slope_m5,
  ret15, ret60, rsi_m15) + 8 dac trung bien dong rieng:
    atr_chg10   = (ATR[t]-ATR[t-10]) / ATR[t]
    atr_chg60   = (ATR[t]-ATR[t-60]) / ATR[t]
    tr_mean5    = mean(true_range[t-4..t]) / ATR[t]
    tr_mean20   = mean(true_range[t-19..t]) / ATR[t]
    range5_atr  = (max high[t-4..t] - min low[t-4..t]) / ATR[t]
    abs_ret5    = |c[t]-c[t-5]| / ATR[t]
    abs_ret60   = |c[t]-c[t-60]| / ATR[t]
    bb_width    = (BB_up[t]-BB_low[t]) / ATR[t]
  Tong 22 dac trung. Warmup: first_idx = 224 (RSI M15) nhu v2.

MO HINH: hoi quy logistic nhi phan, numpy tu viet (Adam full-batch,
lr=0,05, 1500 epoch, L2=1e-3, seed 42 — cung ho tham so voi v1/v2).
Khong sklearn. Deterministic.

KY LUAT (nhu vong 1, ADR-0011; dinh nghia fold chung cua Buoc A):
  - Chia theo thoi gian, khong xao tron. Che do manifest dung fold
    cua `scripts/ai2_common.py` / `fixtures/ai2_manifest.json`
    (12 tuan train + 4 tuan val + 4 tuan held-out, buoc 4 tuan,
    22 fold, held-out khong trung lap): MOI lua chon cau hinh (H, k,
    X) chi quyet tren VALIDATION cua fold; fit lai tren train+val
    roi danh gia held-out cua fold do MOT LAN cho cau hinh da chot.
  - Mau train phai co nhan (close[t+H]) hoan toan truoc ranh gioi val;
    mau val phai co nhan truoc ranh gioi held-out
    (ai2_common.fold_sample_masks ap dung quy tac nay).
  - Chong lua chon cau hinh suy bien: cau hinh co ti le lop duong
    tren val ngoai [5%, 95%] (nhan gan nhu hang so, vd bien dong
    H=60/k=1: gia hau nhu luon vuot 1 ATR trong 60 phut) bi loai
    khoi lua chon tren val — chi ghi lai de bao cao. Neu moi cau
    hinh deu suy bien thi dung cau hinh Delta cao nhat va ghi ro.
  - Vang XAUUSD: loai mau cham cua so dong cua Fri 22:00 -> Sun 22:00
    UTC (nhu v2; lookback 224, chan tren H cua cau hinh). BTC/ETH:
    khong ap dung (giao dich 24/7). Vang khong co fold trong manifest
    (chi 45 ngay) — vang chi chay smoke-test, KHONG tinh vao so lieu
    cuoi.
  - TIEU CHI DAT (de tich hop mot bai): accuracy >= 80% KEM Delta >=
    +3 diem so baseline cua chinh bai do (ca hai), CI 95% cua Delta
    khong chua 0, tren >= 4 tuan held-out khong trung lap. Accuracy
    tuyet doi cao nhung Delta ~= 0 => KHONG dat, ghi ro.

CHE DO CHAY:
  - smoke (mac dinh): walk-forward noi bo tren CSV hien co — cua so
    test 7 ngay, buoc 7 ngay, bat dau sau 14 ngay du lieu; vung train
    chia 80/20 thanh train-sub/val de chon cau hinh. Chi de kiem tra
    phuong phap/code, KHONG phai so lieu cuoi.
  - manifest: doc `fixtures/ai2_manifest.json` cua agent Buoc A qua
    `scripts/ai2_common.py` (get_folds, fold_sample_masks). Moi file
    du lieu (BTCUSDT, ETHUSDT) chay het 22 fold. Neu manifest chua co
    / khong doc duoc: bao loi ro rang va dung lai (khong tu che fold
    thay the roi goi la so cuoi).

METRIC moi lan danh gia: n, ti le lop, accuracy, baseline da so,
Delta + CI 95% (paired: d_i = dung_model - dung_baseline, mean ±
1,96*SE; kem McNemar), Wilson CI 95% cho accuracy, precision/recall/
F1 lop duong, AUC (Mann-Whitney), confusion [TN,FP,FN,TP].

Cach chay (tu repo root):
    python3 scripts/train_ai_trend_v3_vol.py --help
    python3 scripts/train_ai_trend_v3_vol.py --mode smoke --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD
    python3 scripts/train_ai_trend_v3_vol.py --mode smoke --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT
    python3 scripts/train_ai_trend_v3_vol.py --mode manifest --manifest fixtures/ai2_manifest.json --out results_v3.json
"""

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
sys.path.insert(0, str(REPO / "fixtures" / "reference"))
import reference as ref  # noqa: E402
from train_ai_trend_v2 import build_features_labels, is_closed  # noqa: E402

SEED = 42
FIRST_IDX = 224          # warmup bo mo rong (RSI M15) nhu v2
LOOKBACK = 224
H_MAX = 60
LR = 0.05
EPOCHS = 1500
L2 = 1e-3
VAL_FRACTION_OF_TRAIN = 0.80

VOL_CONFIGS = [(5, 1.0), (5, 2.0), (60, 1.0), (60, 2.0)]   # (H, k)
REV_CONFIGS = [5, 60]                                        # H
RANGE_CONFIGS = [(5, 0.5), (5, 1.0), (60, 0.5), (60, 1.0)]   # (H, X)
RUN_ATR = 1.5        # |ret60| >= 1,5 ATR moi goi la "nhip chay"
REV_ATR = 0.5        # dao chieu >= 0,5 ATR nguoc huong chay
REV_STRONG_ATR = 2.5  # baseline heuristic bai 2: |r60| >= 2,5

EXTRA_VOL_FEATURES = [
    "atr_chg10", "atr_chg60", "tr_mean5", "tr_mean20",
    "range5_atr", "abs_ret5", "abs_ret60", "bb_width",
]
CHUNK = 50_000  # xu ly excursion theo khoi (du lieu 2 nam ~1 trieu nen)


# --- Validity (cua so dong cua vang, nhu v2 nhung chiu H lon) ---------------
def validity_mask_h(candles, idx, horizon, lookback):
    """True neu khong co nen dong cua nao trong [t-lookback, t+H].
    Khac v2.validity_mask o cho hi kep ve n (idx sinh voi H=5 nhung
    nhan can toi H=60); mau co idx+H >= n se bi loai o buoc nhan vi
    excursion = NaN."""
    n = len(candles)
    closed = np.array([
        is_closed(datetime.fromtimestamp(c["ts"] / 1000, timezone.utc))
        for c in candles], dtype=np.int64)
    cs = np.concatenate([[0], np.cumsum(closed)])
    lo = idx - lookback
    hi = np.minimum(idx + horizon + 1, n)
    return (cs[hi] - cs[lo]) == 0


# --- Dac trung bo sung -------------------------------------------------------
def extra_vol_features(candles, idx, atr):
    n = len(candles)
    close = np.array([c["c"] for c in candles], dtype=float)
    high = np.array([c["h"] for c in candles], dtype=float)
    low = np.array([c["l"] for c in candles], dtype=float)
    tr = high - low
    bb = ref.calc_bollinger(candles)
    bb_u = np.array([v if v is not None else np.nan for v in bb["upper"]], dtype=float)
    bb_l = np.array([v if v is not None else np.nan for v in bb["lower"]], dtype=float)

    def roll_mean(a, w):
        # out[i] = mean(a[i-w+1..i]); out[:w-1] = NaN (chua du cua so)
        cs = np.concatenate([[0.0], np.cumsum(a)])
        out = np.full(len(a), np.nan)
        out[w - 1:] = (cs[w:] - cs[:-w]) / w
        return out

    tr5 = roll_mean(tr, 5)
    tr20 = roll_mean(tr, 20)
    import pandas as pd
    range5 = (pd.Series(high).rolling(5).max()
              - pd.Series(low).rolling(5).min()).to_numpy(dtype=float)

    a = atr[idx]
    cols = [
        (atr[idx] - atr[idx - 10]) / a,
        (atr[idx] - atr[idx - 60]) / a,
        tr5[idx] / a,
        tr20[idx] / a,
        range5[idx] / a,
        np.abs(close[idx] - close[idx - 5]) / a,
        np.abs(close[idx] - close[idx - 60]) / a,
        (bb_u[idx] - bb_l[idx]) / a,
    ]
    X = np.column_stack(cols)
    assert np.isfinite(X).all(), "dac trung bien dong co NaN — kiem tra warmup"
    return X


# --- Nhan (vector hoa theo khoi) ---------------------------------------------
def excursion(close, atr, idx, horizon):
    """E[t] = max_{s=1..H} |c[t+s]-c[t]| / ATR[t]; kem min/max co dau.
    Tinh theo khoi bang sliding_window_view (du lieu 2 nam ~1M nen)."""
    from numpy.lib.stride_tricks import sliding_window_view
    n = len(close)
    exc = np.full(len(idx), np.nan)
    mn = np.full(len(idx), np.nan)
    mx = np.full(len(idx), np.nan)
    # Cua so truot do dai H+1 bat dau tai t: [c[t]..c[t+H]].
    win = sliding_window_view(close, horizon + 1)  # (n-H, H+1)
    for s in range(0, len(idx), CHUNK):
        sl = slice(s, min(s + CHUNK, len(idx)))
        t = idx[sl]
        ok = t + horizon < n
        if not ok.any():
            continue
        tt = t[ok]
        pos = s + np.where(ok)[0]  # vi tri toan cuc trong mang idx
        d = (win[tt, 1:] - close[tt][:, None]) / atr[tt][:, None]
        exc[pos] = np.abs(d).max(axis=1)
        mn[pos] = d.min(axis=1)
        mx[pos] = d.max(axis=1)
    return exc, mn, mx


def labels_for_task(task, close, atr, idx, horizon, param):
    """Tra (y, eligible_mask). eligible=False -> mau loai khoi bai nay."""
    exc, mn, mx = excursion(close, atr, idx, horizon)
    ok = np.isfinite(exc)
    if task == "vol":
        y = (exc > param).astype(int)
    elif task == "range":
        y = (exc <= param).astype(int)
    elif task == "reversal":
        r60 = (close[idx] - close[idx - 60]) / atr[idx]
        d = np.sign(r60)
        run = np.abs(r60) >= RUN_ATR
        rev = np.where(d > 0, mn <= -REV_ATR, mx >= REV_ATR)
        y = rev.astype(int)
        ok = ok & run
    else:
        raise ValueError(task)
    return y, ok


def rule_baseline(task, close, atr, idx, horizon, param, fit_pos):
    """Baseline (b) 'bien dong trung binh qua khu' — du doan nhi phan.

    fit_pos: vi tri (trong mang idx) cua tap fit — nguong chi fit
    tren tap nay. Tra mang 0/1 cung do dai idx + mo ta quy tac.
    """
    ret1 = np.abs(np.diff(close, prepend=close[0]))
    cs = np.concatenate([[0.0], np.cumsum(ret1)])
    m60 = (cs[idx + 1] - cs[idx - 59]) / 60.0 / atr[idx]  # mean |ret1| 60 nen / ATR
    if task == "vol":
        thr = float(np.median(m60[fit_pos]))
        return (m60 > thr).astype(int), {"rule": "mean|ret1|_60 > median(train)", "thr": thr}
    if task == "range":
        thr = float(np.median(atr[idx[fit_pos]]))
        return (atr[idx] < thr).astype(int), {"rule": "ATR < median ATR(train)", "thr": thr}
    if task == "reversal":
        r60 = np.abs((close[idx] - close[idx - 60]) / atr[idx])
        return (r60 >= REV_STRONG_ATR).astype(int), \
            {"rule": "|ret60| >= 2.5 ATR (heuristic co dinh)", "thr": REV_STRONG_ATR}
    raise ValueError(task)


# --- Mo hinh nhi phan (logistic, Adam, numpy — cung ho voi v1/v2) ------------
def train_bin_logreg(X, y, seed=SEED, lr=LR, epochs=EPOCHS, l2=L2):
    rng = np.random.default_rng(seed)
    n, d = X.shape
    W = rng.normal(0.0, 0.01, size=d)
    b = 0.0
    mW, vW, mb, vb = np.zeros(d), np.zeros(d), 0.0, 0.0
    b1, b2, eps = 0.9, 0.999, 1e-8
    yf = y.astype(float)
    for t in range(1, epochs + 1):
        z = X @ W + b
        p = 1.0 / (1.0 + np.exp(-np.clip(z, -30, 30)))
        g = (p - yf) / n
        gW = X.T @ g + l2 * W
        gb = float(g.sum())
        mW = b1 * mW + (1 - b1) * gW
        vW = b2 * vW + (1 - b2) * gW * gW
        mb = b1 * mb + (1 - b1) * gb
        vb = b2 * vb + (1 - b2) * gb * gb
        W -= lr * (mW / (1 - b1 ** t)) / (np.sqrt(vW / (1 - b2 ** t)) + eps)
        b -= lr * (mb / (1 - b1 ** t)) / (np.sqrt(vb / (1 - b2 ** t)) + eps)
    return W, b


def predict_proba_bin(W, b, X):
    z = X @ W + b
    return 1.0 / (1.0 + np.exp(-np.clip(z, -30, 30)))


# --- Metric ------------------------------------------------------------------
def wilson_ci(k, n, z=1.96):
    if n == 0:
        return (None, None)
    p = k / n
    den = 1 + z * z / n
    c = p + z * z / (2 * n)
    m = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - m) / den, (c + m) / den)


def auc_mann_whitney(proba, y):
    """AUC = P(p_pos > p_neg); dung rank (scipy co san)."""
    from scipy.stats import rankdata
    pos = y == 1
    neg = ~pos
    n_pos, n_neg = int(pos.sum()), int(neg.sum())
    if n_pos == 0 or n_neg == 0:
        return None
    r = rankdata(proba)
    return float((r[pos].sum() - n_pos * (n_pos + 1) / 2) / (n_pos * n_neg))


def eval_binary(name, y_true, proba, y_rule=None):
    y_true = np.asarray(y_true, dtype=int)
    y_pred = (proba >= 0.5).astype(int)
    n = len(y_true)
    acc = float((y_true == y_pred).mean())
    maj = int(np.bincount(y_true, minlength=2).argmax())
    base = float((y_true == maj).mean())
    delta = acc - base
    # CI 95% cho Delta (paired): d_i = dung_model - dung_baseline.
    d = (y_true == y_pred).astype(float) - (y_true == maj).astype(float)
    se = float(d.std(ddof=1) / math.sqrt(n)) if n > 1 else 0.0
    ci_lo, ci_hi = delta - 1.96 * se, delta + 1.96 * se
    # McNemar (paired): b = model dung/baseline sai, c = model sai/baseline dung.
    b = int(((y_true == y_pred) & (y_true != maj)).sum())
    c = int(((y_true != y_pred) & (y_true == maj)).sum())
    if b + c > 0:
        chi2 = (abs(b - c) - 1) ** 2 / (b + c)  # hieu chinh lien tuc
        from scipy.stats import chi2 as chi2_dist
        p_mc = float(1 - chi2_dist.cdf(chi2, 1))
    else:
        p_mc = 1.0
    wlo, whi = wilson_ci(int((y_true == y_pred).sum()), n)
    tp = int(((y_true == 1) & (y_pred == 1)).sum())
    fp = int(((y_true == 0) & (y_pred == 1)).sum())
    fn = int(((y_true == 1) & (y_pred == 0)).sum())
    tn = int(((y_true == 0) & (y_pred == 0)).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec > 0 else 0.0
    auc = auc_mann_whitney(proba, y_true)
    out = {
        "name": name, "n": n,
        "class_rate_pos": round(float(y_true.mean()), 4),
        "class_rate_neg": round(float(1 - y_true.mean()), 4),
        "accuracy": round(acc, 4),
        "accuracy_wilson_ci95": [None if v is None else round(v, 4) for v in (wlo, whi)],
        "baseline_majority": round(base, 4),
        "majority_class": maj,
        "delta_vs_baseline": round(delta, 4),
        "delta_ci95": [round(ci_lo, 4), round(ci_hi, 4)],
        "mcnemar_p": round(p_mc, 4),
        "precision_pos": round(prec, 4), "recall_pos": round(rec, 4),
        "f1_pos": round(f1, 4),
        "auc": None if auc is None else round(auc, 4),
        "confusion_TN_FP_FN_TP": [tn, fp, fn, tp],
    }
    if y_rule is not None:
        acc_r = float((y_true == y_rule).mean())
        out["rule_baseline_accuracy"] = round(acc_r, 4)
        out["delta_vs_rule_baseline"] = round(acc - acc_r, 4)
    return out


def print_eval(ev):
    print(f"  [{ev['name']}] n={ev['n']} ti le lop duong={ev['class_rate_pos']:.4f} "
          f"acc={ev['accuracy']:.4f} (Wilson 95%: {ev['accuracy_wilson_ci95']})")
    print(f"    baseline da so (lop {ev['majority_class']}): {ev['baseline_majority']:.4f} "
          f"Delta={ev['delta_vs_baseline']:+.4f} CI95=[{ev['delta_ci95'][0]:+.4f}, "
          f"{ev['delta_ci95'][1]:+.4f}] McNemar p={ev['mcnemar_p']}")
    if "rule_baseline_accuracy" in ev:
        print(f"    baseline quy tac qua khu: {ev['rule_baseline_accuracy']:.4f} "
              f"Delta={ev['delta_vs_rule_baseline']:+.4f}")
    print(f"    precision={ev['precision_pos']} recall={ev['recall_pos']} "
          f"f1={ev['f1_pos']} AUC={ev['auc']} "
          f"confusion [TN,FP,FN,TP]={ev['confusion_TN_FP_FN_TP']}")
    if ev["class_rate_pos"] < 0.05 or ev["class_rate_pos"] > 0.95:
        print("    CANH BAO: lop thieu so < 5% — so do khong du tin cay, "
              "chi bao cao, khong ket luan dat/khong dat tren tap nay.")
    if min(ev["class_rate_pos"], ev["class_rate_neg"]) * ev["n"] < 30:
        print("    CANH BAO: lop thieu so < 30 mau trong tap danh gia.")


# --- Fold --------------------------------------------------------------------
def smoke_folds(n):
    """Walk-forward noi bo cho smoke-test: cua so test 7 ngay, buoc 7
    ngay, bat dau sau 14 ngay du lieu. Chi dung cho smoke-test."""
    day = 1440
    folds = []
    start = 14 * day
    while start + 7 * day <= n:
        folds.append({"train_end": start, "test_start": start,
                      "test_end": min(n, start + 7 * day)})
        start += 7 * day
    return folds


def _labels_for_configs(task, configs, close, atr, idx):
    """Nhan cho moi cau hinh. E(H) giong nhau cho moi cau hinh cung H
    nen tinh 1 lan va tai dung (cache theo H)."""
    labels = {}
    exc_cache = {}
    for cfg in configs:
        h, p = (cfg if isinstance(cfg, tuple) else (cfg, None))
        if h not in exc_cache:
            exc_cache[h] = excursion(close, atr, idx, h)
        exc, mn, mx = exc_cache[h]
        ok = np.isfinite(exc)
        if task == "vol":
            y = (exc > p).astype(int)
        elif task == "range":
            y = (exc <= p).astype(int)
        elif task == "reversal":
            r60 = (close[idx] - close[idx - 60]) / atr[idx]
            d = np.sign(r60)
            run = np.abs(r60) >= RUN_ATR
            rev = np.where(d > 0, mn <= -REV_ATR, mx >= REV_ATR)
            y = rev.astype(int)
            ok = ok & run
        else:
            raise ValueError(task)
        labels[cfg] = (y, ok)
    return labels


def run_task(task, configs, X, close, atr, idx, valid_fn, candles, symbol,
             folds, epochs, masks_for_fold):
    """Chay 1 bai toan tren tat ca fold.

    masks_for_fold(fold, horizon) -> (tr_fit, va, te): 3 mang boolean
    tren vi tri mau (da ap dung quy tac chong lan nhan qua ranh gioi
    va validity mask). Moi fold: chon cau hinh tren val, fit lai tren
    tr_fit+va, do held-out MOT LAN.
    """
    labels = _labels_for_configs(task, configs, close, atr, idx)
    results = {"task": task, "symbol": symbol, "folds": []}
    for fi, fold in enumerate(folds):
        print(f"  [fold {fi}]")
        best = None
        best_degenerate = None  # du phong neu moi cau hinh deu suy bien nhan
        val_table = []
        for cfg in configs:
            h, _ = (cfg if isinstance(cfg, tuple) else (cfg, None))
            y, ok = labels[cfg]
            tr_fit, va, te = masks_for_fold(fold, h)
            tr_fit = tr_fit & ok
            va = va & ok
            te = te & ok
            if tr_fit.sum() < 500 or va.sum() < 200:
                val_table.append({"config": str(cfg), "skipped": "qua it mau hop le"})
                continue
            mean = X[tr_fit].mean(axis=0)
            std = np.where(X[tr_fit].std(axis=0) == 0, 1.0, X[tr_fit].std(axis=0))
            W, b = train_bin_logreg((X[tr_fit] - mean) / std, y[tr_fit], epochs=epochs)
            pv = predict_proba_bin(W, b, (X[va] - mean) / std)
            ev = eval_binary(f"val cfg={cfg}", y[va], pv)
            # NHAN SUY BIEN: ti le lop duong tren val ngoai [5%, 95%] ->
            # cau hinh gan nhu hang so (vd bien dong H=60/k=1: gia hau nhu
            # luon vuot 1 ATR trong 60 phut) — loai khoi lua chon, chi ghi
            # lai de bao cao. Neu moi cau hinh deu suy bien thi dung cau
            # hinh co Delta cao nhat va ghi ro.
            pos_rate = ev["class_rate_pos"]
            degenerate = pos_rate < 0.05 or pos_rate > 0.95
            ev["degenerate_label"] = degenerate
            val_table.append({"config": str(cfg), **ev})
            key = (ev["delta_vs_baseline"], ev["accuracy"])
            if degenerate:
                if best_degenerate is None or key > best_degenerate[0]:
                    best_degenerate = (key, cfg)
            else:
                if best is None or key > best[0]:
                    best = (key, cfg)
        if best is None:
            best = best_degenerate
            if best is not None:
                print(f"  [fold {fi}] CANH BAO: moi cau hinh deu co nhan "
                      f"suy bien tren val — chot {best[1]} (Delta val="
                      f"{best[0][0]:+.4f}) chi de bao cao, khong ket luan.")
        if best is None:
            print(f"  [fold {fi}] khong co cau hinh nao du mau tren val — bo qua fold.")
            continue
        cfg = best[1]
        h, p = (cfg if isinstance(cfg, tuple) else (cfg, None))
        print(f"  [fold {fi}] chot cau hinh tren val: {cfg} "
              f"(Delta val={best[0][0]:+.4f}, acc val={best[0][1]:.4f})")
        for row in val_table:
            if "skipped" in row:
                print(f"    val {row['config']}: {row['skipped']}")
            else:
                print(f"    val {row['config']}: n={row['n']} pos={row['class_rate_pos']} "
                      f"acc={row['accuracy']} base={row['baseline_majority']} "
                      f"Delta={row['delta_vs_baseline']:+.4f} AUC={row['auc']}"
                      f"{' [NHAN SUY BIEN — loai khoi lua chon]' if row.get('degenerate_label') else ''}")
        y, ok = labels[cfg]
        tr_fit, va, te = masks_for_fold(fold, h)
        tr_fit = tr_fit & ok
        va = va & ok
        te = te & ok
        fit_pos = np.where(tr_fit | va)[0]
        te_pos = np.where(te)[0]
        if len(fit_pos) < 500 or len(te_pos) < 100:
            print(f"  [fold {fi}] cau hinh chot thieu mau "
                  f"(fit {len(fit_pos)} / test {len(te_pos)}) — bo qua.")
            continue
        mean = X[fit_pos].mean(axis=0)
        std = np.where(X[fit_pos].std(axis=0) == 0, 1.0, X[fit_pos].std(axis=0))
        W, b = train_bin_logreg((X[fit_pos] - mean) / std, y[fit_pos], epochs=epochs)
        pte = predict_proba_bin(W, b, (X[te_pos] - mean) / std)
        rule, rule_meta = rule_baseline(task, close, atr, idx, h, p, fit_pos)
        ev_te = eval_binary(f"held-out fold{fi} cfg={cfg}", y[te_pos], pte,
                            y_rule=rule[te_pos])
        print_eval(ev_te)
        print(f"    quy tac baseline (b): {rule_meta}")
        t0 = datetime.fromtimestamp(candles[idx[fit_pos[0]]]["ts"] / 1000, timezone.utc)
        t1 = datetime.fromtimestamp(candles[idx[te_pos[-1]]]["ts"] / 1000, timezone.utc)
        results["folds"].append({
            "fold": fi, "config": str(cfg),
            "fit_range": [t0.strftime("%Y-%m-%d"), t1.strftime("%Y-%m-%d")],
            "val_table": val_table, "heldout": ev_te,
            "rule_baseline": rule_meta,
        })
    if results["folds"]:
        ns = [f["heldout"]["n"] for f in results["folds"]]
        acc = sum(f["heldout"]["accuracy"] * f["heldout"]["n"] for f in results["folds"]) / sum(ns)
        base = sum(f["heldout"]["baseline_majority"] * f["heldout"]["n"] for f in results["folds"]) / sum(ns)
        # CI 95% pooled cho Delta: gop cac Delta theo trong so n (xap xi,
        # doc kem CI tung fold — khong thay the CI tung fold).
        d_lo = sum(f["heldout"]["delta_ci95"][0] * f["heldout"]["n"] for f in results["folds"]) / sum(ns)
        d_hi = sum(f["heldout"]["delta_ci95"][1] * f["heldout"]["n"] for f in results["folds"]) / sum(ns)
        results["pooled_weighted"] = {
            "n_total": int(sum(ns)), "folds": len(ns),
            "accuracy_weighted": round(acc, 4),
            "baseline_weighted": round(base, 4),
            "delta_weighted": round(acc - base, 4),
            "delta_ci95_weighted": [round(d_lo, 4), round(d_hi, 4)],
            "note": ("Trung binh co trong so theo n; moi fold co the chot "
                     "cau hinh khac nhau — doc kem bang tung fold."),
        }
        print(f"  [tong hop {task}/{symbol}] {len(ns)} fold, n={sum(ns)}: "
              f"acc={acc:.4f} base={base:.4f} Delta={acc - base:+.4f} "
              f"CI95~[{d_lo:+.4f}, {d_hi:+.4f}]")
    return results


def run_vol_range_task(X, close, atr, idx, candles, symbol, folds, epochs,
                       masks_for_fold):
    """Chay chung bai VOL + RANGE voi CUNG mot fit moi cau hinh.

    Ly do: nhan range (H, X) la phan bu chinh xac cua nhan vol (H, k=X)
    (o-trong-bien <=> khong vuot bien), nen mo hinh range duoc dinh nghia
    la phan bu cua mo hinh vol: P(o trong bien) = 1 - P(vuot bien). Do do
    accuracy / baseline / Delta cua hai bai voi cung (H, X) la DONG NHAT
    (chi precision/recall doi vai tro lop duong, AUC giong nhau) — khong
    can fit rieng cho range. Chon cau hinh doc lap theo val Delta cua
    tung bai (ket qua chon se giong nhau vi Delta dong nhat, nhung van
    tinh rieng de kiem chung). Tiet kiem 5 fit / fold / symbol so voi
    chay rieng.
    Tra dict {"vol": results, "range": results} cung dang voi run_task.
    """
    vol_labels = _labels_for_configs("vol", VOL_CONFIGS, close, atr, idx)
    # Nhan range = 1 - nhan vol cung (H, X); ok giong nhau.
    range_labels = {cfg: (1 - y, ok) for cfg, (y, ok) in vol_labels.items()}
    results = {"vol": {"task": "vol", "symbol": symbol, "folds": []},
               "range": {"task": "range", "symbol": symbol, "folds": []}}
    for fi, fold in enumerate(folds):
        print(f"  [fold {fi}] (vol+range chung fit)")
        chosen = {}
        val_tables = {}
        for task, labels in (("vol", vol_labels), ("range", range_labels)):
            best = None
            best_degenerate = None
            val_table = []
            for cfg in VOL_CONFIGS:
                h, _ = cfg
                y, ok = labels[cfg]
                tr_fit, va, te = masks_for_fold(fold, h)
                tr_fit = tr_fit & ok
                va = va & ok
                if tr_fit.sum() < 500 or va.sum() < 200:
                    val_table.append({"config": str(cfg),
                                      "skipped": "qua it mau hop le"})
                    continue
                mean = X[tr_fit].mean(axis=0)
                std = np.where(X[tr_fit].std(axis=0) == 0, 1.0,
                               X[tr_fit].std(axis=0))
                # Chi fit 1 lan tren nhan VOL; range lay p_range = 1 - p_vol
                # (mo hinh range dinh nghia la phan bu cua mo hinh vol).
                y_vol_fit = vol_labels[cfg][0]
                W, b = train_bin_logreg((X[tr_fit] - mean) / std,
                                        y_vol_fit[tr_fit], epochs=epochs)
                pv_vol = predict_proba_bin(W, b, (X[va] - mean) / std)
                pv = pv_vol if task == "vol" else 1.0 - pv_vol
                ev = eval_binary(f"val {task} cfg={cfg}", y[va], pv)
                pos_rate = ev["class_rate_pos"]
                degenerate = pos_rate < 0.05 or pos_rate > 0.95
                ev["degenerate_label"] = degenerate
                val_table.append({"config": str(cfg), **ev})
                key = (ev["delta_vs_baseline"], ev["accuracy"])
                if degenerate:
                    if best_degenerate is None or key > best_degenerate[0]:
                        best_degenerate = (key, cfg)
                else:
                    if best is None or key > best[0]:
                        best = (key, cfg)
            if best is None:
                best = best_degenerate
            if best is None:
                print(f"  [fold {fi}] {task}: khong co cau hinh nao du mau "
                      f"tren val — bo qua fold cho bai nay.")
                continue
            chosen[task] = best[1]
            val_tables[task] = val_table
            print(f"  [fold {fi}] {task} chot tren val: {best[1]} "
                  f"(Delta val={best[0][0]:+.4f}, acc val={best[0][1]:.4f})")
            for row in val_table:
                if "skipped" in row:
                    print(f"    val {task} {row['config']}: {row['skipped']}")
                else:
                    print(f"    val {task} {row['config']}: n={row['n']} "
                          f"pos={row['class_rate_pos']} acc={row['accuracy']} "
                          f"base={row['baseline_majority']} "
                          f"Delta={row['delta_vs_baseline']:+.4f} AUC={row['auc']}"
                          f"{' [NHAN SUY BIEN]' if row.get('degenerate_label') else ''}")
        if not chosen:
            continue
        # Refit: moi bai fit tren nhan cua chinh no voi cau hinh da chot.
        # Neu hai bai chot cung cau hinh (ky vong — Delta dong nhat) thi
        # chi fit 1 lan tren nhan vol va suy range = 1 - p_vol.
        cfgs = set(chosen.values())
        refits = {}
        for cfg in cfgs:
            h, _ = cfg
            y, ok = vol_labels[cfg]
            tr_fit, va, te = masks_for_fold(fold, h)
            fit_pos = np.where((tr_fit | va) & ok)[0]
            mean = X[fit_pos].mean(axis=0)
            std = np.where(X[fit_pos].std(axis=0) == 0, 1.0,
                           X[fit_pos].std(axis=0))
            W, b = train_bin_logreg((X[fit_pos] - mean) / std, y[fit_pos],
                                    epochs=epochs)
            refits[cfg] = (W, b, mean, std, fit_pos)
        for task, labels in (("vol", vol_labels), ("range", range_labels)):
            if task not in chosen:
                continue
            cfg = chosen[task]
            h, prm = cfg
            y, ok = labels[cfg]
            tr_fit, va, te = masks_for_fold(fold, h)
            te_pos = np.where(te & ok)[0]
            W, b, mean, std, fit_pos = refits[cfg]
            pte_vol = predict_proba_bin(W, b, (X[te_pos] - mean) / std)
            pte = pte_vol if task == "vol" else 1.0 - pte_vol
            rule, rule_meta = rule_baseline(task, close, atr, idx, h, prm,
                                            fit_pos)
            ev_te = eval_binary(f"held-out fold{fi} {task} cfg={cfg}",
                                y[te_pos], pte, y_rule=rule[te_pos])
            print_eval(ev_te)
            print(f"    quy tac baseline (b): {rule_meta}")
            t0 = datetime.fromtimestamp(candles[idx[fit_pos[0]]]["ts"] / 1000,
                                        timezone.utc)
            t1 = datetime.fromtimestamp(candles[idx[te_pos[-1]]]["ts"] / 1000,
                                        timezone.utc)
            results[task]["folds"].append({
                "fold": fi, "config": str(cfg),
                "fit_range": [t0.strftime("%Y-%m-%d"), t1.strftime("%Y-%m-%d")],
                "val_table": val_tables[task], "heldout": ev_te,
                "rule_baseline": rule_meta,
            })
    for task in ("vol", "range"):
        res = results[task]
        if res["folds"]:
            ns = [f["heldout"]["n"] for f in res["folds"]]
            acc = sum(f["heldout"]["accuracy"] * f["heldout"]["n"]
                      for f in res["folds"]) / sum(ns)
            base = sum(f["heldout"]["baseline_majority"] * f["heldout"]["n"]
                       for f in res["folds"]) / sum(ns)
            d_lo = sum(f["heldout"]["delta_ci95"][0] * f["heldout"]["n"]
                       for f in res["folds"]) / sum(ns)
            d_hi = sum(f["heldout"]["delta_ci95"][1] * f["heldout"]["n"]
                       for f in res["folds"]) / sum(ns)
            res["pooled_weighted"] = {
                "n_total": int(sum(ns)), "folds": len(ns),
                "accuracy_weighted": round(acc, 4),
                "baseline_weighted": round(base, 4),
                "delta_weighted": round(acc - base, 4),
                "delta_ci95_weighted": [round(d_lo, 4), round(d_hi, 4)],
                "note": ("Trung binh co trong so theo n; moi fold co the "
                         "chot cau hinh khac nhau — doc kem bang tung fold."),
            }
            print(f"  [tong hop {task}/{symbol}] {len(ns)} fold, "
                  f"n={sum(ns)}: acc={acc:.4f} base={base:.4f} "
                  f"Delta={acc - base:+.4f} CI95~[{d_lo:+.4f}, {d_hi:+.4f}]")
    return results



def build_X(candles, symbol):
    Xb, _, idx, atr = build_features_labels(candles, 5, extended=True,
                                             first_idx=FIRST_IDX)
    Xv = extra_vol_features(candles, idx, atr)
    X = np.column_stack([Xb, Xv])
    close = np.array([c["c"] for c in candles], dtype=float)
    return X, idx, atr, close


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["smoke", "manifest"], default="smoke")
    ap.add_argument("--data", default=None,
                    help="CSV cho che do smoke (mac dinh theo symbol)")
    ap.add_argument("--symbol", default="XAUUSD")
    ap.add_argument("--manifest", default="fixtures/ai2_manifest.json")
    ap.add_argument("--tasks", default="vol,reversal,range",
                    help="danh sach cach nhau boi dau phay")
    ap.add_argument("--epochs", type=int, default=EPOCHS)
    ap.add_argument("--fold-limit", type=int, default=None,
                    help="chi chay N fold dau (thi diem manifest)")
    ap.add_argument("--symbols", default="BTCUSDT,ETHUSDT",
                    help="danh sach symbol cho che do manifest")
    ap.add_argument("--out", default=None, help="ghi ket qua JSON")
    args = ap.parse_args()

    tasks = [t.strip() for t in args.tasks.split(",") if t.strip()]
    configs_of = {"vol": VOL_CONFIGS, "reversal": REV_CONFIGS, "range": RANGE_CONFIGS}
    all_results = {"mode": args.mode, "tasks": {}}

    if args.mode == "smoke":
        from train_ai_trend_v2 import load_candles
        data = args.data or ("fixtures/xauusd_m1_45d.csv" if args.symbol == "XAUUSD"
                             else "fixtures/btcusdt_m1_30d.csv")
        candles = load_candles(Path(data))
        n = len(candles)
        t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
        t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
        print(f"SMOKE-TEST (KHONG phai so lieu cuoi): {n} nen M1 {args.symbol}, "
              f"{t0} -> {t1} UTC — file {data}")
        folds = smoke_folds(n)
        print(f"walk-forward noi bo: {len(folds)} fold x 7 ngay test "
              f"(bat dau sau 14 ngay du lieu)")
        X, idx, atr, close = build_X(candles, args.symbol)
        is_gold = args.symbol == "XAUUSD"

        def valid_fn(h, _idx=idx, _candles=candles, _gold=is_gold):
            return validity_mask_h(_candles, _idx, h, LOOKBACK) if _gold \
                else np.ones(len(_idx), dtype=bool)

        def masks_for_fold(fold, horizon):
            valid = valid_fn(horizon)
            tr = valid & (idx + horizon < fold["train_end"])
            tr_pos = np.where(tr)[0]
            k = int(VAL_FRACTION_OF_TRAIN * len(tr_pos))
            sub = np.zeros(len(idx), dtype=bool)
            va_m = np.zeros(len(idx), dtype=bool)
            sub[tr_pos[:k]] = True
            va_m[tr_pos[k:]] = True
            te = valid & (idx >= fold["test_start"]) & (idx < fold["test_end"]) \
                & (idx + horizon < len(candles))
            return sub, va_m, te

        if "vol" in tasks or "range" in tasks:
            print("\n=== BAI VOL + RANGE — " + args.symbol + " (smoke, chung fit) ===")
            vr = run_vol_range_task(X, close, atr, idx, candles,
                                    args.symbol, folds, args.epochs,
                                    masks_for_fold)
            for t in ("vol", "range"):
                if t in tasks:
                    all_results["tasks"][t] = vr[t]
        for task in tasks:
            if task == "reversal":
                print(f"\n=== BAI {task.upper()} — {args.symbol} (smoke) ===")
                all_results["tasks"][task] = run_task(
                    task, configs_of[task], X, close, atr, idx, valid_fn,
                    candles, args.symbol, folds, args.epochs, masks_for_fold)
    else:
        import ai2_common as C
        mpath = Path(args.manifest)
        if not mpath.exists():
            print(f"LOI: manifest chua co: {mpath}\n"
                  "  Agent Buoc A chua giao fixtures/ai2_manifest.json. "
                  "Dung che do smoke de kiem tra phuong phap, khong tu "
                  "chot so cuoi tren du lieu cu.")
            sys.exit(2)
        manifest = C.load_manifest(mpath)
        folds = C.get_folds(manifest)
        if args.fold_limit:
            folds = folds[:args.fold_limit]
        print(f"MANIFEST {manifest.get('version')}: {len(folds)} fold "
              f"(train {manifest['fold_definition']['train_weeks']} tuan + "
              f"val {manifest['fold_definition']['val_weeks']} tuan + "
              f"held-out {manifest['fold_definition']['heldout_weeks']} tuan, "
              f"buoc {manifest['fold_definition']['step_weeks']} tuan) — "
              f"tong held-out khong trung lap: "
              f"{manifest['fold_definition']['heldout_total_weeks_non_overlapping']} tuan")
        files = {"BTCUSDT": REPO / "fixtures" / "btcusdt_m1_2y.csv",
                 "ETHUSDT": REPO / "fixtures" / "ethusdt_m1_2y.csv"}
        want = [s.strip() for s in args.symbols.split(",") if s.strip()]
        for symbol, path in files.items():
            if symbol not in want:
                continue
            if not path.exists():
                print(f"CANH BAO: thieu file {path} — bo qua {symbol}.")
                continue
            candles = C.load_candles(path)
            n = len(candles)
            print(f"\ndu lieu: {n} nen M1 {symbol} — file {path.name}")
            X, idx, atr, close = build_X(candles, symbol)

            def masks_for_fold(fold, horizon, _idx=idx, _candles=candles):
                valid = np.ones(len(_idx), dtype=bool)  # BTC/ETH 24/7
                return C.fold_sample_masks(_idx, fold, horizon=horizon,
                                           lookback=LOOKBACK, valid=valid)

            def valid_fn(h, _idx=idx):
                return np.ones(len(_idx), dtype=bool)

            if "vol" in tasks or "range" in tasks:
                print(f"\n=== BAI VOL + RANGE — {symbol} (manifest, chung fit) ===")
                vr = run_vol_range_task(X, close, atr, idx, candles,
                                        symbol, folds, args.epochs,
                                        masks_for_fold)
                for t in ("vol", "range"):
                    if t in tasks:
                        prev = all_results["tasks"].setdefault(t, {"folds": []})
                        prev["folds"].extend(
                            [{**f, "symbol": symbol} for f in vr[t]["folds"]])
                        if "pooled_weighted" in vr[t]:
                            prev.setdefault("pooled_by_symbol", {})[symbol] = \
                                vr[t]["pooled_weighted"]
            for task in tasks:
                if task == "reversal":
                    print(f"\n=== BAI {task.upper()} — {symbol} (manifest) ===")
                    res = run_task(task, configs_of[task], X, close, atr, idx,
                                   valid_fn, candles, symbol, folds,
                                   args.epochs, masks_for_fold)
                    prev = all_results["tasks"].setdefault(task, {"folds": []})
                    prev["folds"].extend(
                        [{**f, "symbol": symbol} for f in res["folds"]])
                    if "pooled_weighted" in res:
                        prev.setdefault("pooled_by_symbol", {})[symbol] = \
                            res["pooled_weighted"]

    if args.out:
        with Path(args.out).open("w") as f:
            json.dump(all_results, f, indent=2, ensure_ascii=False)
        print(f"\nda ghi ket qua JSON: {args.out}")
    print("\nHOAN TAT. Nhac lai: che do smoke chi kiem tra phuong phap — "
          "so lieu cuoi BAT BUOC chay lai o che do manifest tren dataset "
          "cua Buoc A.")


if __name__ == "__main__":
    main()
