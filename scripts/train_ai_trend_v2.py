#!/usr/bin/env python3
"""Huan luyen / thu nghiem NGOAI TUYEN mo hinh AI du bao xu huong GoldPulse — v2.

Vong cai thien sau v1 (xem `docs/ai-improvement-experiments.md`).
Mo hinh goc: hoi quy logistic da lop (3 lop up/sideways/down), 10 dac
trung, H=5, nguong ±0.5 ATR — `scripts/train_ai_trend.py`.

KY LUAT CHON MO HINH (BAT BUOC, xem ADR-0008 + bao cao thi nghiem):
  - Du lieu chia theo thoi gian: 80% dau = vung train, 20% cuoi = held-out.
  - Vung train lai chia theo thoi gian 80/20 thanh train-sub / validation.
  - MOI lua chon (horizon, feature, nguong tin cay, sieu tham so, loai
    model) chi duoc quyet tren VALIDATION. Che do `explore` KHONG bao gio
    cham toi held-out (khong tinh metric, khong in so lieu held-out).
  - Chi sau khi chot cau hinh cuoi moi chay che do `final` MOT LAN:
    fit lai tren TOAN BO vung train (train-sub + val) roi danh gia mot
    lan duy nhat tren held-out, ghi `weights-v2.json` UNG VIEN.
  - Che do `transfer`: do mo hinh v1 (da co, train tren BTC) tren
    held-out vang — chi la phep do chuyen doi, khong dung de chon mo hinh.

DU LIEU VANG — LOAI NEN DONG CUA (xem bao cao thi nghiem, muc 2):
  Thi truong vang dong cua Fri 22:00 -> Sun 22:00 UTC (dac ta GD1 §6),
  nhung file Twelve Data van co nen M1 lien tuc 24/7. Nen trong cua so
  dong cua la "filler" tong hop: open gan nhu dong bang nhieu gio lien
  (chu nhat 29/11: dung 1 gia tri open cho ca 823 nen), bien do trung
  binh ~15 lan nho hon gio mo cua, nhan H=60 co toi 88,6% sideways.
  Vi vay mot mau tai chi so t chi hop le khi KHONG co nen nao trong
  [t-lookback, t+H] roi vao cua so dong cua (lookback = 54 cho bo 10
  dac trung goc — EMA55; 224 cho bo mo rong — RSI M15). Dieu nay loai
  ca mau co cua so nhan cat qua bien dong/mo cua va mau ngay sau mo
  cua ma cua so dac trung van chua thoat khoi nen dong cua.

DAC TRUNG MO RONG (chi tinh duoc trong app tu nen M1 + chi bao chuan):
  gop nen M1 thanh nen M5 / M15 (chi dung nen da DONG — thanh M5/M15
  cuoi cung duoc tinh tai t la thanh da dong truoc t), roi:
    11. ema21_slope_m5_atr = (EMA21_M5[k] - EMA21_M5[k-1]) / ATR[t]
    12. ret15_atr           = (c[t] - c[t-15]) / ATR[t]
    13. ret60_atr           = (c[t] - c[t-60]) / ATR[t]
    14. rsi_m15_centered    = (RSI14 tren nen M15[k] - 50) / 50
  voi k = chi so thanh da dong cuoi cung tai thoi diem t.

MO HINH THU (tat ca deu dich duoc sang TypeScript suy luan dong bo):
  - logreg      : nhu v1 (Adam full-batch, numpy tu viet, seed 42).
  - logreg-poly2: logreg tren mo rong bac 2 (x, x^2, x_i*x_j) — van la
    tich vo huong + softmax, trong so luu het trong JSON.
  - tree        : cay quyet dinh CART nho (Gini, max_depth, min_leaf),
    xuat dang if/else long nhau trong JSON.
  - samme       : boosting SAMME da lop (M cay sau 2) — tong co trong
    so theo lop + argmax; xac suat = softmax tren tong vote (ghi ro
    la xap xi, khong hieu chuan).

QUY TAC QUYET DINH (tuy chon, chon tren val): argmax_k p_k * m_k voi
m = [1, m_sideways, 1] — khac phuc suy bien lop sideways cua v1 neu
val chung minh co ich. Luu `class_multiplier` vao JSON neu dung.

Cach chay (tu repo root):
    # Kham pha tren validation — KHONG cham held-out:
    python3 scripts/train_ai_trend_v2.py --mode explore --horizon 5
    python3 scripts/train_ai_trend_v2.py --mode explore --horizon 15
    python3 scripts/train_ai_trend_v2.py --mode explore --horizon 60
    python3 scripts/train_ai_trend_v2.py --mode explore --features extended
    python3 scripts/train_ai_trend_v2.py --mode explore --model logreg-poly2
    python3 scripts/train_ai_trend_v2.py --mode explore --model tree --max-depth 4
    python3 scripts/train_ai_trend_v2.py --mode explore --model samme --rounds 30
    # Do chuyen doi v1 (BTC) -> vang (1 lan, khong dung de chon):
    python3 scripts/train_ai_trend_v2.py --mode transfer
    # CHOT: fit lai tren toan bo vung train + danh gia held-out MOT LAN:
    python3 scripts/train_ai_trend_v2.py --mode final --horizon ... --features ... --model ...

Dau ra: stdout (so lieu) + che do final ghi
`packages/indicators/src/ai/weights-v2.json` (ung vien; agent tich hop
TS se chot sau khi doi chieu TS–Python).

Yeu cau: numpy (1.26.4). Khong can sklearn.
"""

import argparse
import csv
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "fixtures" / "reference"))
import reference as ref  # noqa: E402  (tham chieu doc lap GD2)

SEED = 42
SIDEWAYS_ATR = 0.5
WARMUP = 55
TRAIN_FRACTION = 0.80
VAL_FRACTION_OF_TRAIN = 0.80
LEARNING_RATE = 0.05
EPOCHS = 1500
L2_LAMBDA = 1e-3
CLASSES = ["up", "sideways", "down"]

BASE_FEATURES = [
    "ema21_slope_atr",
    "price_ema55_atr",
    "ema_cloud_spread_atr",
    "rsi_centered",
    "adx_norm",
    "macd_hist_atr",
    "ret5_atr",
    "bb_pos_centered",
    "stoch_k_centered",
    "supertrend_dir",
]
EXTRA_FEATURES = [
    "ema21_slope_m5_atr",
    "ret15_atr",
    "ret60_atr",
    "rsi_m15_centered",
]

DATA_CSV = REPO / "fixtures" / "xauusd_m1_45d.csv"
WEIGHTS_V1 = REPO / "packages" / "indicators" / "src" / "ai" / "weights-v1.json"
WEIGHTS_OUT = REPO / "packages" / "indicators" / "src" / "ai" / "weights-v2.json"

# --- Cua so dong cua vang: Fri 22:00 -> Sun 22:00 UTC ----------------------
def is_closed(dt: datetime) -> bool:
    wd, h = dt.weekday(), dt.hour
    return (wd == 4 and h >= 22) or wd == 5 or (wd == 6 and h < 22)


def load_candles(path: Path):
    with path.open(newline="") as f:
        return [
            {"ts": int(r["ts"]), "o": float(r["open"]), "h": float(r["high"]),
             "l": float(r["low"]), "c": float(r["close"]), "v": float(r["volume"])}
            for r in csv.DictReader(f)
        ]


def _arr(d):
    return np.array([v if v is not None else np.nan for v in d], dtype=float)


def aggregate(candles, minutes: int):
    """Gop nen M1 thanh nen `minutes` phut, can theo gio UTC.

    Chi dung ts (epoch ms): bucket = ts // (minutes*60000). Nen gop lay
    open cua nen M1 dau, high/low cuc tri, close cua nen M1 cuoi.
    """
    step = minutes * 60_000
    buckets = {}
    for c in candles:
        b = c["ts"] // step
        if b not in buckets:
            buckets[b] = {"ts": b * step, "o": c["o"], "h": c["h"],
                          "l": c["l"], "c": c["c"], "v": c["v"]}
        else:
            g = buckets[b]
            g["h"] = max(g["h"], c["h"])
            g["l"] = min(g["l"], c["l"])
            g["c"] = c["c"]
            g["v"] += c["v"]
    keys = sorted(buckets)
    return [buckets[k] for k in keys], keys


def build_features_labels(candles, horizon, extended, first_idx):
    """Tra (X, y, idx, atr): giong v1 nhung tham so hoa H + bo mo rong.

    Mau tai chi so t can: EMA55 (chi so 54), EMA21[t-5], close[t-5],
    ATR14[t] va nhan close[t+H]. Bo mo rong can them: RSI M15 (chi so
    M1 dau tien 224), ret60, EMA21 tren M5.
    """
    n = len(candles)
    close = np.array([c["c"] for c in candles], dtype=float)
    ema21 = _arr(ref.calc_ema(candles)["value"])
    ema55 = _arr(ref.calc_ema_cloud(candles)["slow"])
    atr = _arr(ref.calc_atr(candles)["value"])
    rsi = _arr(ref.calc_rsi(candles)["value"])
    stoch_k = _arr(ref.calc_stochastic(candles)["k"])
    macd_hist = _arr(ref.calc_macd(candles)["histogram"])
    adx = _arr(ref.calc_adx(candles)["adx"])
    st_dir = _arr(ref.calc_supertrend(candles)["dir"])
    bb = ref.calc_bollinger(candles)
    bb_u, bb_l = _arr(bb["upper"]), _arr(bb["lower"])

    idx = np.arange(first_idx, n - horizon)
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
    if extended:
        m5, m5_keys = aggregate(candles, 5)
        m15, _ = aggregate(candles, 15)
        m5_close = [g["c"] for g in m5]
        ema21_m5 = _arr(ref.ema_series(m5_close, 21))
        rsi_m15 = _arr(ref.calc_rsi(m15)["value"])
        # Thanh da DONG cuoi cung tai nen M1 t: M5 bar chua t chi dong khi
        # (t+1) % 5 == 0 -> k5 = (t+1)//5 - 1; tuong tu M15.
        k5 = (idx + 1) // 5 - 1
        k15 = (idx + 1) // 15 - 1
        cols += [
            (ema21_m5[k5] - ema21_m5[k5 - 1]) / atr[idx],
            (close[idx] - close[idx - 15]) / atr[idx],
            (close[idx] - close[idx - 60]) / atr[idx],
            (rsi_m15[k15] - 50.0) / 50.0,
        ]
    X = np.column_stack(cols)
    ret = (close[idx + horizon] - close[idx]) / atr[idx]
    y = np.where(ret > SIDEWAYS_ATR, 0,
                 np.where(ret < -SIDEWAYS_ATR, 2, 1)).astype(int)
    assert np.isfinite(X).all(), "dac trung co NaN — kiem tra warmup"
    return X, y, idx, atr


def validity_mask(candles, idx, horizon, lookback):
    """True neu khong co nen dong cua nao trong [t-lookback, t+H]."""
    closed = np.array([
        is_closed(datetime.fromtimestamp(c["ts"] / 1000, timezone.utc))
        for c in candles], dtype=np.int64)
    cs = np.concatenate([[0], np.cumsum(closed)])  # cs[i] = sum closed[:i]
    lo = idx - lookback
    hi = idx + horizon + 1  # slice [lo, hi) = [t-lookback, t+H]
    return (cs[hi] - cs[lo]) == 0


def train_logreg(X, y, seed=SEED, lr=LEARNING_RATE, epochs=EPOCHS, l2=L2_LAMBDA):
    """Hoi quy logistic da lop bang numpy: Adam, full-batch (giong v1)."""
    rng = np.random.default_rng(seed)
    n, d = X.shape
    k = len(CLASSES)
    W = rng.normal(0.0, 0.01, size=(k, d))
    b = np.zeros(k)
    Y = np.eye(k)[y]
    mW, vW, mb, vb = np.zeros_like(W), np.zeros_like(W), np.zeros_like(b), np.zeros_like(b)
    b1, b2, eps = 0.9, 0.999, 1e-8
    for t in range(1, epochs + 1):
        z = X @ W.T + b
        z -= z.max(axis=1, keepdims=True)
        p = np.exp(z)
        p /= p.sum(axis=1, keepdims=True)
        g = (p - Y) / n
        gW = g.T @ X + l2 * W
        gb = g.sum(axis=0)
        mW = b1 * mW + (1 - b1) * gW
        vW = b2 * vW + (1 - b2) * gW * gW
        mb = b1 * mb + (1 - b1) * gb
        vb = b2 * vb + (1 - b2) * gb * gb
        mWc = mW / (1 - b1 ** t)
        vWc = vW / (1 - b2 ** t)
        mbc = mb / (1 - b1 ** t)
        vbc = vb / (1 - b2 ** t)
        W -= lr * mWc / (np.sqrt(vWc) + eps)
        b -= lr * mbc / (np.sqrt(vbc) + eps)
    return W, b


def softmax_logits(Z):
    Z = Z - Z.max(axis=1, keepdims=True)
    p = np.exp(Z)
    return p / p.sum(axis=1, keepdims=True)


def poly2_expand(X):
    """[x, x^2, x_i*x_j (i<j)] — thu tu co dinh, ghi vao JSON."""
    n, d = X.shape
    parts = [X, X * X]
    for i in range(d):
        for j in range(i + 1, d):
            parts.append((X[:, i] * X[:, j])[:, None])
    return np.hstack(parts)


# --- Cay quyet dinh CART nho (numpy) ---------------------------------------
def _best_split(X, y, w, min_leaf):
    n, d = X.shape
    Y1 = np.zeros((n, 3))
    Y1[np.arange(n), y] = w
    total = Y1.sum(axis=0)
    W = float(w.sum())
    best = None
    for j in range(d):
        order = np.argsort(X[:, j], kind="mergesort")
        xs = X[order, j]
        cum = np.cumsum(Y1[order], axis=0)[:-1]  # (n-1, 3)
        left_n = np.arange(1, n)
        valid = (left_n >= min_leaf) & ((n - left_n) >= min_leaf) \
            & (xs[:-1] != xs[1:])
        if not valid.any():
            continue
        Wl = cum.sum(axis=1)
        with np.errstate(invalid="ignore", divide="ignore"):
            pl = cum / np.maximum(Wl[:, None], 1e-12)
            gl = 1.0 - (pl ** 2).sum(axis=1)
            Wr = W - Wl
            pr = (total - cum) / np.maximum(Wr[:, None], 1e-12)
            gr = 1.0 - (pr ** 2).sum(axis=1)
        score = (Wl * gl + Wr * gr) / W
        score = np.where(valid, score, np.inf)
        i = int(np.argmin(score))
        if best is None or score[i] < best[0]:
            best = (float(score[i]), j, float((xs[i] + xs[i + 1]) / 2.0))
    return best


def fit_tree(X, y, w, max_depth, min_leaf, depth=0):
    counts = np.array([w[y == k].sum() for k in range(3)])
    node = {"n": int(len(y)),
            "probs": [float(v) for v in (counts / max(counts.sum(), 1e-12))]}
    if depth >= max_depth or len(y) < 2 * min_leaf or (counts > 0).sum() <= 1:
        return node
    split = _best_split(X, y, w, min_leaf)
    if split is None:
        return node
    _, j, thr = split
    left = X[:, j] <= thr
    if left.sum() < min_leaf or (~left).sum() < min_leaf:
        return node
    node.update({"feature": int(j), "threshold": thr,
                 "left": fit_tree(X[left], y[left], w[left], max_depth, min_leaf, depth + 1),
                 "right": fit_tree(X[~left], y[~left], w[~left], max_depth, min_leaf, depth + 1)})
    return node


def tree_predict_proba(tree, X):
    n = len(X)
    proba = np.zeros((n, 3))
    idx = np.arange(n)

    def walk(node, sel):
        if "feature" not in node:
            proba[sel] = node["probs"]
            return
        left = sel[X[sel, node["feature"]] <= node["threshold"]]
        right = sel[X[sel, node["feature"]] > node["threshold"]]
        if len(left):
            walk(node["left"], left)
        if len(right):
            walk(node["right"], right)

    walk(tree, idx)
    return proba


def tree_predict_class(tree, X):
    return tree_predict_proba(tree, X).argmax(axis=1)


def fit_samme(X, y, rounds, max_depth=2, min_leaf=200, seed=SEED):
    """SAMME boosting da lop (Zhu et al.): M cay sau 2, vote co trong so."""
    n = len(y)
    w = np.full(n, 1.0 / n)
    trees, alphas = [], []
    for _ in range(rounds):
        tree = fit_tree(X, y, w, max_depth, min_leaf)
        pred = tree_predict_class(tree, X)
        err = float((w[pred != y]).sum() / w.sum())
        if err <= 0.0:
            err = 1e-10
        if err >= 1.0 - 1.0 / 3.0:
            break
        alpha = float(np.log((1.0 - err) / err) + np.log(3 - 1))
        trees.append(tree)
        alphas.append(alpha)
        w = w * np.exp(alpha * (pred != y))
        w /= w.sum()
    return trees, alphas


def samme_predict_scores(trees, alphas, X):
    scores = np.zeros((len(X), 3))
    for tree, a in zip(trees, alphas):
        pred = tree_predict_class(tree, X)
        scores[np.arange(len(X)), pred] += a
    return scores


# --- Metric -----------------------------------------------------------------
def metrics(y_true, y_pred):
    acc = float((y_true == y_pred).mean())
    cm = [[int(((y_true == i) & (y_pred == j)).sum())
           for j in range(3)] for i in range(3)]
    per_class = []
    for i in range(3):
        tp = cm[i][i]
        prec = tp / max(1, sum(cm[r][i] for r in range(3)))
        rec = tp / max(1, sum(cm[i]))
        f1 = 2 * prec * rec / (prec + rec) if (prec + rec) > 0 else 0.0
        per_class.append({"class": CLASSES[i], "precision": round(prec, 4),
                          "recall": round(rec, 4), "f1": round(f1, 4),
                          "support": int(sum(cm[i]))})
    return acc, cm, per_class


def calibration(proba, y_true, y_pred):
    bins = [(0.3, 0.4), (0.4, 0.5), (0.5, 0.6), (0.6, 0.7),
            (0.7, 0.8), (0.8, 0.9), (0.9, 1.01)]
    conf = proba.max(axis=1)
    out = []
    for lo, hi in bins:
        m = (conf >= lo) & (conf < hi)
        if m.sum() == 0:
            out.append({"bin": f"{lo:.1f}-{hi:.1f}" if hi < 1.0 else "0.9-1.0",
                        "n": 0, "mean_conf": None, "accuracy": None})
        else:
            out.append({"bin": f"{lo:.1f}-{hi:.1f}" if hi < 1.0 else "0.9-1.0",
                        "n": int(m.sum()),
                        "mean_conf": round(float(conf[m].mean()), 4),
                        "accuracy": round(float((y_true[m] == y_pred[m]).mean()), 4)})
    return out


def gating_table(proba, y_true, y_pred):
    conf = proba.max(axis=1)
    out = []
    for tau in (0.4, 0.5, 0.6, 0.7):
        m = conf >= tau
        out.append({"threshold": tau, "coverage": round(float(m.mean()), 4),
                    "n_covered": int(m.sum()),
                    "accuracy_covered": (round(float((y_true[m] == y_pred[m]).mean()), 4)
                                         if m.sum() else None)})
    return out


def print_eval(name, y_true, proba, class_mult=None):
    p = proba if class_mult is None else proba * np.array(class_mult)
    y_pred = p.argmax(axis=1)
    acc, cm, per = metrics(y_true, y_pred)
    maj = int(np.bincount(y_true).argmax())
    base = float((y_true == maj).mean())
    print(f"[{name}] n={len(y_true)} accuracy={acc:.4f} "
          f"(baseline da so '{CLASSES[maj]}': {base:.4f}, delta={acc - base:+.4f})")
    print("  confusion (hang=true, cot=pred; up/sideways/down):")
    for row in cm:
        print("   ", row)
    for pc in per:
        print(f"  {pc['class']}: precision={pc['precision']} recall={pc['recall']} "
              f"f1={pc['f1']} support={pc['support']}")
    print("  calibration (bin conf: n, mean_conf, acc):")
    for b in calibration(proba, y_true, y_pred):
        print(f"    {b['bin']}: n={b['n']} mean_conf={b['mean_conf']} acc={b['accuracy']}")
    print("  gating (nguong: coverage, acc tren mau duoc du bao):")
    for g in gating_table(proba, y_true, y_pred):
        print(f"    conf>={g['threshold']}: coverage={g['coverage']} "
              f"n={g['n_covered']} acc={g['accuracy_covered']}")
    return {"accuracy": round(acc, 4), "baseline_majority": round(base, 4),
            "confusion_matrix": cm, "per_class": per,
            "calibration": calibration(proba, y_true, y_pred),
            "gating": gating_table(proba, y_true, y_pred),
            "n": int(len(y_true))}


class Model:
    """Bao goi mo hinh: chuan hoa + fit + predict_proba + xuat JSON."""

    def __init__(self, kind, l2=L2_LAMBDA, max_depth=4, min_leaf=200,
                 rounds=30, class_mult=None):
        self.kind = kind
        self.l2 = l2
        self.max_depth = max_depth
        self.min_leaf = min_leaf
        self.rounds = rounds
        self.class_mult = class_mult

    def fit(self, X, y):
        if self.kind in ("logreg", "logreg-poly2"):
            Xe = poly2_expand(X) if self.kind == "logreg-poly2" else X
            self.mean_ = Xe.mean(axis=0)
            self.std_ = np.where(Xe.std(axis=0) == 0, 1.0, Xe.std(axis=0))
            self.W_, self.b_ = train_logreg((Xe - self.mean_) / self.std_, y, l2=self.l2)
        elif self.kind == "tree":
            self.mean_ = X.mean(axis=0)
            self.std_ = np.where(X.std(axis=0) == 0, 1.0, X.std(axis=0))
            self.tree_ = fit_tree((X - self.mean_) / self.std_, y,
                                  np.ones(len(y)), self.max_depth, self.min_leaf)
        elif self.kind == "samme":
            self.mean_ = X.mean(axis=0)
            self.std_ = np.where(X.std(axis=0) == 0, 1.0, X.std(axis=0))
            self.trees_, self.alphas_ = fit_samme(
                (X - self.mean_) / self.std_, y, self.rounds, 2, self.min_leaf)
        else:
            raise ValueError(f"model khong biet: {self.kind}")
        return self

    def predict_proba(self, X):
        if self.kind in ("logreg", "logreg-poly2"):
            Xe = poly2_expand(X) if self.kind == "logreg-poly2" else X
            return softmax_logits(((Xe - self.mean_) / self.std_) @ self.W_.T + self.b_)
        if self.kind == "tree":
            return tree_predict_proba(self.tree_, (X - self.mean_) / self.std_)
        if self.kind == "samme":
            scores = samme_predict_scores(self.trees_, self.alphas_,
                                          (X - self.mean_) / self.std_)
            return softmax_logits(scores)
        raise ValueError(self.kind)

    def to_weights_dict(self, meta):
        d = {"version": "v2-candidate", "model": self.kind,
             "classes": CLASSES, "features": meta["features"],
             "horizon_h": meta["horizon"], "sideways_threshold_atr": SIDEWAYS_ATR,
             "warmup_candles": meta["first_idx"] + 1,
             "feature_mean": [round(float(v), 6) for v in self.mean_],
             "feature_std": [round(float(v), 6) for v in self.std_],
             "training": meta["training"], "hyperparameters": meta["hyperparameters"],
             "note": ("Mo hinh UNG VIEN vong cai thien ai-trend (XAUUSD M1) — "
                      "chua chot tich hop TS. Moi dau ra gan nhan "
                      "'Khong phai khuyen nghi dau tu'.")}
        if self.class_mult is not None:
            d["class_multiplier"] = [float(v) for v in self.class_mult]
            d["decision_rule"] = ("argmax_k p_k * class_multiplier[k]; "
                                  "mac dinh [1,1,1] = argmax thong thuong")
        if self.kind in ("logreg", "logreg-poly2"):
            if self.kind == "logreg-poly2":
                d["expansion"] = {
                    "kind": "poly2",
                    "order": "[x_0..x_{d-1}, x_0^2..x_{d-1}^2, "
                             "x_i*x_j voi i<j theo thu tu tu dien]",
                    "expanded_feature_count": int(self.W_.shape[1])}
            d["weights"] = [[round(float(v), 6) for v in row] for row in self.W_]
            d["bias"] = [round(float(v), 6) for v in self.b_]
        elif self.kind == "tree":
            d["tree"] = self.tree_
        elif self.kind == "samme":
            d["samme"] = {"rounds": len(self.trees_),
                          "alphas": [round(float(a), 6) for a in self.alphas_],
                          "trees": self.trees_}
            d["note"] += (" Xac suat = softmax tren tong vote co trong so "
                          "(xap xi, khong hieu chuan).")
        return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["explore", "final", "transfer"],
                    default="explore")
    ap.add_argument("--data", default=str(DATA_CSV))
    ap.add_argument("--symbol", default="XAUUSD")
    ap.add_argument("--horizon", type=int, default=5)
    ap.add_argument("--features", choices=["base", "extended"], default="base")
    ap.add_argument("--model", choices=["logreg", "logreg-poly2", "tree", "samme"],
                    default="logreg")
    ap.add_argument("--l2", type=float, default=L2_LAMBDA)
    ap.add_argument("--epochs", type=int, default=EPOCHS)
    ap.add_argument("--max-depth", type=int, default=4)
    ap.add_argument("--min-leaf", type=int, default=200)
    ap.add_argument("--rounds", type=int, default=30)
    ap.add_argument("--class-mult-sideways", type=float, default=None,
                    help="m_sideways cho quy tac argmax p*m (mac dinh: khong dung)")
    ap.add_argument("--first-idx", type=int, default=None)
    ap.add_argument("--out", default=str(WEIGHTS_OUT))
    args = ap.parse_args()

    extended = args.features == "extended"
    lookback = 224 if extended else 54
    first_idx = args.first_idx if args.first_idx is not None \
        else (224 if extended else WARMUP - 1)
    assert first_idx >= lookback, "first_idx phai >= lookback (cua so dac trung)"
    features = BASE_FEATURES + (EXTRA_FEATURES if extended else [])
    class_mult = None if args.class_mult_sideways is None \
        else [1.0, args.class_mult_sideways, 1.0]

    candles = load_candles(Path(args.data))
    n = len(candles)
    t0 = datetime.fromtimestamp(candles[0]["ts"] / 1000, timezone.utc)
    t1 = datetime.fromtimestamp(candles[-1]["ts"] / 1000, timezone.utc)
    split_candle = int(TRAIN_FRACTION * n)
    print(f"du lieu: {n} nen M1 {args.symbol}, {t0} -> {t1} UTC "
          f"(ranh gioi held-out: nen {split_candle})")

    X, y, idx, _atr = build_features_labels(candles, args.horizon, extended, first_idx)
    valid = validity_mask(candles, idx, args.horizon, lookback)
    print(f"mau hop le (khong cham cua so dong cua): {int(valid.sum())}/{len(idx)} "
          f"(loai {int((~valid).sum())} mau cham Fri 22:00-Sun 22:00 UTC)")

    # Vung train: mau co nhan hoan toan truoc ranh gioi (nhu v1).
    train_region = valid & (idx + args.horizon < split_candle)
    heldout_mask = valid & (idx >= split_candle)
    tr_idx = np.where(train_region)[0]
    k = int(VAL_FRACTION_OF_TRAIN * len(tr_idx))
    sub_idx, val_idx = tr_idx[:k], tr_idx[k:]
    print(f"train-sub: {len(sub_idx)} mau | val: {len(val_idx)} mau | "
          f"(held-out: {int(heldout_mask.sum())} mau — chi dung o che do final/transfer)")

    def ranges(idxs):
        if len(idxs) == 0:
            return "-"
        a = datetime.fromtimestamp(candles[idx[idxs[0]]]["ts"] / 1000, timezone.utc)
        b = datetime.fromtimestamp(candles[idx[idxs[-1]]]["ts"] / 1000, timezone.utc)
        return f"{a} -> {b} UTC"

    print(f"  train-sub: {ranges(sub_idx)}")
    print(f"  val:       {ranges(val_idx)}")
    for nm, ii in (("train-sub", sub_idx), ("val", val_idx)):
        cc = [int((y[ii] == c).sum()) for c in range(3)]
        print(f"  phan bo lop {nm}: up={cc[0]} sideways={cc[1]} down={cc[2]}")

    if args.mode == "transfer":
        with Path(WEIGHTS_V1).open() as f:
            w1 = json.load(f)
        assert w1["features"] == BASE_FEATURES and w1["horizon_h"] == 5, \
            "transfer chi ap dung cho v1 (base, H=5)"
        mean = np.array(w1["feature_mean"])
        std = np.array(w1["feature_std"])
        W = np.array(w1["weights"])
        b = np.array(w1["bias"])
        Xte, yte = X[heldout_mask], y[heldout_mask]
        proba = softmax_logits(((Xte - mean) / std) @ W.T + b)
        print("TRANSFER v1 (train BTC) -> vang held-out (khong dung de chon mo hinh):")
        print_eval("transfer-v1-tren-vang-heldout", yte, proba)
        print(f"  held-out vang: {ranges(np.where(heldout_mask)[0])}")
        return

    model = Model(args.model, l2=args.l2, max_depth=args.max_depth,
                  min_leaf=args.min_leaf, rounds=args.rounds,
                  class_mult=class_mult)

    if args.mode == "explore":
        # CHI train-sub -> val. Khong cham held-out.
        model.fit(X[sub_idx], y[sub_idx])
        proba_val = model.predict_proba(X[val_idx])
        print(f"explore: model={args.model} horizon={args.horizon} "
              f"features={args.features} l2={args.l2} "
              f"class_mult={class_mult}")
        print_eval("validation", y[val_idx], proba_val, class_mult)
        # Thu nhanh cac he so nhan lop sideways tren val (chi do, khong fit lai).
        for m in (1.5, 2.0, 3.0, 5.0):
            p = proba_val * np.array([1.0, m, 1.0])
            acc = float((y[val_idx] == p.argmax(axis=1)).mean())
            n_side_pred = int((p.argmax(axis=1) == 1).sum())
            print(f"  class_mult sideways={m}: val accuracy={acc:.4f} "
                  f"(so mau doan sideways: {n_side_pred}/{len(y[val_idx])})")
        return

    # --- final: fit lai tren TOAN BO vung train, danh gia held-out MOT LAN.
    model.fit(X[tr_idx], y[tr_idx])
    proba_te = model.predict_proba(X[heldout_mask])
    yte = y[heldout_mask]
    print(f"FINAL (danh gia held-out LAN DUY NHAT): model={args.model} "
          f"horizon={args.horizon} features={args.features} l2={args.l2} "
          f"class_mult={class_mult}")
    res = print_eval("held-out", yte, proba_te, class_mult)
    print(f"  held-out: {ranges(np.where(heldout_mask)[0])}")

    meta = {
        "features": features,
        "horizon": args.horizon,
        "first_idx": first_idx,
        "training": {
            "symbol": args.symbol,
            "timeframe": "M1",
            "source": "Twelve Data (file CSV local, khong goi API)",
            "data_file": Path(args.data).name,
            "candles_total": n,
            "data_start_utc": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "data_end_utc": t1.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "split_candle_80pct": split_candle,
            "train_region_samples": int(len(tr_idx)),
            "val_samples_within_train_region": int(len(val_idx)),
            "heldout_samples": int(heldout_mask.sum()),
            "heldout_accuracy": res["accuracy"],
            "heldout_baseline_majority_accuracy": res["baseline_majority"],
            "heldout_confusion_matrix": res["confusion_matrix"],
            "heldout_per_class": res["per_class"],
            "heldout_calibration": res["calibration"],
            "heldout_gating": res["gating"],
            "weekend_rule": ("loai mau co bat ky nen nao trong "
                             "[t-lookback, t+H] roi vao Fri 22:00-Sun 22:00 UTC; "
                             f"lookback={lookback}"),
            "heldout_evaluations": 1,
        },
        "hyperparameters": {
            "optimizer": "Adam (full-batch)" if args.model.startswith("logreg") else "CART/SAMME (Gini)",
            "learning_rate": LEARNING_RATE if args.model.startswith("logreg") else None,
            "epochs": args.epochs if args.model.startswith("logreg") else None,
            "l2_lambda": args.l2 if args.model.startswith("logreg") else None,
            "seed": SEED,
            "max_depth": args.max_depth if args.model in ("tree", "samme") else None,
            "min_leaf": args.min_leaf if args.model in ("tree", "samme") else None,
            "rounds": args.rounds if args.model == "samme" else None,
            "standardization": "z-score bang mean/std cua vung train",
            "model_selection": "chon tren validation (train-sub 80% / val 20% cua vung train); held-out danh gia 1 lan duy nhat",
        },
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        json.dump(model.to_weights_dict(meta), f, indent=2, ensure_ascii=False)
    print(f"da ghi trong so ung vien: {out}")


if __name__ == "__main__":
    main()
