import {
  DEFAULT_COOLDOWN_BARS,
  DEFAULT_LEAD_TIME_SEC,
  DEFAULT_MIN_REACTION_SEC,
  DEFAULT_PRE_MODE,
  DEFAULT_STABILITY_SEC,
} from "./types.js";
import type {
  AlertChannel,
  AlertCondition,
  AlertLogic,
  AlertOperator,
  AlertRule,
  AlertSide,
  PreMode,
} from "./types.js";

const OPERATORS: readonly AlertOperator[] = [
  ">",
  "<",
  ">=",
  "<=",
  "==",
  "crossAbove",
  "crossBelow",
  "enterZone",
  "exitZone",
];

const CHANNELS: readonly AlertChannel[] = ["popup", "sound", "toast", "telegram"];

function fail(msg: string): never {
  throw new Error(`validateRule: ${msg}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function reqString(v: unknown, field: string): string {
  if (typeof v !== "string" || v.trim() === "") {
    fail(`truong "${field}" phai la chuoi khong rong`);
  }
  return v as string;
}

function reqFiniteNumber(v: unknown, field: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) {
    fail(`truong "${field}" phai la so huu han`);
  }
  return v as number;
}

function reqNonNegativeInt(v: unknown, field: string): number {
  const n = reqFiniteNumber(v, field);
  if (!Number.isInteger(n) || n < 0) {
    fail(`truong "${field}" phai la so nguyen >= 0`);
  }
  return n;
}

function validateCondition(v: unknown, i: number): AlertCondition {
  if (!isRecord(v)) fail(`conditions[${i}] phai la object`);
  const left = reqString(v.left, `conditions[${i}].left`);
  if (typeof v.op !== "string" || !(OPERATORS as readonly string[]).includes(v.op)) {
    fail(
      `conditions[${i}].op phai la mot trong: ${OPERATORS.join(", ")} (nhan duoc ${JSON.stringify(v.op)})`,
    );
  }
  const op = v.op as AlertOperator;
  if (typeof v.right !== "string" && typeof v.right !== "number") {
    fail(`conditions[${i}].right phai la chuoi ref hoac so`);
  }
  if (typeof v.right === "string" && v.right.trim() === "") {
    fail(`conditions[${i}].right khong duoc la chuoi rong`);
  }
  if (typeof v.right === "number" && !Number.isFinite(v.right)) {
    fail(`conditions[${i}].right phai la so huu han`);
  }
  return { left, op, right: v.right };
}

/**
 * Kiem tra va chuan hoa mot rule (chua biet shape) thanh AlertRule hop le.
 * Cac truong co gia tri mac dinh duoc dien khi thieu: enabled=true,
 * leadTimeSec=60, stabilitySec=3, cooldownBars=1, projected.withinSec=60,
 * preMode="window", minReactionSec=10 (V11-4a).
 * Throw Error mo ta ro truong sai khi shape khong hop le.
 */
export function validateRule(rule: unknown): AlertRule {
  if (!isRecord(rule)) fail("rule phai la object");
  const id = reqString(rule.id, "id");
  const name = reqString(rule.name, "name");
  const symbol = reqString(rule.symbol, "symbol");
  const timeframe = reqString(rule.timeframe, "timeframe");

  if (rule.side !== "BUY" && rule.side !== "SELL") {
    fail(`truong "side" phai la "BUY" hoac "SELL" (nhan duoc ${JSON.stringify(rule.side)})`);
  }
  const side = rule.side as AlertSide;

  if (rule.logic !== "AND" && rule.logic !== "OR") {
    fail(`truong "logic" phai la "AND" hoac "OR" (nhan duoc ${JSON.stringify(rule.logic)})`);
  }
  const logic = rule.logic as AlertLogic;

  if (!Array.isArray(rule.conditions)) {
    fail(`truong "conditions" phai la mang (co the rong — rule rong khong bao gio thoa)`);
  }
  const conditions = rule.conditions.map((c, i) => validateCondition(c, i));

  if (!Array.isArray(rule.channels) || rule.channels.length === 0) {
    fail(`truong "channels" phai la mang khong rong`);
  }
  for (const ch of rule.channels) {
    if (typeof ch !== "string" || !(CHANNELS as readonly string[]).includes(ch)) {
      fail(`channels chi duoc chua: ${CHANNELS.join(", ")} (nhan duoc ${JSON.stringify(ch)})`);
    }
  }
  const channels = [...(rule.channels as AlertChannel[])];

  const enabled =
    rule.enabled === undefined
      ? true
      : typeof rule.enabled === "boolean"
        ? rule.enabled
        : fail(`truong "enabled" phai la boolean`);
  const leadTimeSec =
    rule.leadTimeSec === undefined
      ? DEFAULT_LEAD_TIME_SEC
      : reqFiniteNumber(rule.leadTimeSec, "leadTimeSec");
  if (leadTimeSec <= 0) fail(`truong "leadTimeSec" phai > 0`);
  const stabilitySec =
    rule.stabilitySec === undefined
      ? DEFAULT_STABILITY_SEC
      : reqFiniteNumber(rule.stabilitySec, "stabilitySec");
  if (stabilitySec < 0) fail(`truong "stabilitySec" phai >= 0`);
  const cooldownBars =
    rule.cooldownBars === undefined
      ? DEFAULT_COOLDOWN_BARS
      : reqNonNegativeInt(rule.cooldownBars, "cooldownBars");
  // V11-4a (v1.2 §2): rule cu thieu 2 field -> dien mac dinh (tuong thich
  // nguoc, khong migration); preMode la thi reject; minReactionSec phai
  // la so nguyen >= 0 (khong gioi han tren — lon hon effLead chi co nghia
  // la khong bao gio co PRE o che do window, do la hanh vi da ghi ro).
  const preMode: PreMode =
    rule.preMode === undefined
      ? DEFAULT_PRE_MODE
      : rule.preMode === "window" || rule.preMode === "earliest"
        ? rule.preMode
        : fail(
            `truong "preMode" phai la "window" hoac "earliest" (nhan duoc ${JSON.stringify(rule.preMode)})`,
          );
  const minReactionSec =
    rule.minReactionSec === undefined
      ? DEFAULT_MIN_REACTION_SEC
      : reqNonNegativeInt(rule.minReactionSec, "minReactionSec");

  const out: AlertRule = {
    id,
    name,
    enabled,
    symbol,
    timeframe,
    side,
    leadTimeSec,
    stabilitySec,
    preMode,
    minReactionSec,
    logic,
    conditions,
    channels,
    cooldownBars,
  };

  if (rule.proximity !== undefined) {
    if (!isRecord(rule.proximity)) fail(`truong "proximity" phai la object`);
    const zone = reqString(rule.proximity.zone, "proximity.zone");
    const atrMult = reqFiniteNumber(rule.proximity.atrMult, "proximity.atrMult");
    if (atrMult <= 0) fail(`truong "proximity.atrMult" phai > 0`);
    out.proximity = { zone, atrMult };
  }

  if (rule.projected !== undefined) {
    if (!isRecord(rule.projected)) fail(`truong "projected" phai la object`);
    const left = reqString(rule.projected.left, "projected.left");
    const right = reqString(rule.projected.right, "projected.right");
    const withinSec =
      rule.projected.withinSec === undefined
        ? DEFAULT_LEAD_TIME_SEC
        : reqFiniteNumber(rule.projected.withinSec, "projected.withinSec");
    if (withinSec <= 0) fail(`truong "projected.withinSec" phai > 0`);
    out.projected = { left, right, withinSec };
  }

  if (rule.riskHint !== undefined) {
    if (!isRecord(rule.riskHint)) fail(`truong "riskHint" phai la object`);
    const slAtr = reqFiniteNumber(rule.riskHint.slAtr, "riskHint.slAtr");
    const tpAtr = reqFiniteNumber(rule.riskHint.tpAtr, "riskHint.tpAtr");
    if (slAtr <= 0 || tpAtr <= 0) fail(`"riskHint.slAtr" va "riskHint.tpAtr" phai > 0`);
    out.riskHint = { slAtr, tpAtr };
  }

  return out;
}

function cloneRule(rule: AlertRule): AlertRule {
  return {
    ...rule,
    conditions: rule.conditions.map((c) => ({ ...c })),
    channels: [...rule.channels],
    ...(rule.proximity ? { proximity: { ...rule.proximity } } : {}),
    ...(rule.projected ? { projected: { ...rule.projected } } : {}),
    ...(rule.riskHint ? { riskHint: { ...rule.riskHint } } : {}),
  };
}

/**
 * Kho rule trong bo nho (GD4, nhom A). Khong doc/ghi file hay localStorage:
 * app desktop tu persist qua toJSON()/fromJSON().
 */
export class RuleStore {
  private readonly rules = new Map<string, AlertRule>();

  constructor(initial: AlertRule[] = []) {
    for (const rule of initial) this.add(rule);
  }

  /** Ban sao cua toan bo rule, theo thu tu them vao. */
  list(): AlertRule[] {
    return [...this.rules.values()].map(cloneRule);
  }

  /** Ban sao cua rule theo id, hoac undefined neu khong co. */
  get(id: string): AlertRule | undefined {
    const rule = this.rules.get(id);
    return rule === undefined ? undefined : cloneRule(rule);
  }

  /** Them rule moi. Throw khi trung id hoac rule khong hop le. */
  add(rule: AlertRule): AlertRule {
    const valid = validateRule(rule);
    if (this.rules.has(valid.id)) {
      throw new Error(`RuleStore.add: trung id "${valid.id}"`);
    }
    this.rules.set(valid.id, valid);
    return cloneRule(valid);
  }

  /**
   * Cap nhat mot phan rule. Throw khi khong tim thay id, khi patch doi id,
   * hoac khi ket qua hop nhat khong hop le. Tra ve rule sau cap nhat.
   */
  update(id: string, patch: Partial<AlertRule>): AlertRule {
    const current = this.rules.get(id);
    if (current === undefined) {
      throw new Error(`RuleStore.update: khong tim thay rule id="${id}"`);
    }
    if (patch.id !== undefined && patch.id !== id) {
      throw new Error(`RuleStore.update: khong duoc doi id "${id}" thanh "${patch.id}"`);
    }
    const merged = validateRule({ ...current, ...patch, id });
    this.rules.set(id, merged);
    return cloneRule(merged);
  }

  /** Xoa rule. Tra ve true neu co xoa, false neu id khong ton tai. */
  remove(id: string): boolean {
    return this.rules.delete(id);
  }

  /**
   * Bat/tat rule. Tra ve false neu id khong ton tai, true neu da dat.
   * Rule bi tat (enabled=false) thi engine bo qua — xem docs/gd4-rule-spec.md.
   */
  setEnabled(id: string, enabled: boolean): boolean {
    const current = this.rules.get(id);
    if (current === undefined) return false;
    current.enabled = enabled;
    return true;
  }

  /** Serialize toan bo rule (de app desktop persist). */
  toJSON(): AlertRule[] {
    return this.list();
  }

  /** Khoi phuc tu du lieu da serialize. Throw khi data khong phai mang, co rule sai, hoac trung id. */
  static fromJSON(data: unknown): RuleStore {
    if (!Array.isArray(data)) {
      throw new Error("RuleStore.fromJSON: data phai la mang cac rule");
    }
    return new RuleStore(data.map((r) => validateRule(r)));
  }
}
