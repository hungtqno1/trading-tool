#!/usr/bin/env python3
"""Du bao co chon loc + hieu chuan DUNG CACH — vong cai thien AI 2, Huong B1.

Mo hinh goc: hoi quy logistic da lop (3 lop up/sideways/down), 10 dac
trung goc, H=5 (mac dinh), nhu v1/v2 — `scripts/train_ai_trend.py`,
`scripts/train_ai_trend_v2.py`. Script nay TAI DUNG code tinh dac trung,
nhan va loai nen dong cua cuoi tuan cua v2 (import tu
`train_ai_trend_v2`), khong viet lai.

BAI HOC VONG 1 (phai tranh):
  - Vong 1 loc theo confidence tho tren validation H=60: bin 0,5-0,6
    dung 60,7% (val) nhung chi 42,9% (held-out); gating conf>=0,5:
    val 0,6071 @ 38,6% coverage, held-out 0,4306 @ 59,5% — DAO NGUOC.
  - Nguyen nhan phuong phap: confidence tho CHUA BAO GIO duoc hieu
    chuan, va bat ky "hieu chuan" nao fit tren cung tap se do cung
    deu SAI. O day moi calibrator chi duoc fit tren du bao
    OUT-OF-FOLD (OOF) — mo hinh goc chua bao gio thay cac mau do khi
    fit — va do hieu chuan duoc kiem tra tren tap validation / held-out
    HOAN TOAN RIENG BIET.

PHUONG PHAP (xem `docs/ai-improvement-v2-selective.md`):
  1. Chia theo thoi gian, khong xao tron, khong look-ahead (chi dung
     nen da dong tai t; nhan can close[t+H]).
  2. OOF expanding-window: chia tap fit thanh K fold lien tuc theo
     thoi gian; fold k duoc du bao boi mo hinh chi train tren cac fold
     < k. Fold 0 khong co OOF (chi lam tap train khoi dong).
  3. Calibrator fit TREN OOF (khong bao gio fit tren tap se do):
       - raw:         confidence tho = max softmax (doi chieu).
       - temperature: mot nhiet do T>0 tren logits, toi thieu NLL
                      tren OOF (Platt dang nhiet do, da lop).
       - platt:       hoi quy logistic tren logit(max_p) -> P(argmax
                      dung) tren OOF; day la hieu chuan TRUC TIEP cho
                      quyet dinh chon loc (nguong tren P(dung)).
       - isotonic:    PAVA tren (max_p, dung/sai) OOF — anh xa don
                      dieu tung bac, khong tham so.
  4. Du bao co chon loc: tra ABSTAIN khi confidence da hieu chuan
     < tau; luoi tau = 0,5 / 0,6 / 0,7 / 0,8 / 0,9 (+ 0,0 = du bao
     het, lam hang doi chieu).
  5. Moi lua chon (H, calibrator, tau) chi quyet tren VALIDATION.
     Held-out moi fold chi do MOT LAN cho cau hinh da chot.
  6. Moi o selective deu bao cao: accuracy tren tap DA du bao,
     coverage, n (BAT BUOC), baseline lop da so tren CUNG tap da du
     bao, Delta, KTC 95% (Wilson cho accuracy; bootstrap ghep cap
     cho Delta), ECE + bang reliability truoc/sau hieu chuan.

TIEU CHI DAT (de tich hop, theo giao thuc kiem chung R7 Phu luc 2):
  accuracy >= 80% tren tap da du bao, coverage >= 5%, Delta >= +3
  diem vs baseline tren CUNG tap da du bao voi KTC 95% khong chua 0,
  tren >= 4 tuan held-out khong trung lap, n >= 100, can duoi Wilson
  >= 70%, hieu chuan chuyen duoc sang held-out (ECE + reliability
  val vs held-out tuong dong). Neu khong dat: KHONG ha chuan.

CHE DO CHAY (tu repo root):
    # Smoke-test phuong phap tren du lieu hien co (KHONG phai so cuoi):
    python3 scripts/train_ai_trend_v3_selective.py --mode explore --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --horizons 5,15,60
    python3 scripts/train_ai_trend_v3_selective.py --mode explore --data fixtures/btcusdt_m1_30d.csv --symbol BTCUSDT --horizons 5,15,60
    # Sau khi chot cau hinh tren validation, do held-out MOT LAN:
    python3 scripts/train_ai_trend_v3_selective.py --mode final --data fixtures/xauusd_m1_45d.csv --symbol XAUUSD --horizon 60 --calibrator platt
    # Vong chinh thuc tren dataset + fold cua Buoc A (khi co manifest):
    python3 scripts/train_ai_trend_v3_selective.py --mode manifest --manifest fixtures/ai2_manifest.json --horizons 5,15,60

  Manifest — che do chinh thuc, theo Buoc A (scripts/ai2_common.py,
  fixtures/ai2_manifest.json): 22 fold walk-forward rolling
  (12 tuan train + 4 tuan val + 4 tuan held-out, buoc 4 tuan, luoi M1
  chung tu 2024-11-30 UTC), held-out khong trung lap, tong 88 tuan.
  Du lieu BTC/ETH 2 nam (fixtures/btcusdt_m1_2y.csv,
  fixtures/ethusdt_m1_2y.csv). Vang: --mode manifest-gold dung gold_folds
  cua manifest (fixtures/xauusd_m1_multiyear.csv, 22 fold, ranh gioi
  timestamp, mask gold_validity_mask + gold_fold_sample_masks cua
  ai2_common). Neu chua co manifest/gold_folds, che do manifest bao loi
  ro rang thay vi tu che so lieu.
  Vang MO RONG: --mode manifest-gold-ext dung gold_folds_ext cua
  manifest (56 fold, cung giao thuc, neo 2022-04-05 03:11 UTC, file
  1.830.000 nen 2022-04-05 -> 2026-11-30). Bo nay la bo CHINH cho vang
  tu nay; KHONG cong don ket qua voi bo 22 fold 2 nam (held-out hai bo
  trung nhau mot phan do moc neo khac). Code chay giong het
  manifest-gold, chi khac nguon fold (get_gold_folds_ext).
  Vang DAY DU 6,6 nam: --mode manifest-gold-full dung gold_folds_full
  cua manifest (neo 2020-04-06, file 2.530.315 nen 2020-04-06 ->
  2026-11-30 — du lieu nhieu nam CHINH THUC cua vong 2, khong mo rong
  them). Mode nay DOI ai2_common.get_gold_folds_full() va khoa
  manifest["gold_folds_full"]; neu chua co, script bao loi ro rang
  (exit 2) thay vi chay sai bo fold. CHI chay gold final tren bo full;
  bo ext 56 fold KHONG dung cho final (chi dung de do thoi gian chay:
  1 fold H=60 het 83s tren file 2,53 trieu nen).

RANG BUOC: chi dung CSV local (+ Binance public neu can, khong key).
  Khong sklearn. numpy 1.26.4 / scipy 1.11.4. Deterministic, seed 42.
  Khong cham apps/desktop/, weights-v*.json, hay file TypeScript nao.
"""

import argparse
import json
import math
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy.optimize import minimize, minimize_scalar

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import train_ai_trend_v2 as v2  # noqa: E402  (tai dung dac trung/nhan/validity)

SEED = 42
CLASSES = v2.CLASSES
TAUS_DEFAULT = (0.5, 0.6, 0.7, 0.8, 0.9)
OOF_FOLDS = 4
EPOCHS = 1500
Z95 = 1.96


# --------------------------------------------------------------------------
# Mo hinh goc (logreg, nhu v1/v2) — tra ca logits de hieu chuan nhiet do
# --------------------------------------------------------------------------
def train_logreg_lbfgs(X, y, l2=v2.L2_LAMBDA, maxiter=300):
    """Cung bai toan loi (multinomial logreg + L2) nhu Adam cua v1/v2,
    giai bang L-BFGS (scipy). Kiem chung tuong duong tren tap XAU
    train-sub H=5: L-BFGS 102 it, 2,2s (Adam 1500 ep: 29,9s), cung
    accuracy val 0,3806, cung NLL val 1,0893, max|dW| = 0,0001.
    Dung cho che do manifest (121k mau/fold — Adam se mat ~100s/fit).
    """
    n, d = X.shape
    k = len(CLASSES)
    Y = np.eye(k)[y]

    def loss_grad(theta):
        W = theta[:k * d].reshape(k, d)
        b = theta[k * d:]
        Z = X @ W.T + b
        Z -= Z.max(axis=1, keepdims=True)
        E = np.exp(Z)
        P = E / E.sum(axis=1, keepdims=True)
        loss = float(-np.log(np.clip(P[np.arange(n), y], 1e-12, 1)).mean()
                     + 0.5 * l2 * (W * W).sum())
        G = (P - Y) / n
        gW = G.T @ X + l2 * W
        gb = G.sum(axis=0)
        return loss, np.concatenate([gW.ravel(), gb])

    rng = np.random.default_rng(SEED)
    x0 = np.concatenate([rng.normal(0, 0.01, size=k * d), np.zeros(k)])
    res = minimize(loss_grad, x0, jac=True, method="L-BFGS-B",
                   options={"maxiter": maxiter, "ftol": 1e-12, "gtol": 1e-8})
    W = res.x[:k * d].reshape(k, d)
    b = res.x[k * d:]
    return W, b


def fit_logreg_std(X, y, epochs=EPOCHS, l2=v2.L2_LAMBDA, lr=v2.LEARNING_RATE,
                   solver="adam"):
    """Fit logreg tren X (tho); chuan hoa z-score bang mean/std tap fit.

    Tra dict {mean, std, W, b}. Chi dung du lieu tap fit — khong ro ri.
    solver='adam' (giong v1/v2) hoac 'lbfgs' (cung nghiem toi uu cua
    bai toan loi, nhanh hon ~14 lan — dung cho manifest 2 nam).
    """
    mean = X.mean(axis=0)
    std = np.where(X.std(axis=0) == 0, 1.0, X.std(axis=0))
    if solver == "lbfgs":
        W, b = train_logreg_lbfgs((X - mean) / std, y, l2=l2)
    else:
        W, b = v2.train_logreg((X - mean) / std, y, lr=lr, epochs=epochs, l2=l2)
    return {"mean": mean, "std": std, "W": W, "b": b}


def predict_logits(model, X):
    Z = (X - model["mean"]) / model["std"]
    return Z @ model["W"].T + model["b"]


def predict_proba(model, X):
    return v2.softmax_logits(predict_logits(model, X))


# --------------------------------------------------------------------------
# OOF expanding-window theo thoi gian
# --------------------------------------------------------------------------
def oof_predictions(X, y, n_folds=OOF_FOLDS, epochs=EPOCHS, solver="adam"):
    """Du bao out-of-fold bang cua so mo rong theo thoi gian.

    Chia tap fit (da sap theo thoi gian) thanh n_folds doan lien tuc.
    Fold k (k>=1) duoc du bao boi mo hinh chi train tren cac fold < k.
    Fold 0 khong co OOF. Tra (oof_pos, oof_logits, oof_proba) voi oof_pos
    la vi tri (trong tap fit) cua cac mau co du bao OOF.
    """
    n = len(y)
    edges = np.linspace(0, n, n_folds + 1).astype(int)
    oof_pos, oof_logits = [], []
    for k in range(1, n_folds):
        tr = np.arange(0, edges[k])
        te = np.arange(edges[k], edges[k + 1])
        if len(te) == 0:
            continue
        model = fit_logreg_std(X[tr], y[tr], epochs=epochs, solver=solver)
        oof_pos.append(te)
        oof_logits.append(predict_logits(model, X[te]))
    if not oof_pos:
        raise ValueError("OOF rong — tap fit qua nho so voi n_folds")
    oof_pos = np.concatenate(oof_pos)
    oof_logits = np.vstack(oof_logits)
    return oof_pos, oof_logits, v2.softmax_logits(oof_logits)


# --------------------------------------------------------------------------
# Calibrator — tat ca fit TREN OOF, khong bao gio fit tren tap se do
# --------------------------------------------------------------------------
def _sigmoid(z):
    return 1.0 / (1.0 + np.exp(-np.clip(z, -30.0, 30.0)))


def _logit(p):
    p = np.clip(p, 1e-6, 1.0 - 1e-6)
    return np.log(p / (1.0 - p))


def fit_temperature(logits_oof, y_oof):
    """Mot nhiet do T>0 toi thieu NLL da lop tren OOF."""
    def nll(logT):
        T = math.exp(logT)
        p = v2.softmax_logits(logits_oof / T)
        return -float(np.log(np.clip(p[np.arange(len(y_oof)), y_oof], 1e-12, 1.0)).mean())
    res = minimize_scalar(nll, bounds=(-2.0, 2.0), method="bounded",
                          options={"xatol": 1e-4})
    T = float(math.exp(res.x))
    return {"method": "temperature", "T": T, "oof_nll": float(res.fun)}


def apply_temperature(cal, logits):
    return v2.softmax_logits(logits / cal["T"])


def fit_platt_max(proba_oof, y_oof):
    """Platt tren confidence tho: logistic(a*logit(max_p)+b) -> P(dung).

    Fit bang toi thieu log-loss tren nhan nhi phan dung/sai cua OOF.
    """
    pmax = proba_oof.max(axis=1)
    pred = proba_oof.argmax(axis=1)
    correct = (pred == y_oof).astype(float)
    z = _logit(pmax)

    def loss(ab):
        a, b = ab
        p = _sigmoid(a * z + b)
        p = np.clip(p, 1e-9, 1.0 - 1e-9)
        return float(-(correct * np.log(p) + (1 - correct) * np.log(1 - p)).mean()
                     + 1e-4 * (a * a + b * b))
    res = minimize(loss, x0=np.array([1.0, 0.0]), method="L-BFGS-B")
    a, b = float(res.x[0]), float(res.x[1])
    return {"method": "platt", "a": a, "b": b, "oof_logloss": float(res.fun)}


def apply_platt_max(cal, proba):
    """Tra (proba_da_hieu_chuan_dang_giu_argmax, conf_da_hieu_chuan).

    Platt-max chi hieu chuan do tin cay cua lop argmax, khong doi
    argmax: giu nguyen thu tu lop, gan p_cal cho lop argmax va phan bo
    phan con lai theo ti le goc. Chi conf (max) moi dung cho nguong.
    """
    pmax = proba.max(axis=1)
    p_cal = _sigmoid(cal["a"] * _logit(pmax) + cal["b"])
    p_cal = np.clip(p_cal, 1e-4, 1.0 - 1e-4)
    out = proba.copy()
    am = proba.argmax(axis=1)
    rows = np.arange(len(proba))
    rest = 1.0 - p_cal
    old_rest = np.clip(1.0 - pmax, 1e-12, None)
    scale = rest / old_rest
    out *= scale[:, None]
    out[rows, am] = p_cal
    return out, p_cal


def fit_isotonic_pava(proba_oof, y_oof):
    """Isotonic regression (PAVA) tren (max_p, dung/sai) OOF.

    Sap theo max_p, gom cac khoi vi pham tinh don dieu (block mean
    giam) cho toi khi day khong giam. Tra cac block: (max_score_cua
    block, gia tri hieu chuan cua block).
    """
    pmax = proba_oof.max(axis=1)
    pred = proba_oof.argmax(axis=1)
    correct = (pred == y_oof).astype(float)
    order = np.argsort(pmax, kind="mergesort")
    s, c = pmax[order], correct[order]
    # PAVA: moi block = (tong, so luong, score_max).
    blocks = []  # [sum, count, max_score]
    for si, ci in zip(s, c):
        blocks.append([float(ci), 1, float(si)])
        while len(blocks) >= 2:
            m1 = blocks[-2][0] / blocks[-2][1]
            m2 = blocks[-1][0] / blocks[-1][1]
            if m1 <= m2 + 1e-12:
                break
            b2 = blocks.pop()
            b1 = blocks.pop()
            blocks.append([b1[0] + b2[0], b1[1] + b2[1], b2[2]])
    edges = np.array([b[2] for b in blocks])
    values = np.array([b[0] / b[1] for b in blocks])
    return {"method": "isotonic", "edges": edges, "values": values,
            "n_blocks": int(len(blocks))}


def apply_isotonic(cal, proba):
    pmax = proba.max(axis=1)
    idx = np.searchsorted(cal["edges"], pmax, side="left")
    idx = np.clip(idx, 0, len(cal["values"]) - 1)
    p_cal = np.clip(cal["values"][idx], 1e-4, 1.0 - 1e-4)
    out = proba.copy()
    am = proba.argmax(axis=1)
    rows = np.arange(len(proba))
    rest = 1.0 - p_cal
    old_rest = np.clip(1.0 - pmax, 1e-12, None)
    out *= (rest / old_rest)[:, None]
    out[rows, am] = p_cal
    return out, p_cal


CALIBRATORS = ("raw", "temperature", "platt", "isotonic")


def fit_calibrator(method, oof_logits, oof_proba, y_oof):
    if method == "raw":
        return {"method": "raw"}
    if method == "temperature":
        return fit_temperature(oof_logits, y_oof)
    if method == "platt":
        return fit_platt_max(oof_proba, y_oof)
    if method == "isotonic":
        return fit_isotonic_pava(oof_proba, y_oof)
    raise ValueError(f"calibrator khong biet: {method}")


def apply_calibrator(cal, logits, proba):
    """Tra (proba_da_hieu_chuan, conf_da_hieu_chuan = max proba)."""
    m = cal["method"]
    if m == "raw":
        return proba, proba.max(axis=1)
    if m == "temperature":
        p = apply_temperature(cal, logits)
        return p, p.max(axis=1)
    if m == "platt":
        return apply_platt_max(cal, proba)
    if m == "isotonic":
        return apply_isotonic(cal, proba)
    raise ValueError(m)


# --------------------------------------------------------------------------
# Metric
# --------------------------------------------------------------------------
def wilson_ci(k, n, z=Z95):
    """Khoang tin cay Wilson cho ti le k/n. Tra (lo, hi)."""
    if n == 0:
        return (None, None)
    p = k / n
    d = 1.0 + z * z / n
    c = p + z * z / (2 * n)
    m = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - m) / d, (c + m) / d)


def bootstrap_delta_ci(y_sub, pred_sub, majority_class, n_boot=2000, seed=SEED):
    """KTC 95% cho Delta = acc - ti le lop da so, dang GHEP CAP.

    d_i = 1[du doan dung] - 1[y_i = lop da so] ∈ {-1, 0, +1}; Delta =
    mean(d). KTC dung phuong sai ghep cap Var(d)/n (khoang t gan dung).
    Kiem chung bang bootstrap 2000 lan tren 1 tap val XAU H=5:
    analytic [-0,0241, -0,0048] vs bootstrap [-0,0245, -0,0046] — khop.
    Analytic la O(n), deterministic, dung cho 500+ o selective cua
    che do manifest (bootstrap se mat hang gio ma khong them thong tin).
    """
    n = len(y_sub)
    if n == 0:
        return (None, None)
    d = (y_sub == pred_sub).astype(float) - (y_sub == majority_class).astype(float)
    delta = float(d.mean())
    se = float(d.std(ddof=1) / np.sqrt(n)) if n > 1 else 0.0
    return (delta - Z95 * se, delta + Z95 * se)


def ece_and_reliability(proba, y_true, n_bins=10):
    """ECE (10 bin deu tren [0,1]) + bang reliability theo bin confidence.

    Dung/sai tinh theo argmax; confidence = max proba (da hieu chuan
    neu proba da qua calibrator).
    """
    conf = proba.max(axis=1)
    pred = proba.argmax(axis=1)
    correct = (pred == y_true)
    ece = 0.0
    bins = []
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    for i in range(n_bins):
        lo, hi = edges[i], edges[i + 1]
        m = (conf >= lo) & (conf < hi if i < n_bins - 1 else conf <= hi)
        n_b = int(m.sum())
        if n_b == 0:
            bins.append({"bin": f"{lo:.1f}-{hi:.1f}", "n": 0,
                         "mean_conf": None, "accuracy": None})
            continue
        mc = float(conf[m].mean())
        ac = float(correct[m].mean())
        ece += (n_b / len(y_true)) * abs(ac - mc)
        bins.append({"bin": f"{lo:.1f}-{hi:.1f}", "n": n_b,
                     "mean_conf": round(mc, 4), "accuracy": round(ac, 4)})
    return round(float(ece), 4), bins


def selective_eval(y_true, proba_cal, conf_cal, taus):
    """Danh gia chon loc tai moi tau: accuracy/coverage/n/baseline/Delta/KTC.

    Baseline = ti le lop da so TREN CUNG tap da du bao (khong phai
    baseline toan tap) — dung chuan so sanh cho du bao co chon loc.
    """
    pred = proba_cal.argmax(axis=1)
    rows = []
    for tau in (0.0,) + tuple(taus):
        m = conf_cal >= tau if tau > 0 else np.ones(len(y_true), dtype=bool)
        n_pred = int(m.sum())
        cov = float(m.mean())
        if n_pred == 0:
            rows.append({"tau": tau, "n_predicted": 0, "coverage": 0.0,
                         "accuracy": None, "baseline_same_subset": None,
                         "delta": None, "acc_wilson_95": [None, None],
                         "delta_ci95_bootstrap": [None, None],
                         "majority_class": None})
            continue
        y_s, p_s = y_true[m], pred[m]
        k = int((y_s == p_s).sum())
        acc = k / n_pred
        counts = np.bincount(y_s, minlength=3)
        maj = int(counts.argmax())
        base = float(counts[maj] / n_pred)
        lo, hi = wilson_ci(k, n_pred)
        dlo, dhi = bootstrap_delta_ci(y_s, p_s, maj)
        rows.append({"tau": tau, "n_predicted": n_pred,
                     "coverage": round(cov, 4),
                     "accuracy": round(acc, 4),
                     "baseline_same_subset": round(base, 4),
                     "majority_class": CLASSES[maj],
                     "delta": round(acc - base, 4),
                     "acc_wilson_95": [round(lo, 4), round(hi, 4)],
                     "delta_ci95_bootstrap": [round(dlo, 4), round(dhi, 4)]})
    return rows


def brier_max(proba, y_true):
    """Brier score cho P(argmax dung) — dung/sai theo argmax."""
    conf = proba.max(axis=1)
    correct = (proba.argmax(axis=1) == y_true).astype(float)
    return round(float(((conf - correct) ** 2).mean()), 4)


# --------------------------------------------------------------------------
# Du lieu
# --------------------------------------------------------------------------
def is_weekend_closed_symbol(symbol):
    return symbol.upper().startswith("XAU")


def load_xy(data_path, symbol, horizon, weekend_filter):
    candles = v2.load_candles(Path(data_path))
    n = len(candles)
    X, y, idx, _atr = v2.build_features_labels(candles, horizon, False, v2.WARMUP - 1)
    if weekend_filter:
        valid = v2.validity_mask(candles, idx, horizon, 54)
    else:
        valid = np.ones(len(idx), dtype=bool)
    return candles, X, y, idx, valid


def time_range(candles, idx_arr):
    if len(idx_arr) == 0:
        return "-"
    a = datetime.fromtimestamp(candles[int(idx_arr[0])]["ts"] / 1000, timezone.utc)
    b = datetime.fromtimestamp(candles[int(idx_arr[-1])]["ts"] / 1000, timezone.utc)
    return f"{a:%Y-%m-%d %H:%M} -> {b:%Y-%m-%d %H:%M} UTC"


# --------------------------------------------------------------------------
# Mot fold / mot cau hinh: explore (val) hoac final (held-out)
# --------------------------------------------------------------------------
def fit_base_and_oof(X, y, fit_idx, oof_folds=OOF_FOLDS, epochs=EPOCHS,
                     solver="adam"):
    """Fit base tren fit_idx + du bao OOF expanding-window tren fit_idx.

    Tinh MOT LAN roi dung chung cho moi calibrator (calibrator nao cung
    fit tren cung OOF) — tranh fit lai mo hinh goc 4 lan vo ich.
    Tra (model, oof_pos, oof_logits, oof_proba); oof_pos la vi tri
    TUYET DOI (trong X) cua cac mau co du bao OOF.
    """
    model = fit_logreg_std(X[fit_idx], y[fit_idx], epochs=epochs, solver=solver)
    rel_pos, oof_logits, oof_proba = oof_predictions(
        X[fit_idx], y[fit_idx], n_folds=oof_folds, epochs=epochs, solver=solver)
    return model, fit_idx[rel_pos], oof_logits, oof_proba


def evaluate_with_oof(X, y, model, oof_pos, oof_logits, oof_proba,
                      eval_idx, horizon, calibrator, taus, label=""):
    """Fit calibrator tren OOF (da co), do tren eval_idx. Khong dung
    eval_idx cho bat ky lua chon nao."""
    cal = fit_calibrator(calibrator, oof_logits, oof_proba, y[oof_pos])
    logits_ev = predict_logits(model, X[eval_idx])
    proba_ev = v2.softmax_logits(logits_ev)
    proba_cal, conf_cal = apply_calibrator(cal, logits_ev, proba_ev)
    ece_raw, rel_raw = ece_and_reliability(proba_ev, y[eval_idx])
    ece_cal, rel_cal = ece_and_reliability(proba_cal, y[eval_idx])
    sel = selective_eval(y[eval_idx], proba_cal, conf_cal, taus)
    sel_raw = selective_eval(y[eval_idx], proba_ev, proba_ev.max(axis=1), taus)
    return {
        "label": label, "horizon": horizon, "calibrator": calibrator,
        "n_oof": int(len(oof_pos)), "n_eval": int(len(eval_idx)),
        "calibrator_params": _jsonable(cal),
        "ece_raw": ece_raw, "ece_calibrated": ece_cal,
        "brier_raw": brier_max(proba_ev, y[eval_idx]),
        "brier_calibrated": brier_max(proba_cal, y[eval_idx]),
        "reliability_raw": rel_raw, "reliability_calibrated": rel_cal,
        "selective": sel, "selective_raw_reference": sel_raw,
    }


def run_split(X, y, idx, valid, fit_idx, eval_idx, horizon, calibrator,
              taus, oof_folds=OOF_FOLDS, epochs=EPOCHS, label="",
              solver="adam"):
    """Fit base tren fit_idx, calibrator tren OOF cua fit_idx, do tren eval_idx.

    Tra dict ket qua day du (selective, ECE truoc/sau, reliability).
    KHONG dung eval_idx cho bat ky lua chon nao trong ham nay.
    """
    model, oof_pos, oof_logits, oof_proba = fit_base_and_oof(
        X, y, fit_idx, oof_folds, epochs, solver)
    res = evaluate_with_oof(X, y, model, oof_pos, oof_logits, oof_proba,
                            eval_idx, horizon, calibrator, taus, label)
    res["n_fit"] = int(len(fit_idx))
    return res


def _jsonable(obj):
    if isinstance(obj, np.ndarray):
        return [round(float(v), 6) for v in obj]
    if isinstance(obj, dict):
        return {k: _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return round(float(obj), 6)
    return obj


def print_result(res, eval_name):
    print(f"[{res['label']}] {eval_name}: H={res['horizon']} cal={res['calibrator']} "
          f"n_fit={res['n_fit']} n_oof={res['n_oof']} n_eval={res['n_eval']}")
    print(f"  ECE raw={res['ece_raw']} -> calibrated={res['ece_calibrated']} | "
          f"Brier raw={res['brier_raw']} -> calibrated={res['brier_calibrated']}")
    print(f"  calibrator params: {res['calibrator_params']}")
    print("  selective (tau | n_pred | coverage | acc | baseline_cung_tap | delta | Wilson95 acc | CI95 delta):")
    for r in res["selective"]:
        print(f"    tau={r['tau']}: n={r['n_predicted']} cov={r['coverage']} "
              f"acc={r['accuracy']} base={r['baseline_same_subset']} "
              f"delta={r['delta']} wilson={r['acc_wilson_95']} "
              f"deltaCI={r['delta_ci95_bootstrap']}")
    print("  reliability SAU hieu chuan (bin conf: n, mean_conf, acc):")
    for b in res["reliability_calibrated"]:
        print(f"    {b['bin']}: n={b['n']} mean_conf={b['mean_conf']} acc={b['accuracy']}")
    print("  reliability TRUOC hieu chuan (bin conf: n, mean_conf, acc):")
    for b in res["reliability_raw"]:
        print(f"    {b['bin']}: n={b['n']} mean_conf={b['mean_conf']} acc={b['accuracy']}")


def pick_winner(explore_results):
    """Chon cau hinh tren VALIDATION (khong dung held-out).

    Quy tac: trong cac (H, calibrator, tau) co coverage >= 5% va
    n_predicted >= 100, chon Delta lon nhat; tie-break: accuracy cao
    nhat, roi tau thap nhat (coverage cao hon). Neu khong co cau hinh
    nao Delta > 0, chon cau hinh co Delta cao nhat de bao cao trung
    thuc (van la "khong dat").
    """
    best = None
    for res in explore_results:
        for r in res["selective"]:
            if r["tau"] == 0.0 or r["n_predicted"] is None:
                continue
            if r["coverage"] < 0.05 or r["n_predicted"] < 100:
                continue
            key = (r["delta"], r["accuracy"], -r["tau"])
            if best is None or key > best[0]:
                best = (key, res["horizon"], res["calibrator"], r["tau"], r)
    if best is None:
        # Khong cau hinh nao du dieu kien toi thieu — lay Delta cao nhat
        # trong so cac o co n>=100 de bao cao, ghi ro khong dat.
        for res in explore_results:
            for r in res["selective"]:
                if r["tau"] == 0.0 or r["accuracy"] is None or r["n_predicted"] < 100:
                    continue
                key = (r["delta"], r["accuracy"], -r["tau"])
                if best is None or key > best[0]:
                    best = (key, res["horizon"], res["calibrator"], r["tau"], r)
    if best is None:
        return None
    _, horizon, calibrator, tau, row = best
    return {"horizon": horizon, "calibrator": calibrator, "tau": tau,
            "val_row": row}


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------
def smoke_splits(idx, valid, horizon, n_candles):
    """Chia kieu v2 cho smoke-test: vung train 80% dau, held-out 20% cuoi;
    vung train chia 80/20 thanh train-sub / val (theo thu tu thoi gian)."""
    split_candle = int(0.80 * n_candles)
    train_region = valid & (idx + horizon < split_candle)
    heldout_mask = valid & (idx >= split_candle)
    tr_pos = np.where(train_region)[0]
    k = int(0.80 * len(tr_pos))
    sub_pos, val_pos = tr_pos[:k], tr_pos[k:]
    return sub_pos, val_pos, tr_pos, np.where(heldout_mask)[0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["explore", "final", "manifest",
                                        "manifest-gold", "manifest-gold-ext",
                                        "manifest-gold-full"],
                    default="explore")
    ap.add_argument("--data", default="fixtures/xauusd_m1_45d.csv")
    ap.add_argument("--symbol", default="XAUUSD")
    ap.add_argument("--horizons", default="5")
    ap.add_argument("--horizon", type=int, default=None)
    ap.add_argument("--calibrators", default="raw,temperature,platt,isotonic")
    ap.add_argument("--calibrator", default=None)
    ap.add_argument("--taus", default=",".join(str(t) for t in TAUS_DEFAULT))
    ap.add_argument("--oof-folds", type=int, default=OOF_FOLDS)
    ap.add_argument("--epochs", type=int, default=EPOCHS)
    ap.add_argument("--weekend-filter", dest="weekend_filter",
                    action="store_true", default=None)
    ap.add_argument("--no-weekend-filter", dest="weekend_filter",
                    action="store_false")
    ap.add_argument("--manifest", default="fixtures/ai2_manifest.json")
    ap.add_argument("--solver", choices=["adam", "lbfgs"], default="adam",
                    help="adam = giong v1/v2; lbfgs = cung nghiem bai toan "
                         "loi, nhanh hon ~14x (dung cho manifest 2 nam)")
    ap.add_argument("--phase", choices=["both", "explore", "final"],
                    default="both",
                    help="chi dung cho --mode manifest: chay rieng giai "
                         "doan explore hoac final (de resume sau khi bi "
                         "gian doan; final can --winner)")
    ap.add_argument("--winner", default=None,
                    help="cau hinh da chot dang 'H,calibrator,tau', "
                         "vd '60,temperature,0.5' (cho --phase final)")
    ap.add_argument("--symbols", default="BTCUSDT,ETHUSDT")
    ap.add_argument("--folds", default="all",
                    help="'all' hoac danh sach id fold, vd '0,5,10,15,21'")
    ap.add_argument("--out-json", default=None)
    args = ap.parse_args()

    taus = tuple(float(t) for t in args.taus.split(",") if t != "")
    horizons = [int(h) for h in args.horizons.split(",") if h != ""]
    if args.horizon is not None:
        horizons = [args.horizon]
    calibrators = [c.strip() for c in
                   (args.calibrator or args.calibrators).split(",") if c.strip()]
    for c in calibrators:
        assert c in CALIBRATORS, f"calibrator khong biet: {c}"

    all_results = []

    def flush_json():
        if args.out_json:
            out = Path(args.out_json)
            out.parent.mkdir(parents=True, exist_ok=True)
            with out.open("w") as f:
                json.dump({"mode": args.mode, "phase": args.phase,
                           "solver": args.solver, "seed": SEED,
                           "taus": list(taus), "results": all_results},
                          f, indent=2, ensure_ascii=False)

    if args.mode in ("manifest", "manifest-gold", "manifest-gold-ext",
                      "manifest-gold-full"):
        # --- Che do chinh thuc: manifest walk-forward cua Buoc A -------
        # BTC/ETH (ai2_common.get_folds): 22 fold rolling, cung luoi M1;
        # moi fold co train/val/heldout theo CHI SO NEN.
        # VANG (ai2_common.get_gold_folds, --mode manifest-gold): cung
        # giao thuc 22 fold nhung ranh gioi la TIMESTAMP (epoch ms) vi
        # file vang co lo hong; mask hop le = gold_validity_mask (lo
        # hong theo timestamp that + cua so dong cua Fri 22:00-Sun
        # 22:00 UTC); chia mau = gold_fold_sample_masks (theo timestamp).
        # X,y build MOT LAN moi (symbol, H) roi dung chung cho moi fold.
        # Giai doan 1 (explore): fit tren train, do tren val moi fold ->
        # chon cau hinh TOAN CUC tren validation. Giai doan 2 (final):
        # fit lai tren train+val, do held-out MOT LAN moi fold.
        is_gold = args.mode in ("manifest-gold", "manifest-gold-ext",
                                "manifest-gold-full")
        is_gold_ext = args.mode == "manifest-gold-ext"
        is_gold_full = args.mode == "manifest-gold-full"
        mpath = Path(args.manifest)
        if not mpath.exists():
            print(f"LOI: manifest chua co: {mpath}\n"
                  "  Buoc A chua giao fixtures/ai2_manifest.json. "
                  "Chay che do smoke (--mode explore/final) tren du lieu "
                  "hien co de kiem tra phuong phap, hoac doi manifest roi "
                  "chay lai che do nay. KHONG tu che so lieu cuoi.",
                  file=sys.stderr)
            return 2
        sys.path.insert(0, str(REPO / "scripts"))
        import ai2_common as C
        manifest = C.load_manifest(mpath)
        if is_gold_full:
            getter = getattr(C, "get_gold_folds_full", None)
            if getter is None or "gold_folds_full" not in manifest:
                print("LOI: bo fold vang day du (gold_folds_full) chua co.\n"
                      "  Can ai2_common.get_gold_folds_full() + khoa "
                      "manifest['gold_folds_full'] (agent fold dang xay, "
                      "neo 2020-04-06). KHONG chay final vang tren bo ext "
                      "56 fold hay bo 22 fold 2 nam thay the.",
                      file=sys.stderr)
                return 2
            folds_all = getter(manifest)
        elif is_gold_ext:
            folds_all = C.get_gold_folds_ext(manifest)
        elif is_gold:
            folds_all = C.get_gold_folds(manifest)
        else:
            folds_all = C.get_folds(manifest)
        if args.folds != "all":
            want = {int(x) for x in args.folds.split(",") if x != ""}
            folds_all = [f for f in folds_all if f["id"] in want]
        if is_gold:
            symbols = ["XAUUSD"]
            data_of = {"XAUUSD": C.GOLD_MULTIYEAR}
        else:
            symbols = [s.strip() for s in args.symbols.split(",") if s.strip()]
            data_of = {"BTCUSDT": C.BTC_2Y, "ETHUSDT": C.ETH_2Y}
        print(f"manifest{' vang day du' if is_gold_full else ' vang mo rong' if is_gold_ext else ' vang' if is_gold else ''}: {len(folds_all)} fold(s), "
              f"symbols={symbols}, horizons={horizons}, calibrators={calibrators}")

        def fold_masks(idx, ts_all, candles, fo, h):
            """Tra (tr, va, te) theo dung dinh nghia cua Buoc A:
            BTC/ETH theo chi so luoi; vang theo timestamp + mask lo hong."""
            if is_gold:
                valid = C.gold_validity_mask(candles, idx, h, 54)
                return C.gold_fold_sample_masks(idx, ts_all, fo, horizon=h,
                                                valid=valid), valid
            return C.fold_sample_masks(idx, fo, horizon=h), None

        explore_all = []
        if args.phase in ("both", "explore"):
            for h in horizons:
                for sym in symbols:
                    candles = C.load_candles(data_of[sym])
                    X, y, idx, _atr = C.build_features_labels(
                        candles, horizon=h, extended=False, first_idx=54)
                    ts_all = np.array([c["ts"] for c in candles], dtype=np.int64) \
                        if is_gold else None
                    print(f"du lieu: {len(candles)} nen M1 {sym} H={h} "
                          f"(mau {len(idx)}"
                          f"{'; vang: mask lo hong + cuoi tuan' if is_gold else '; BTC/ETH khong loc cuoi tuan'})")
                    for fo in folds_all:
                        (tr_m, va_m, te_m), _valid = fold_masks(
                            idx, ts_all, candles, fo, h)
                        fit_idx = np.where(tr_m)[0]
                        val_idx = np.where(va_m)[0]
                        model, oof_pos, oof_l, oof_p = fit_base_and_oof(
                            X, y, fit_idx, args.oof_folds, args.epochs,
                            solver=args.solver)
                        for cal in calibrators:
                            res = evaluate_with_oof(
                                X, y, model, oof_pos, oof_l, oof_p, val_idx,
                                h, cal, taus, label=f"{sym}/fold{fo['id']}/val")
                            res["fold"] = fo["id"]
                            res["symbol"] = sym
                            res["n_fit"] = int(len(fit_idx))
                            res["regime_heldout"] = fo["regime"][sym]
                            print_result(res, f"validation fold {fo['id']} {sym}")
                            explore_all.append(res)
                            all_results.append(res)
                        flush_json()
            winner = pick_winner(explore_all)
            print(f"CAU HINH CHOT TREN VALIDATION (toan cuc): {winner}")
        else:
            winner = None
        if args.phase in ("both", "final"):
            if args.phase == "final":
                if not args.winner:
                    print("LOI: --phase final can --winner 'H,calibrator,tau' "
                          "(lay tu dong CAU HINH CHOT cua lan explore).",
                          file=sys.stderr)
                    return 3
                hh, cc, tt = args.winner.split(",")
                winner = {"horizon": int(hh), "calibrator": cc,
                          "tau": float(tt)}
                print(f"CAU HINH CHOT (tu --winner): {winner}")
            if winner is None:
                print("Khong chon duoc cau hinh (thieu du lieu). Dung lai.",
                      file=sys.stderr)
                return 3
            h = winner["horizon"]
            for sym in symbols:
                candles = C.load_candles(data_of[sym])
                X, y, idx, _atr = C.build_features_labels(
                    candles, horizon=h, extended=False, first_idx=54)
                ts_all = np.array([c["ts"] for c in candles], dtype=np.int64) \
                    if is_gold else None
                for fo in folds_all:
                    (tr_m, va_m, te_m), _valid = fold_masks(
                        idx, ts_all, candles, fo, h)
                    fit_idx = np.where(tr_m | va_m)[0]  # train+val
                    ho_idx = np.where(te_m)[0]
                    model, oof_pos, oof_l, oof_p = fit_base_and_oof(
                        X, y, fit_idx, args.oof_folds, args.epochs,
                        solver=args.solver)
                    res = evaluate_with_oof(
                        X, y, model, oof_pos, oof_l, oof_p, ho_idx,
                        h, winner["calibrator"], taus,
                        label=f"{sym}/fold{fo['id']}/heldout")
                    res["fold"] = fo["id"]
                    res["symbol"] = sym
                    res["n_fit"] = int(len(fit_idx))
                    res["chosen_tau"] = winner["tau"]
                    res["regime_heldout"] = fo["regime"][sym]
                    print_result(res, f"held-out fold {fo['id']} {sym} (LAN DUY NHAT)")
                    all_results.append(res)
                    flush_json()
    else:
        weekend = args.weekend_filter
        if weekend is None:
            weekend = is_weekend_closed_symbol(args.symbol)
        for h in horizons:
            candles, X, y, idx, valid = load_xy(
                REPO / args.data, args.symbol, h, weekend)
            n_cand = len(candles)
            sub_pos, val_pos, tr_pos, ho_pos = smoke_splits(idx, valid, h, n_cand)
            print(f"du lieu: {n_cand} nen M1 {args.symbol} H={h} "
                  f"(weekend_filter={weekend}; mau hop le {int(valid.sum())}/{len(idx)})")
            print(f"  train-sub: {len(sub_pos)} mau {time_range(candles, idx[sub_pos])}")
            print(f"  val:       {len(val_pos)} mau {time_range(candles, idx[val_pos])}")
            print(f"  held-out:  {len(ho_pos)} mau {time_range(candles, idx[ho_pos])} "
                  "(chi dung o che do final)")
            if args.mode == "explore":
                # Base + OOF tinh MOT LAN moi H, dung chung cho moi calibrator.
                model, oof_pos, oof_l, oof_p = fit_base_and_oof(
                    X, y, sub_pos, args.oof_folds, args.epochs)
                for cal in calibrators:
                    res = evaluate_with_oof(
                        X, y, model, oof_pos, oof_l, oof_p, val_pos,
                        h, cal, taus, label=f"{args.symbol}/H{h}/val")
                    res["n_fit"] = int(len(sub_pos))
                    print_result(res, "validation")
                    all_results.append(res)
            else:  # final: cau hinh da chot tren val, fit lai tren toan vung train
                cal = calibrators[0]
                if len(calibrators) > 1:
                    print("CANH BAO final: chi lay calibrator dau tien "
                          f"({cal}); truyen --calibrator <ten> de chot 1 cau hinh.",
                          file=sys.stderr)
                res = run_split(X, y, idx, valid, tr_pos, ho_pos, h,
                                cal, taus, args.oof_folds, args.epochs,
                                label=f"{args.symbol}/H{h}/heldout")
                print_result(res, "held-out (LAN DUY NHAT cho cau hinh da chot)")
                all_results.append(res)

    if args.mode == "explore" and len(all_results) > 1:
        winner = pick_winner(all_results)
        print(f"CAU HINH CHOT TREN VALIDATION (de chay --mode final): {winner}")

    flush_json()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
