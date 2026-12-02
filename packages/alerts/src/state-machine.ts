import { timeframeToMs } from "@goldpulse/core";
import { AlertState, DEFAULT_LEAD_TIME_SEC } from "./types.js";
import type { AlertState as AlertStateType } from "./types.js";

export type AlertMachineEvent =
  | { type: "conditionMet" }
  | { type: "conditionLost" }
  | { type: "stable" } // dieu kien on dinh >= stabilitySec
  | { type: "candleCloseMet" }
  | { type: "candleCloseLost" }
  | { type: "cooldownDone" };

/**
 * May trang thai canh bao (doc muc 8):
 * IDLE -> ARMED -> PRE_ALERT -> CONFIRMED | CANCELLED -> COOLDOWN -> IDLE.
 * Giai doan 0: chi may trang thai thuan; RuleParser / ConditionEvaluator /
 * Dispatcher day du la Giai doan 4.
 */
export class AlertStateMachine {
  private state: AlertStateType = AlertState.IDLE;

  constructor(private readonly timeframe: string) {}

  get current(): AlertStateType {
    return this.state;
  }

  /**
   * Lead time hieu dung (muc 8, TC-07; D-19 — V11-4a): min(requested,
   * 50% do dai nen) KHONG DIEU KIEN. Doi hanh vi so voi code cu o ca
   * requested < candleSec/2 (vd. M1 + requested 20: cu tra 30, nay tra 20).
   */
  effectiveLeadTimeSec(requestedSec: number = DEFAULT_LEAD_TIME_SEC): number {
    const candleSec = timeframeToMs(this.timeframe) / 1000;
    return Math.min(requestedSec, candleSec / 2);
  }

  transition(event: AlertMachineEvent): AlertStateType {
    switch (this.state) {
      case AlertState.IDLE:
        if (event.type === "conditionMet") this.state = AlertState.ARMED;
        break;
      case AlertState.ARMED:
        if (event.type === "conditionLost") this.state = AlertState.IDLE;
        else if (event.type === "stable") this.state = AlertState.PRE_ALERT;
        break;
      case AlertState.PRE_ALERT:
        if (event.type === "candleCloseMet") this.state = AlertState.CONFIRMED;
        else if (event.type === "candleCloseLost") this.state = AlertState.CANCELLED;
        break;
      case AlertState.CONFIRMED:
      case AlertState.CANCELLED:
        if (event.type === "cooldownDone") this.state = AlertState.COOLDOWN;
        break;
      case AlertState.COOLDOWN:
        if (event.type === "cooldownDone") this.state = AlertState.IDLE;
        break;
    }
    return this.state;
  }
}
