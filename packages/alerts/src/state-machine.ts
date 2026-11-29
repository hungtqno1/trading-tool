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
   * Lead time hieu dung (muc 8, TC-07): khong the canh bao truoc 60 giay
   * tren khung M1 (ca nen chi dai 60 giay) nen voi khung <= M2 app tu giam
   * lead time ve 50% do dai nen va bao ro cho nguoi dung.
   */
  effectiveLeadTimeSec(requestedSec: number = DEFAULT_LEAD_TIME_SEC): number {
    const candleSec = timeframeToMs(this.timeframe) / 1000;
    if (candleSec <= 120) return Math.floor(candleSec / 2);
    return requestedSec;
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
