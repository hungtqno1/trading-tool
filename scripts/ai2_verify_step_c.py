"""Buoc C — kiem chung doc lap Vong cai thien AI 2 (chay tu repo root).

Tinh lai toan bo so headline tu JSON goc (khong sao chep so bao cao),
doi chieu tieu chi tich hop: acc>=0.80 tren tap da du bao,
coverage>=0.05, delta>=+0.03 vs baseline CUNG tap, >=4 tuan held-out
khong trung lap, n>=100, Wilson lower>=0.70.

Chay:  python3 scripts/ai2_verify_step_c.py
Ket qua ky vong: moi huong deu FAIL (khong tich hop) — xem
docs/bien-ban-ban-giao-cai-thien-ai-v2.md muc 5.
"""
import json
import math

def wilson(p, n, z=1.96):
    if n == 0:
        return (None, None)
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    m = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - m) / d, (c + m) / d)

def gate(name, n, acc, base, cov=None):
    delta = acc - base if acc is not None and base is not None else None
    w = wilson(acc, n) if acc is not None else (None, None)
    ok = [
        acc is not None and acc >= 0.80,
        cov is None or cov >= 0.05,
        delta is not None and delta >= 0.03,
        n >= 100,
        w[0] is not None and w[0] >= 0.70,
    ]
    verdict = "PASS" if all(ok) else "FAIL"
    extra = f" cov={cov:.4f}" if cov is not None else ""
    print(
        f"[{verdict}] {name}: n={n:,} acc={acc:.4f} base={base:.4f} "
        f"delta={delta:+.4f} Wilson=[{w[0]:.4f},{w[1]:.4f}]{extra}"
    )
    return verdict

def b1_pooled(results, syms, hor, key, tau):
    # coverage = n_pred / TONG n_eval, ke ca fold co n_pred = 0
    npred = ncorr = nbase = neval = 0
    for r in results:
        if r["symbol"] in syms and r["horizon"] == hor:
            s = next(t for t in r[key] if t["tau"] == tau)
            neval += r["n_eval"]
            npred += s["n_predicted"]
            if s["accuracy"] is not None:
                ncorr += s["n_predicted"] * s["accuracy"]
                nbase += s["n_predicted"] * s["baseline_same_subset"]
    return npred, ncorr / npred, nbase / npred, npred / neval

print("===== B1 SELECTIVE =====")
d = json.load(open("docs/ai-improvement-v2-selective-manifest-final.json"))
for syms, label in [(["BTCUSDT", "ETHUSDT"], "BTC+ETH"), (["BTCUSDT"], "BTC"), (["ETHUSDT"], "ETH")]:
    n, acc, base, cov = b1_pooled(d["results"], syms, 60, "selective", 0.5)
    gate(f"B1 {label} H=60 platt tau=0.5", n, acc, base, cov)
n, acc, base, cov = b1_pooled(d["results"], ["BTCUSDT", "ETHUSDT"], 60, "selective", 0.6)
gate("B1 BTC+ETH H=60 platt tau=0.6", n, acc, base, cov)

g = json.load(open("docs/ai-improvement-v2-selective-manifest-gold-full-final.json"))
for key, tau, label in [
    ("selective_raw_reference", 0.5, "vang-full RAW H=60 tau=0.5"),
    ("selective_raw_reference", 0.0, "vang-full RAW H=60 tau=0.0"),
    ("selective_raw_reference", 0.6, "vang-full RAW H=60 tau=0.6"),
]:
    n, acc, base, cov = b1_pooled(g["results"], ["XAUUSD"], 60, key, tau)
    gate(f"B1 {label}", n, acc, base, cov)

print()
print("===== B2 LONG (tinh lai tu tung fold) =====")
for sym, f in [
    ("BTC", "docs/ai-improvement-v2-long-results-btc.json"),
    ("ETH", "docs/ai-improvement-v2-long-results-eth.json"),
    ("VANG", "docs/ai-improvement-v2-long-results-gold.json"),
]:
    L = json.load(open(f))
    for cfg_name, c in L["configs"].items():
        folds = c.get("folds", [])
        if not folds:
            print(f"   {sym} {cfg_name}: KHONG CO FOLD (0 mau)")
            continue
        n = sum(fl["n"] for fl in folds)
        acc = sum(fl["n"] * fl["accuracy"] for fl in folds) / n
        base = sum(fl["n"] * fl["baseline_majority"] for fl in folds) / n
        gate(f"B2 {sym} {cfg_name}", n, acc, base)

print()
print("===== B3 VOL / REVERSAL (tinh lai tu held-out tung fold) =====")
v = json.load(open("docs/ai-improvement-v2-vol-manifest.json"))
for task in ("vol", "reversal"):
    for sym in ("BTCUSDT", "ETHUSDT"):
        folds = [f for f in v["tasks"][task]["folds"] if f["symbol"] == sym]
        n = sum(f["heldout"]["n"] for f in folds)
        acc = sum(f["heldout"]["n"] * f["heldout"]["accuracy"] for f in folds) / n
        base = sum(f["heldout"]["n"] * f["heldout"]["baseline_majority"] for f in folds) / n
        gate(f"B3 {task} {sym}", n, acc, base)
vg = json.load(open("docs/ai-improvement-v2-vol-gold-manifest.json"))
for task in ("vol", "reversal"):
    folds = vg["tasks"][task]["folds"]
    n = sum(f["heldout"]["n"] for f in folds)
    acc = sum(f["heldout"]["n"] * f["heldout"]["accuracy"] for f in folds) / n
    base = sum(f["heldout"]["n"] * f["heldout"]["baseline_majority"] for f in folds) / n
    gate(f"B3 vang {task}", n, acc, base)

print()
print("===== KY LUAT WALK-FORWARD (held-out chong lap) =====")
m = json.load(open("fixtures/ai2_manifest.json"))
def overlap(folds, ks, ke):
    ivs = sorted((f[ks], f[ke]) for f in folds)
    return sum(1 for i in range(len(ivs) - 1) if ivs[i][1] > ivs[i + 1][0])
print("BTC/ETH folds held-out overlap pairs =", overlap(m["folds"], "heldout_start_idx", "fold_end_idx"))
print("gold_full folds held-out overlap pairs =", overlap(m["gold_folds_full"]["folds"], "heldout_start_ts", "fold_end_ts"))
