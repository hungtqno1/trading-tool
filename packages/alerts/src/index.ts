/**
 * Barrel @goldpulse/alerts (tich hop GD4, 2026-11-29).
 *
 * Export tat ca module GD4 (types, state-machine, rules, evaluator,
 * presets, engine, log, dispatcher, telegram) de desktop import tu
 * "@goldpulse/alerts" thay vi deep import ".../src/*.js" (xem ADR-0016).
 * KHONG export test-harness.ts (chi dung cho test, keo theo
 * MemoryReplayProvider + fixture). Cac module o day khong import
 * "node:fs" nen barrel an toan cho build browser (Vite) — khac voi
 * barrel @goldpulse/providers (replay.ts import node:fs, xem ADR-0010).
 */
export * from "./types.js";
export * from "./state-machine.js";
export * from "./rules.js";
export * from "./evaluator.js";
export * from "./presets.js";
export * from "./rule-edit.js";
export * from "./preset-io.js";
export * from "./preset-apply.js";
export * from "./sltp.js";
export * from "./engine.js";
export * from "./log.js";
export * from "./sqlite-log.js";
export * from "./stats.js";
export * from "./alert-text-format.js";
export * from "./dispatcher.js";
export * from "./telegram.js";
