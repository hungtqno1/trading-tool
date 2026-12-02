/** May trang thai canh bao (doc muc 8). */
export const AlertState = {
  IDLE: "IDLE",
  ARMED: "ARMED",
  PRE_ALERT: "PRE_ALERT",
  CONFIRMED: "CONFIRMED",
  CANCELLED: "CANCELLED",
  COOLDOWN: "COOLDOWN",
} as const;
export type AlertState = (typeof AlertState)[keyof typeof AlertState];

export type AlertSide = "BUY" | "SELL";
export type AlertLogic = "AND" | "OR";
export type AlertChannel = "popup" | "sound" | "toast" | "telegram";

/** Che do bao som PRE (V11-4a, v1.2 §2): "window" mac dinh, "earliest" tuy chon. */
export type PreMode = "window" | "earliest";
/** Loai canh bao (V11-4a §2, D-52): dieu kien (live) hay quyet dinh (format-only). */
export type AlertEventKind = "condition" | "decision";

export type AlertOperator =
  ">" | "<" | ">=" | "<=" | "==" | "crossAbove" | "crossBelow" | "enterZone" | "exitZone";

export interface AlertCondition {
  left: string; // vd. "rsi.value", "emaCloud.fast"
  op: AlertOperator;
  right: string | number;
}

export interface AlertRule {
  id: string;
  name: string; // ten hien thi cua rule (GD4, nhom A)
  enabled: boolean; // mac dinh true; false = tam dung, engine bo qua
  symbol: string;
  timeframe: string; // "M9", "M5", ...
  side: AlertSide;
  leadTimeSec: number; // mac dinh 60 (muc 8)
  stabilitySec: number; // mac dinh 3 — dieu kien on dinh >= 3 giay va >= 3 tick
  /** Che do bao som PRE (V11-4a, v1.2 §2): "window" mac dinh. */
  preMode?: PreMode;
  /** Thoi gian phan ung toi thieu con lai trong nen de ban PRE (V11-4a): mac dinh 10 giay. */
  minReactionSec?: number;
  logic: AlertLogic;
  conditions: AlertCondition[];
  proximity?: { zone: string; atrMult: number }; // gia tien gan nguong <= k x ATR
  /** Du phong giao cat (muc 8, tuy chon): left/right la ref operand; mac dinh withinSec 60. */
  projected?: { left: string; right: string; withinSec: number };
  channels: AlertChannel[];
  cooldownBars: number; // mac dinh 1 nen
  riskHint?: { slAtr: number; tpAtr: number }; // goi y SL/TP theo ATR — chi tham khao
}

export type AlertEventStage = "PRE" | "CONFIRM" | "CANCEL";

export interface AlertEvent {
  id: string;
  ruleId: string;
  stage: AlertEventStage;
  /** Loai canh bao (V11-4a §2): "condition" = quy tac nguoi dung; "decision" = thiet lap dat chuan (V11-4b moi co producer). */
  kind?: AlertEventKind;
  barTs: number;
  firedAt: number;
  price: number;
  deliveredChannels: AlertChannel[];
  payload?: Record<string, string | number | boolean>;
}

/** Lead time mac dinh 60 giay (muc 8). */
export const DEFAULT_LEAD_TIME_SEC = 60;
/** Thoi gian on dinh toi thieu truoc khi ban canh bao Som. */
export const DEFAULT_STABILITY_SEC = 3;
/** Che do bao som mac dinh: trong cua so (V11-4a, v1.2 §2). */
export const DEFAULT_PRE_MODE: PreMode = "window";
/** Thoi gian phan ung toi thieu mac dinh: 10 giay (V11-4a, v1.2 §2). */
export const DEFAULT_MIN_REACTION_SEC = 10;
/** Cooldown mac dinh: 1 nen. */
export const DEFAULT_COOLDOWN_BARS = 1;
