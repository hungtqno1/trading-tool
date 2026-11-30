#!/usr/bin/env python3
"""Huong B2 — Vong cai thien AI 2: du bao tren khung dai H1/H4 (GoldPulse).

Muc dich: do xem du bao tren khung dai co VUOT BASELINE THAT hay khong.
Thuoc do chinh la DELTA so voi baseline lop da so CUNG FOLD, khong phai
accuracy tuyet doi — bai hoc vong 1 (docs/ai-improvement-experiments.md
muc 5.1): H=15/60/120 cho accuracy tuyet doi 0,47/0,55/0,61 nhung
Delta -0,64/+0,04/-0,30 — accuracy tang chi vi baseline tang trong xu
huong giam, khong co ky nang that.

HOP DONG FOLD (cua Buoc A — scripts/ai2_common.py, fixtures/ai2_manifest.json):
  - Fold rolling: 12 tuan train + 4 tuan validation + 4 tuan held-out,
    buoc nhay 4 tuan; 22 fold, held-out khong trung lap, tong 88 tuan.
  - Ranh gioi cho bang CHI SO NEN M1 tren luoi chung bat dau
    2024-11-30 00:00 UTC: train_start_idx, val_start_idx,
    heldout_start_idx, fold_end_idx. Quy tac chong lan nhan qua ranh
    gioi (ai2_common.fold_sample_masks, ap dung y het o day):
      train: idx >= train_start va idx+H < val_start
      val:   idx >= val_start   va idx+H < heldout_start
      held:  idx >= heldout_start va idx+H < fold_end
  - Che do thi truong tung held-out co san trong manifest
    (fold["regime"][symbol]["label"]) — bao cao Delta theo tung che do.
  - Vang KHONG co fold (chi 45 ngay) — so cuoi chi do tren BTC/ETH 2y.

PHUONG PHAP KHUNG DAI
  - Gop nen M1 thanh nen H1 (60 phut) / H4 (240 phut), can theo gio UTC
    (bucket = ts // (minutes*60000)). CHI DUNG NEN DA DONG: chi giu
    bucket co du `minutes` nen M1 (bucket dau/cuoi thieu nen bi loai).
  - Ranh gioi fold M1 chuyen sang chi so nen gop bang chia nguyen cho
    so phut/khung (ranh gioi la boc cua tuan, chia het cho 60 va 240;
    du lieu bat dau dung 00:00 UTC nen luoi gop khop luoi M1).
  - 10 dac trung goc (docs/ai-model.md muc 1.1) tinh Y NGUYEN cong thuc
    tren nen GOP, bang fixtures/reference/reference.py (EMA21/EMA55,
    RSI14, ADX14, MACD, ATR14, Bollinger(20,2), Stochastic, SuperTrend
    cua KHUNG DAI). Lag deu theo don vi nen cua khung: ret5 = 5 nen H1
    (5 gio) tren H1, 5 nen H4 (20 gio) tren H4.
  - Warmup: 55 nen cua khung (EMA55) — H1: ~2,3 ngay; H4: ~9,2 ngay.
    Mau dau tien hop le o chi so 54 (giong v1/v2).
  - Nhan: r = (close[k+H] - close[k]) / ATR_khung[k]; up neu r > +thr,
    down neu r < -thr, con lai sideways. Thu thr = ±0,5 ATR (nhu v1)
    va ±1,0 ATR; moi lua chon nguong CHI QUYET TREN VALIDATION.
  - Mo hinh: logreg tuyen tinh 10 dac trung (tai dung lop Model cua
    scripts/train_ai_trend_v2.py — cung Adam full-batch, lr 0,05,
    1500 epoch, L2 1e-3, seed 42). Poly2/cay CHI THU neu logreg cho
    Delta duong tren validation (vong 1 da loai chung vi khong hon
    baseline) — xem --extra-models.

LOC NEN DONG CUA VANG (chi khi --gold-weekend-filter, chi dung o che do
smoke-test vi vang khong co fold):
  - Nhu v2: cua so dong cua = Fri >=22:00, Sat ca ngay, Sun <22:00 UTC.
    Mot nen gop bi danh dau "cham dong cua" neu BAT KY nen M1 nao
    trong bucket do roi vao cua so dong cua. Mau tai k chi hop le khi
    khong co nen gop nao trong [k-54, k+H] cham dong cua (lookback 54
    nen cua khung = cua so EMA55). Caveat nhu v2: chi bao de quy tinh
    tren toan bo chuoi nen gia tri tai k van chiu anh huong suy giam
    cua nen dong cua cu hon lookback — anh huong nho, ghi ro.

SO SANH H=5 (cung fold)
  - M1, H=5, nguong ±0,5 ATR (cau hinh v1), cung fold, cung quy tac
    chia mau cua A. Tra loi: khung dai hon 5 phut THAT hay chi la ao
    giac baseline.

THONG KE
  - Moi fold: accuracy, baseline lop da so cung fold, Delta (diem %),
    SAI SO CHUAN GHEP CAP cua Delta (d_i = 1[model dung] -
    1[baseline dung] tren cung mau; SE = sd(d)/sqrt(n)), CI 95% =
    Delta ± 1,96*SE; confusion; precision/recall tung lop (dac biet
    sideways co duoc doan khong); phan bo lop that va lop du doan.
  - Tong hop: Delta trung binh co trong so theo n + SE gop
    (sqrt(sum (n_f*se_f)^2)/sum n_f, gia dinh cac fold test doc lap
    vi khong trung lap) + tung fold rieng + gop theo che do thi truong
    — khong gop so roi giau fold xau.
  - TIEU CHI DAT (de tich hop): Delta >= +3 diem, CI 95% khong chua 0,
    tren >=4 tuan held-out khong trung lap, qua nhieu che do thi
    truong. Moc 80% tuyet doi KHONG phai tieu chi cho huong nay
    (baseline o khung dai da cao).

HE QUA SAN PHAM (neu thang): H1/H4 du bao 1-4 gio toi, KHONG khop chu
ky canh bao 5 phut (Pre-signal/Confirmed) — de xuat hien thi nhu chi
bao chan troi dai RIENG, khong thay the H=5.

Cach chay (tu repo root):
    # Smoke-test phuong phap tren du lieu hien co (KHONG phai so cuoi):
    python3 scripts/train_ai_trend_v3_long.py --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT --auto-folds 3
    python3 scripts/train_ai_trend_v3_long.py --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --gold-weekend-filter --auto-folds 3
    # Do cuoi tren manifest cua Buoc A (BTC/ETH 2y, 22 fold):
    python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol BTCUSDT
    python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol ETHUSDT
    # Thu them poly2/cay (chi chay neu logreg co Delta val duong):
    python3 scripts/train_ai_trend_v3_long.py --manifest fixtures/ai2_manifest.json --symbol BTCUSDT --extra-models

Chi doc CSV local (+ manifest). Khong goi API, khong key. Deterministic,
seed 42.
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
from train_ai_trend_v2 import Model, load_candles, train_logreg, softmax_logits  # noqa: E402  (tai dung logreg + load CSV)

SEED = 42
CLASSES = ["up", "sideways", "down"]
WARMUP_IDX = 54  # mau dau tien: nen thu 55 cua khung (EMA55), nhu v1/v2
LOOKBACK_BARS = 54

# (ten cau hinh, so phut/nen, horizon theo nen cua khung, ghi chu)
# H1H24 / H4H6 (du bao 24h toi) la THU THEM ngoai yeu cau.
CONFIGS = [
    ("M1-H5", 1, 5, "tham chieu v1 (cung fold)"),
    ("H1-H1", 60, 1, "khung dai, 1 gio toi"),
    ("H1-H4", 60, 4, "khung dai, 4 gio toi"),
    ("H4-H1", 240, 1, "khung dai, 4 gio toi"),
    ("H1-H24", 60, 24, "THU THEM: 24 gio toi"),
    ("H4-H6", 240, 6, "THU THEM: 24 gio toi"),
]
THRESHOLDS_LONG = (0.5, 1.0)
THRESHOLDS_M1 = (0.5,)


def parse_iso(s: str) -> int:
    dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp() * 1000)


def fmt_ts(ms: int) -> str:
    return datetime.fromtimestamp(ms / 1000, timezone.utc).strftime("%Y-%m-%d %H:%M")


def is_closed_m1(dt: datetime) -> bool:
    wd, h = dt.weekday(), dt.hour
    return (wd == 4 and h >= 22) or wd == 5 or (wd == 6 and h < 22)


def aggregate_closed(candles, minutes: int):
    """Gop M1 -> nen `minutes` phut. CHI GIU bucket DU nen (nen da dong).

    Tra (bars, closed_flags): bars la dict ts/o/h/l/c/v; closed_flags[k]
    True neu bat ky nen M1 nao trong bucket k roi vao cua so dong cua
    vang (chi co y nghia khi ap dung loc weekend; voi BTC/ETH luon False).
    """
    step = minutes * 60_000
    buckets = {}
    for c in candles:
        b = c["ts"] // step
        if b not in buckets:
            buckets[b] = {"ts": b * step, "o": c["o"], "h": c["h"],
                          "l": c["l"], "c": c["c"], "v": c["v"], "n": 1,
                          "closed": is_closed_m1(
                              datetime.fromtimestamp(c["ts"] / 1000, timezone.utc))}
        else:
            g = buckets[b]
            g["h"] = max(g["h"], c["h"])
            g["l"] = min(g["l"], c["l"])
            g["c"] = c["c"]
            g["v"] += c["v"]
            g["n"] += 1
            g["closed"] = g["closed"] or is_closed_m1(
                datetime.fromtimestamp(c["ts"] / 1000, timezone.utc))
    out, closed = [], []
    for k in sorted(buckets):
        g = buckets[k]
        if g["n"] != minutes:
            # Bucket thieu nen = chua dong (vd bucket cuoi du lieu) -> loai.
            continue
        out.append({"ts": g["ts"], "o": g["o"], "h": g["h"], "l": g["l"],
                    "c": g["c"], "v": g["v"]})
        closed.append(g["closed"])
    return out, np.array(closed, dtype=bool)


def _arr(d):
    return np.array([v if v is not None else np.nan for v in d], dtype=float)


def closed_flags_m1(candles):
    """Co dong cua vang (Fri>=22:00, Sat, Sun<22:00 UTC) cho tung nen M1,
    tinh vector hoa tu ts (khong dung datetime tung nen).
    1970-01-01 la thu 5 -> weekday (Mon=0) = (ngay + 3) % 7."""
    ts = np.array([c["ts"] for c in candles], dtype=np.int64)
    days = ts // 86_400_000
    wd = (days + 3) % 7
    hh = (ts // 3_600_000) % 24
    return ((wd == 4) & (hh >= 22)) | (wd == 5) | ((wd == 6) & (hh < 22))


def build_frame_features(candles, minutes: int, horizon: int,
                         bars=None, closed=None):
    """10 dac trung goc tren nen gop + ret tho. Tra (X, idx, closed, bars, ret).

    idx = chi so nen gop cua mau; X chi tinh tu nen <= k (da dong);
    ret = (close[k+H] - close[k]) / ATR_khung[k] — nhan suy ra tu ret
    theo tung nguong (labels_from_ret). first_idx = 54 (warmup EMA55
    cua khung). Cong thuc dac trung Y HET v2 (build_features_labels) —
    chi khac la tinh tren nen gop thay vi nen M1.
    Dat trung chi tinh MOT LAN cho moi (khung, horizon); nhan theo
    nguong tinh rieng (re, khong tinh lai dac trung).
    """
    if bars is None:
        if minutes == 1:
            # Khong gop: nen gop = nen M1 (tranh vong lap gop 1M nen).
            bars, closed = candles, closed_flags_m1(candles)
        else:
            bars, closed = aggregate_closed(candles, minutes)
    n = len(bars)
    close = np.array([b["c"] for b in bars], dtype=float)
    ema21 = _arr(ref.calc_ema(bars)["value"])
    ema55 = _arr(ref.calc_ema_cloud(bars)["slow"])
    atr = _arr(ref.calc_atr(bars)["value"])
    rsi = _arr(ref.calc_rsi(bars)["value"])
    stoch_k = _arr(ref.calc_stochastic(bars)["k"])
    macd_hist = _arr(ref.calc_macd(bars)["histogram"])
    adx = _arr(ref.calc_adx(bars)["adx"])
    st_dir = _arr(ref.calc_supertrend(bars)["dir"])
    bb = ref.calc_bollinger(bars)
    bb_u, bb_l = _arr(bb["upper"]), _arr(bb["lower"])

    idx = np.arange(WARMUP_IDX, n - horizon)
    cols = [
        (ema21[idx] - ema21[idx - 5]) / (5.0 * atr[idx]),
        (close[idx] - ema55[idx]) / atr[idx],
        (ema21[idx] - ema55[idx]) / atr[idx],
        (rsi[idx] - 50.0) / 50.0,
        adx[idx] / 100.0,
        macd_hist[idx] / atr[idx],
        (close[idx] - close[idx - 5]) / atr[idx],
        2.0 * (close[idx] - bb_l[idx]) / (bb_u[idx] - bb_l[idx]) - 1.0,
        (stoch_k[idx] - 50.0) / 50.0,
        st_dir[idx],
    ]
    X = np.column_stack(cols)
    ret = (close[idx + horizon] - close[idx]) / atr[idx]
    assert np.isfinite(X).all(), "dac trung co NaN — kiem tra warmup khung dai"
    return X, idx, closed, bars, ret


def labels_from_ret(ret, threshold: float):
    """Nhan up/sideways/down tu ret theo nguong ±threshold ATR."""
    return np.where(ret > threshold, 0,
                    np.where(ret < -threshold, 2, 1)).astype(int)


def validity_mask(closed, idx, horizon):
    """True neu khong co nen gop nao trong [k-54, k+H] cham cua so dong cua.

    Chi dung cho vang (--gold-weekend-filter); voi BTC/ETH closed toan
    False nen moi mau deu hop le. Tuong duong cap khung voi quy tac v2
    (lookback 54 nen cua khung = cua so EMA55 cua khung).
    """
    if not closed.any():
        return np.ones(len(idx), dtype=bool)
    cs = np.concatenate([[0], np.cumsum(closed.astype(np.int64))])
    lo = idx - LOOKBACK_BARS
    hi = idx + horizon + 1  # slice [lo, hi) = [k-54, k+H]
    return (cs[hi] - cs[lo]) == 0


def fold_masks(idx, fold_agg, horizon, valid):
    """Chia mau theo ranh gioi fold — Y HET ai2_common.fold_sample_masks.

    fold_agg: dict train_start/val_start/heldout_start/fold_end theo
    CHI SO NEN GOP (da chuyen tu chi so M1 bang chia cho so phut/khung).
    """
    ok = np.asarray(valid, dtype=bool)
    tr = ok & (idx >= fold_agg["train_start_idx"]) & (idx + horizon < fold_agg["val_start_idx"])
    va = ok & (idx >= fold_agg["val_start_idx"]) & (idx + horizon < fold_agg["heldout_start_idx"])
    te = ok & (idx >= fold_agg["heldout_start_idx"]) & (idx + horizon < fold_agg["fold_end_idx"])
    return tr, va, te


def fit_logreg_predict(Xtr, ytr, Xte, epochs, l2=1e-3):
    """Fit logreg tuyen tinh bang train_logreg cua v2 (Adam full-batch)
    roi tra argmax proba tren Xte. Chuan hoa z-score bang mean/std cua
    train (nhu Model cua v2). epochs tham so hoa de dung gia tri da
    kiem chung hoi tu (mac dinh 1500 nhu v1/v2)."""
    mu = Xtr.mean(axis=0)
    sd = np.where(Xtr.std(axis=0) == 0, 1.0, Xtr.std(axis=0))
    W, b = train_logreg((Xtr - mu) / sd, ytr, l2=l2, epochs=epochs)
    return softmax_logits(((Xte - mu) / sd) @ W.T + b).argmax(axis=1)


def eval_metrics(y_true, y_pred):
    """Accuracy, baseline, Delta + CI 95% GHEP CAP, confusion, P/R tung lop."""
    n = len(y_true)
    acc = float((y_true == y_pred).mean())
    counts = np.bincount(y_true, minlength=3)
    maj = int(counts.argmax())
    base = float(counts[maj] / n)
    # Delta ghep cap: d_i = 1[model dung] - 1[baseline dung] tren cung mau.
    d = (y_true == y_pred).astype(float) - (y_true == maj).astype(float)
    delta = float(d.mean())
    se = float(d.std(ddof=1) / math.sqrt(n)) if n > 1 else 0.0
    se_acc = math.sqrt(acc * (1 - acc) / n) if n else 0.0
    cm = [[int(((y_true == i) & (y_pred == j)).sum())
           for j in range(3)] for i in range(3)]
    per_class = []
    for i in range(3):
        tp = cm[i][i]
        prec = tp / max(1, sum(cm[r][i] for r in range(3)))
        rec = tp / max(1, sum(cm[i]))
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) > 0 else 0.0
        per_class.append({"class": CLASSES[i],
                          "precision": round(prec, 4), "recall": round(rec, 4),
                          "f1": round(f1, 4), "support": int(sum(cm[i]))})
    pred_counts = [int((y_pred == j).sum()) for j in range(3)]
    return {"n": n, "accuracy": round(acc, 4),
            "accuracy_se": round(se_acc, 4),
            "baseline_majority": round(base, 4),
            "majority_class": CLASSES[maj],
            "delta": round(delta, 4),
            "delta_pp": round(delta * 100, 2),
            "delta_se": round(se, 4),
            "delta_se_pp": round(se * 100, 2),
            "delta_ci95_pp": [round((delta - 1.96 * se) * 100, 2),
                              round((delta + 1.96 * se) * 100, 2)],
            "ci_excludes_zero": bool(abs(delta) > 1.96 * se),
            "confusion_matrix": cm, "per_class": per_class,
            "true_counts": [int(v) for v in counts],
            "pred_counts": pred_counts}


def run_fold(X, y, idx, ts_array, fold_agg, horizon, model_kind="logreg",
             l2=1e-3, min_leaf=200, eval_val=True, epochs=1500):
    """Fit tren train -> do val; fit lai tren train+val -> do test MOT LAN.

    Tra (val_metrics | None, test_metrics | None, ranges). Khong fit
    tren test. Chuan hoa (mean/std) chi tinh tren mau train cua fold.
    """
    tr_m, va_m, te_m = fold_masks(idx, fold_agg, horizon, np.ones(len(idx), dtype=bool))
    tr, va, te = np.where(tr_m)[0], np.where(va_m)[0], np.where(te_m)[0]
    if len(tr) == 0 or len(va) == 0 or len(te) == 0:
        return None, None, None

    def fit_predict(tr_idx, te_idx):
        if model_kind == "logreg":
            return fit_logreg_predict(X[tr_idx], y[tr_idx], X[te_idx],
                                      epochs=epochs, l2=l2)
        kw = {"l2": l2}
        if model_kind == "tree":
            kw.update(max_depth=4, min_leaf=min(min_leaf, max(10, len(tr_idx) // 10)))
        if model_kind == "samme":
            kw.update(rounds=30, min_leaf=min(min_leaf, max(10, len(tr_idx) // 10)))
        m = Model(model_kind, **kw)
        m.fit(X[tr_idx], y[tr_idx])
        return m.predict_proba(X[te_idx]).argmax(axis=1)

    val_m = None
    if eval_val:
        val_m = eval_metrics(y[va], fit_predict(tr, va))
    test_m = eval_metrics(y[te], fit_predict(np.concatenate([tr, va]), te))
    ranges = {
        "train": (fmt_ts(int(ts_array[idx[tr[0]]])), fmt_ts(int(ts_array[idx[tr[-1]]]))),
        "val": (fmt_ts(int(ts_array[idx[va[0]]])), fmt_ts(int(ts_array[idx[va[-1]]]))),
        "test": (fmt_ts(int(ts_array[idx[te[0]]])), fmt_ts(int(ts_array[idx[te[-1]]]))),
    }
    return val_m, test_m, ranges


def pooled(fold_metrics):
    """Delta tong hop: trung binh co trong so theo n + SE gop + so fold Delta>0."""
    tot_n = sum(m["n"] for m in fold_metrics)
    delta = sum(m["n"] * m["delta"] for m in fold_metrics) / tot_n
    se = math.sqrt(sum((m["n"] * m["delta_se"]) ** 2
                       for m in fold_metrics)) / tot_n
    return {"n_total": tot_n,
            "delta_pp": round(delta * 100, 2),
            "delta_se_pp": round(se * 100, 2),
            "delta_ci95_pp": [round((delta - 1.96 * se) * 100, 2),
                              round((delta + 1.96 * se) * 100, 2)],
            "ci_excludes_zero": bool(abs(delta) > 1.96 * se),
            "folds_delta_positive": sum(1 for m in fold_metrics if m["delta"] > 0),
            "n_folds": len(fold_metrics)}


def auto_folds(n_candles, train_days, val_days, test_days, step_days):
    """Fold rolling thu nho cho smoke-test, cung schema chi so M1 nhu A.

    Fold k: train [k*step, k*step+train), val [.., ..+val),
    held-out [.., ..+test). Chi so tinh theo nen M1 (1 ngay = 1440 nen).
    """
    day = 1440
    folds = []
    k = 0
    while True:
        tr_s = k * step_days * day
        va_s = tr_s + train_days * day
        he_s = va_s + val_days * day
        fe = he_s + test_days * day
        if fe > n_candles:
            break
        folds.append({"id": k, "name": f"S{k}",
                      "train_start_idx": tr_s, "val_start_idx": va_s,
                      "heldout_start_idx": he_s, "fold_end_idx": fe,
                      "regime": None})
        k += 1
    return folds


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=None)
    ap.add_argument("--symbol", default="BTCUSDT")
    ap.add_argument("--manifest", default=None)
    ap.add_argument("--auto-folds", type=int, default=3,
                    help="so fold toi da o che do smoke-test")
    ap.add_argument("--train-days", type=int, default=12)
    ap.add_argument("--val-days", type=int, default=4)
    ap.add_argument("--test-days", type=int, default=4)
    ap.add_argument("--step-days", type=int, default=4)
    ap.add_argument("--gold-weekend-filter", action="store_true")
    ap.add_argument("--extra-models", action="store_true",
                    help="chi chay poly2/cay neu logreg co Delta val duong")
    ap.add_argument("--l2", type=float, default=1e-3)
    ap.add_argument("--epochs", type=int, default=1500,
                    help="so epoch Adam cho logreg (mac dinh 1500 nhu v1/v2; "
                    "chi giam khi co kiem chung hoi tu tren train)")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    manifest_mode = args.manifest is not None
    if manifest_mode:
        with Path(args.manifest).open() as f:
            man = json.load(f)
        assert args.symbol in man["files"], \
            f"manifest khong co {args.symbol} (chi co {list(man['files'])})"
        data_path = REPO / "fixtures" / man["files"][args.symbol]["file"]
        gold_filter = False  # BTC/ETH giao dich 24/7, khong loc weekend
        folds = []
        for fl in man["folds"]:
            reg = fl.get("regime", {}).get(args.symbol)
            folds.append({
                "id": fl["id"], "name": f"F{fl['id']}",
                "train_start_idx": fl["train_start_idx"],
                "val_start_idx": fl["val_start_idx"],
                "heldout_start_idx": fl["heldout_start_idx"],
                "fold_end_idx": fl["fold_end_idx"],
                "regime": reg["label"] if reg else None,
                "regime_detail": reg,
            })
        print(f"manifest: {args.manifest} — {len(folds)} fold, symbol={args.symbol}, "
              f"data={data_path.name}")
    else:
        assert args.data, "can --data hoac --manifest"
        data_path = Path(args.data)
        gold_filter = args.gold_weekend_filter

    candles = load_candles(data_path)
    n_m1 = len(candles)
    t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
    t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
    print(f"du lieu: {n_m1} nen M1 {args.symbol}, {t0} -> {t1} UTC "
          f"(gold_weekend_filter={gold_filter})")

    if not manifest_mode:
        folds = auto_folds(n_m1, args.train_days, args.val_days,
                           args.test_days, args.step_days)[:args.auto_folds]
        print(f"SMOKE-TEST: {len(folds)} auto-fold rolling "
              f"({args.train_days}d train / {args.val_days}d val / "
              f"{args.test_days}d test, buoc {args.step_days}d) — "
              f"KHONG phai so cuoi, cho manifest cua Buoc A")

    # --- Chuan bi frame (tinh 1 lan, dung cho moi fold) ---------------------
    # Gop M1 -> H1/H4 chi lam 1 lan cho moi minutes (cac horizon cung
    # khung dung chung nen gop).
    agg_cache = {}
    frames = {}  # (minutes, horizon) -> (per_thr, ts_array)
    for name, minutes, horizon, _note in CONFIGS:
        thresholds = THRESHOLDS_M1 if minutes == 1 else THRESHOLDS_LONG
        # Du lieu phai bat dau dung moc khung (00:00 UTC) de luoi gop
        # khop luoi M1 cua fold.
        assert candles[0]["ts"] % (minutes * 60_000) == 0, \
            f"{name}: du lieu khong bat dau dung moc {minutes} phut"
        if minutes not in agg_cache:
            if minutes == 1:
                agg_cache[minutes] = (candles, closed_flags_m1(candles))
            else:
                agg_cache[minutes] = aggregate_closed(candles, minutes)
        _bars, _closed = agg_cache[minutes]
        X, idx, closed, bars, ret = build_frame_features(
            candles, minutes, horizon, bars=_bars, closed=_closed)
        ts_array = np.array([b["ts"] for b in bars], dtype=np.int64)
        valid = validity_mask(closed, idx, horizon) if gold_filter \
            else np.ones(len(idx), dtype=bool)
        print(f"  frame {name}: {len(bars)} nen gop, "
              f"{int(valid.sum())}/{len(idx)} mau hop le "
              f"(loai {int((~valid).sum())} cham cua so dong cua)")
        per_thr = {}
        for thr in thresholds:
            y = labels_from_ret(ret, thr)
            per_thr[thr] = (X[valid], y[valid], idx[valid])
        frames[(minutes, horizon)] = (per_thr, ts_array)

    results = {"symbol": args.symbol,
               "data_file": Path(data_path).name,
               "data_range_utc": [t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
                                  t1.strftime("%Y-%m-%dT%H:%M:%SZ")],
               "manifest_mode": manifest_mode,
               "gold_weekend_filter": gold_filter,
               "seed": SEED, "epochs": args.epochs, "l2": args.l2,
               "configs": {}}

    for name, minutes, horizon, note in CONFIGS:
        thresholds = THRESHOLDS_M1 if minutes == 1 else THRESHOLDS_LONG
        per_thr, ts_array = frames[(minutes, horizon)]
        cfg_rows, val_rows = [], []
        chosen_by_fold = []
        for fold in folds:
            # Chuyen ranh gioi M1 -> chi so nen gop (chia nguyen; ranh
            # gioi la boc cua tuan nen chia het cho 60 va 240).
            f_agg = {k: fold[k] // minutes for k in
                     ("train_start_idx", "val_start_idx",
                      "heldout_start_idx", "fold_end_idx")}
            # 1) Chon nguong tren VALIDATION (moi nguong: fit train).
            best = None
            for thr in thresholds:
                X, y, idx = per_thr[thr]
                val_m, _t, _r = run_fold(X, y, idx, ts_array, f_agg,
                                         horizon, model_kind="logreg",
                                         l2=args.l2, epochs=args.epochs)
                if val_m is None:
                    continue
                val_rows.append({"fold": fold["name"], "config": name,
                                 "threshold": thr, "regime": fold.get("regime"),
                                 **val_m})
                if best is None or val_m["delta"] > best[0]["delta"]:
                    best = (val_m, thr)
            if best is None:
                print(f"[{name} | {fold['name']}] khong du mau — bo qua")
                continue
            val_m, thr = best
            # 2) Fit lai tren train+val, do test MOT LAN.
            X, y, idx = per_thr[thr]
            _v, test_m, ranges = run_fold(X, y, idx, ts_array, f_agg,
                                          horizon, model_kind="logreg",
                                          l2=args.l2, eval_val=False,
                                          epochs=args.epochs)
            row = {"fold": fold["name"], "config": name, "threshold": thr,
                   "regime": fold.get("regime"),
                   "val_delta_pp": val_m["delta_pp"], "ranges": ranges,
                   **test_m}
            cfg_rows.append(row)
            chosen_by_fold.append(thr)
            print(f"[{name} | {fold['name']} | thr=±{thr} | "
                  f"regime={fold.get('regime')}] "
                  f"test {ranges['test'][0]}->{ranges['test'][1]} "
                  f"n={test_m['n']} acc={test_m['accuracy']:.4f} "
                  f"base={test_m['baseline_majority']:.4f} "
                  f"({test_m['majority_class']}) "
                  f"Delta={test_m['delta_pp']:+.2f}pp "
                  f"CI95=[{test_m['delta_ci95_pp'][0]:+.2f}, "
                  f"{test_m['delta_ci95_pp'][1]:+.2f}] "
                  f"pred_sideways={test_m['pred_counts'][1]}/"
                  f"{test_m['n']} (val Delta={val_m['delta_pp']:+.2f}pp)")
        if cfg_rows:
            pool = pooled(cfg_rows)
            # Gop theo che do thi truong (neu manifest co regime).
            by_regime = {}
            if any(r.get("regime") for r in cfg_rows):
                groups = {}
                for r in cfg_rows:
                    groups.setdefault(r.get("regime"), []).append(r)
                by_regime = {k: pooled(v) for k, v in groups.items()}
            print(f"[{name}] TONG HOP: n={pool['n_total']} "
                  f"Delta={pool['delta_pp']:+.2f}pp "
                  f"CI95=[{pool['delta_ci95_pp'][0]:+.2f}, "
                  f"{pool['delta_ci95_pp'][1]:+.2f}] "
                  f"CI loai 0: {pool['ci_excludes_zero']} | "
                  f"fold Delta>0: {pool['folds_delta_positive']}/{pool['n_folds']} | "
                  f"nguong chon: {chosen_by_fold}")
            for rg, p in by_regime.items():
                print(f"[{name}]   che do '{rg}': n={p['n_total']} "
                      f"Delta={p['delta_pp']:+.2f}pp "
                      f"CI95=[{p['delta_ci95_pp'][0]:+.2f}, "
                      f"{p['delta_ci95_pp'][1]:+.2f}] "
                      f"({p['n_folds']} fold)")
            results["configs"][name] = {
                "minutes_per_bar": minutes, "horizon_bars": horizon,
                "note": note, "thresholds_tried": list(thresholds),
                "folds": cfg_rows, "pooled": pool,
                "pooled_by_regime": by_regime,
                "validation_by_threshold": val_rows}
        else:
            results["configs"][name] = {"note": note, "folds": [],
                                        "pooled": None}

    # --- Poly2 / cay: CHI neu logreg co Delta val duong (gop) ---------------
    if args.extra_models:
        print("\n--extra-models: kiem tra dieu kien mo (logreg Delta val duong) --")
        for name, minutes, horizon, _note in CONFIGS:
            if minutes == 1:
                continue
            cfg = results["configs"].get(name)
            if not cfg or not cfg.get("validation_by_threshold"):
                continue
            val_rows = cfg["validation_by_threshold"]
            tot_n = sum(r["n"] for r in val_rows)
            val_delta = sum(r["n"] * r["delta"] for r in val_rows) / tot_n
            print(f"[{name}] Delta val gop (moi nguong, moi fold): "
                  f"{val_delta * 100:+.2f}pp")
            if val_delta <= 0:
                print(f"  -> KHONG mo poly2/cay cho {name} "
                      f"(logreg khong co tin hieu Delta duong tren val — "
                      f"vong 1 da loai chung vi ly do nay)")
                continue
            per_thr, ts_array = frames[(minutes, horizon)]
            for kind in ("logreg-poly2", "tree"):
                rows = []
                thr_by_fold = {r["fold"]: r["threshold"] for r in cfg["folds"]}
                for fold in folds:
                    if fold["name"] not in thr_by_fold:
                        continue
                    thr = thr_by_fold[fold["name"]]
                    f_agg = {k: fold[k] // minutes for k in
                             ("train_start_idx", "val_start_idx",
                              "heldout_start_idx", "fold_end_idx")}
                    X, y, idx = per_thr[thr]
                    _v, test_m, ranges = run_fold(
                        X, y, idx, ts_array, f_agg, horizon,
                        model_kind=kind, l2=args.l2, eval_val=False,
                        epochs=args.epochs)
                    if test_m is None:
                        continue
                    rows.append({"fold": fold["name"],
                                 "config": f"{name}-{kind}",
                                 "threshold": thr,
                                 "regime": fold.get("regime"),
                                 "ranges": ranges, **test_m})
                    print(f"[{name}-{kind} | {fold['name']}] n={test_m['n']} "
                          f"acc={test_m['accuracy']:.4f} "
                          f"Delta={test_m['delta_pp']:+.2f}pp "
                          f"CI95=[{test_m['delta_ci95_pp'][0]:+.2f}, "
                          f"{test_m['delta_ci95_pp'][1]:+.2f}]")
                if rows:
                    print(f"[{name}-{kind}] TONG HOP: {pooled(rows)}")
                    results["configs"][f"{name}-{kind}"] = {
                        "minutes_per_bar": minutes, "horizon_bars": horizon,
                        "note": f"{kind}, chi mo vi logreg Delta val duong",
                        "folds": rows, "pooled": pooled(rows)}

    # --- Ket luan dat/khong dat (chi co y nghia o che do manifest) -----------
    if manifest_mode:
        total_test_days = sum(
            (f["fold_end_idx"] - f["heldout_start_idx"]) / 1440
            for f in folds)
        print(f"\nTong held-out: {total_test_days:.1f} ngay, "
              f"{len(folds)} fold khong trung lap")
        for name in ("H1-H1", "H1-H4", "H4-H1"):
            cfg = results["configs"].get(name)
            if not cfg or not cfg.get("pooled"):
                continue
            p = cfg["pooled"]
            ok = (p["delta_pp"] >= 3.0 and p["ci_excludes_zero"]
                  and total_test_days >= 28)
            print(f"[{name}] {'DAT' if ok else 'KHONG DAT'}: "
                  f"Delta={p['delta_pp']:+.2f}pp CI95={p['delta_ci95_pp']} "
                  f"(tieu chi: Delta>=+3pp, CI khong chua 0, >=28 ngay held-out)")

    out = Path(args.out) if args.out else \
        REPO / "docs" / ("ai-improvement-v2-long-results.json"
                         if manifest_mode else
                         "ai2_long_smoke_results.json")
    with out.open("w") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)
    print(f"\nda ket qua JSON: {out}")


if __name__ == "__main__":
    main()
