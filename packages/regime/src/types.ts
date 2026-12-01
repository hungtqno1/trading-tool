/**
 * Contract Regime — V11-0 (thiet ke R3 §1.2, doc v1.1 §B/§C).
 *
 * Chi dinh nghia KIEU + validate o V11-0. Logic phan loai regime
 * (tu indicator/features) thuoc V11-4 — khong co o day.
 *
 * Quy tac R7 C-07: Regime chi dinh nghia 1 LAN o day.
 * packages/decision import type nay, khong dinh nghia lai.
 */
export type Regime = "UPTREND" | "DOWNTREND" | "RANGE" | "HIGH_VOLATILITY" | "UNCERTAIN";

/** Tat ca gia tri Regime hop le (dung de validate chuoi tu DB/config). */
export const REGIMES: readonly Regime[] = [
  "UPTREND",
  "DOWNTREND",
  "RANGE",
  "HIGH_VOLATILITY",
  "UNCERTAIN",
];

/** Type guard: true khi value la 1 trong 5 che do thi truong hop le. */
export function isRegime(value: unknown): value is Regime {
  return (
    value === "UPTREND" ||
    value === "DOWNTREND" ||
    value === "RANGE" ||
    value === "HIGH_VOLATILITY" ||
    value === "UNCERTAIN"
  );
}
