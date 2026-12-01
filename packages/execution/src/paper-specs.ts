/**
 * Symbol spec mac dinh cho Paper — GD8 S2.
 *
 * O che do Paper (GD8) chua co EA/broker nen khong lay duoc spec that qua
 * GET_SYMBOL_SPEC. Cac gia tri duoi day la GIA TRI MO PHONG MAC DINH de
 * RiskGate + sizing chay duoc o Paper; KHONG phai thong so that cua bat
 * ky broker nao. Tu S3/GD9 tro di, spec that lay tu broker (EA) se
 * thay the cac gia tri nay; spec that luon thang spec mac dinh.
 *
 * Quy tac nhat quan noi bo: tickValue = tickSize x contractSize.
 *   XAUUSD: 0.01 x 100 oz = $1.00 / lot / tick
 *   XAGUSD: 0.001 x 5000 oz = $5.00 / lot / tick
 *   BTCUSDT/ETHUSDT: 0.01 x 1 = $0.01 / lot / tick
 */
import type { SymbolSpec } from "@goldpulse/risk";

/** Spec mo phong mac dinh cho Paper, theo ten symbol GoldPulse. */
export const DEFAULT_PAPER_SPECS: Readonly<Record<string, SymbolSpec>> = {
  XAUUSD: {
    symbol: "XAUUSD",
    tickSize: 0.01,
    tickValue: 1,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    digits: 2,
    stopsLevel: 0,
    contractSize: 100,
  },
  XAGUSD: {
    symbol: "XAGUSD",
    tickSize: 0.001,
    tickValue: 5,
    volumeMin: 0.01,
    volumeMax: 10,
    volumeStep: 0.01,
    digits: 3,
    stopsLevel: 0,
    contractSize: 5000,
  },
  BTCUSDT: {
    symbol: "BTCUSDT",
    tickSize: 0.01,
    tickValue: 0.01,
    volumeMin: 0.001,
    volumeMax: 10,
    volumeStep: 0.001,
    digits: 2,
    stopsLevel: 0,
    contractSize: 1,
  },
  ETHUSDT: {
    symbol: "ETHUSDT",
    tickSize: 0.01,
    tickValue: 0.01,
    volumeMin: 0.01,
    volumeMax: 100,
    volumeStep: 0.01,
    digits: 2,
    stopsLevel: 0,
    contractSize: 1,
  },
} as const;

/** Lay spec Paper mac dinh theo symbol; null khi symbol khong co trong bang. */
export function getPaperSpec(symbol: string): SymbolSpec | null {
  const spec = DEFAULT_PAPER_SPECS[symbol];
  return spec === undefined ? null : { ...spec };
}
