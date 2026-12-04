export * from "./runner.js";
export * from "./values.js";
export * from "./metrics.js";
export * from "./fingerprint.js";
export * from "./splits.js";
export * from "./report-store.js";
export * from "./csv.js";
export * from "./scoring.js";
export * from "./decision-indicators.js";
export * from "./decision-runner.js";
export * from "./parity.js";
// Cost model (§1.3) dat o @goldpulse/core (O-V11-5-7: ca backtest lan
// execution deu import duoc, khong dao chieu phu thuoc) — re-export o
// day de consumer cua backtest import tu 1 cho.
export {
  DEFAULT_COST_MODEL,
  SPREAD_NOTE_NO_DATA,
  applyEntryCost,
  applyExitCost,
  computeTradeCosts,
  pnlMoney,
  pnlR,
  validateCostModel,
} from "@goldpulse/core";
export type { CostModel, CostSide, TradeCosts } from "@goldpulse/core";
