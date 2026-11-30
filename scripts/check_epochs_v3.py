#!/usr/bin/env python3
"""Kiem tra do nhay theo so epoch — CHI tren VALIDATION fold 0 (BTC 2y).

Muc dich: chon so epoch nho nhat cho duoc val gan nhu 1500 epoch (giong
v1/v2) de chay full 22 fold x 2 symbol trong thoi gian kha thi. Quy tac
CHOT TRUOC (ghi truoc khi chay): chon epoch nho nhat ma ca hai cau hinh
kiem tra (vol (5,2.0) va reversal H=5) deu co val Delta trong 0,002 va
val accuracy trong 0,002 so voi 1500 epoch.

Chi dung VALIDATION — khong cham held-out, khong dung de chon cau hinh
mo hinh. So 1500-epoch tham chieu lay tu log pilot manifest fold 0:
vol (5,2.0): val Delta +0,0124, acc 0,6549, AUC 0,5995;
reversal H=5: val Delta +0,0001, acc 0,5891, AUC 0,5295.
"""
import sys
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import ai2_common as C  # noqa: E402
from train_ai_trend_v3_vol import (  # noqa: E402
    _labels_for_configs,
    build_X,
    eval_binary,
    predict_proba_bin,
    train_bin_logreg,
)

EPOCHS_TO_TEST = [150, 300, 600, 1500]


def main():
    candles = C.load_candles(REPO / "fixtures" / "btcusdt_m1_2y.csv")
    X, idx, atr, close = build_X(candles, "BTCUSDT")
    fold = C.get_folds()[0]
    print(f"fold 0: train<{fold['val_start_idx']} val<{fold['heldout_start_idx']} "
          f"held-out<{fold['fold_end_idx']}")
    labels = _labels_for_configs("vol", [(5, 2.0)], close, atr, idx)
    y_vol, ok_vol = labels[(5, 2.0)]
    labels_r = _labels_for_configs("reversal", [5], close, atr, idx)
    y_rev, ok_rev = labels_r[5]

    for task, y, ok in (("vol(5,2.0)", y_vol, ok_vol), ("reversal H=5", y_rev, ok_rev)):
        h = 5
        tr, va, te = C.fold_sample_masks(idx, fold, horizon=h, lookback=224,
                                         valid=np.ones(len(idx), dtype=bool))
        tr = tr & ok
        va = va & ok
        print(f"\n{task}: train n={int(tr.sum())} val n={int(va.sum())}")
        for ep in EPOCHS_TO_TEST:
            mean = X[tr].mean(axis=0)
            std = np.where(X[tr].std(axis=0) == 0, 1.0, X[tr].std(axis=0))
            W, b = train_bin_logreg((X[tr] - mean) / std, y[tr], epochs=ep)
            pv = predict_proba_bin(W, b, (X[va] - mean) / std)
            ev = eval_binary(f"val ep={ep}", y[va], pv)
            print(f"  epochs={ep:5d}: val acc={ev['accuracy']:.4f} "
                  f"base={ev['baseline_majority']:.4f} "
                  f"Delta={ev['delta_vs_baseline']:+.4f} AUC={ev['auc']}")


if __name__ == "__main__":
    main()
