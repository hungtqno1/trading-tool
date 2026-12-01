/**
 * Barrel @goldpulse/risk — GD8 S2 (Paper Execution + RiskGate + Journal).
 * Position sizing, daily loss limit, kill switch, risk gate. Logic thuần,
 * chạy được trong Node, không import React/Tauri/MT5.
 */
export * from "./types.js";
export * from "./position-sizing.js";
export * from "./daily-loss.js";
export * from "./kill-switch.js";
export * from "./risk-gate.js";
