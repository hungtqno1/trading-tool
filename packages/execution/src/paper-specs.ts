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
    // Don bay MO PHONG mac dinh cho Paper (khong phai thong so that cua
    // broker nao) — chi de uoc tinh ky quy trong hop xac nhan (MT5-15P).
    leverage: 100,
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
    leverage: 100,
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
    leverage: 100,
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
    leverage: 100,
  },
} as const;

/**
 * Uoc tinh ky quy can cho 1 lenh: margin = lot x contractSize x gia vao /
 * leverage. Tra null khi thieu/khong hop le bat ky dau vao nao (lot <= 0,
 * contractSize <= 0, gia vao <= 0, leverage undefined/<= 0) — dialog hien
 * "—" thay vi so sai. Day la SO MO PHONG (don bay Paper mac dinh), khong
 * phai ky quy that cua broker.
 */
export function estimateMargin(
  lot: number | null,
  contractSize: number,
  entryPrice: number,
  leverage: number | undefined,
): number | null {
  if (
    lot === null ||
    !Number.isFinite(lot) ||
    lot <= 0 ||
    !Number.isFinite(contractSize) ||
    contractSize <= 0 ||
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    leverage === undefined ||
    !Number.isFinite(leverage) ||
    leverage <= 0
  ) {
    return null;
  }
  return (lot * contractSize * entryPrice) / leverage;
}

/** Lay spec Paper mac dinh theo symbol; null khi symbol khong co trong bang. */
export function getPaperSpec(symbol: string): SymbolSpec | null {
  const spec = DEFAULT_PAPER_SPECS[symbol];
  return spec === undefined ? null : { ...spec };
}

/**
 * Doi SymbolSpec (Paper) sang ContractSpec (V11-5 §8.1) de tinh chi phi
 * tien + PnL tien qua cost model dung chung (§1.3). Chi dung cac truong
 * can cho chi phi: tickSize / tickValue / volumeMin / volumeMax /
 * volumeStep / contractSize. quoteCurrency suy tu hau to symbol (USD
 * cho XAUUSD/XAGUSD, USDT cho BTCUSDT/ETHUSDT — tap dong kin 4 symbol
 * Paper); accountCurrency = "USD" (tien te tai khoan Paper).
 * source = "preset" (spec mo phong mac dinh), verifiedByUser = false —
 * day la spec Paper, KHONG phai spec broker that.
 */
export function paperSpecToContractSpec(spec: SymbolSpec): import("@goldpulse/core").ContractSpec {
  const quoteCurrency = spec.symbol.endsWith("USDT") ? "USDT" : "USD";
  return {
    symbol: spec.symbol,
    brokerSymbol: spec.symbol,
    tickSize: spec.tickSize,
    tickValue: spec.tickValue,
    contractSize: spec.contractSize,
    volumeMin: spec.volumeMin,
    volumeMax: spec.volumeMax,
    volumeStep: spec.volumeStep,
    quoteCurrency,
    accountCurrency: "USD",
    source: "preset",
    verifiedByUser: false,
    fetchedAt: 0,
  };
}
