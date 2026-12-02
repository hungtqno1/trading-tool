import { timeframeToMs } from "@goldpulse/core";
import type { Candle, EventBus, Tick } from "@goldpulse/core";
import type { AlertBusPayload, AlertStage } from "@goldpulse/core";
import { evaluateRule } from "./evaluator.js";
import type { EvalContext, IndicatorSnapshot } from "./evaluator.js";
import { PROJECTED_LOW_CONFIDENCE_LABEL } from "./evaluator.js";
import { AlertLog } from "./log.js";
import type { AlertLogEntry } from "./log.js";
import type { RuleStore } from "./rules.js";
import { AlertStateMachine } from "./state-machine.js";
import { AlertState, DEFAULT_MIN_REACTION_SEC, DEFAULT_PRE_MODE } from "./types.js";
import type { AlertChannel, AlertEvent, AlertEventStage, AlertRule, PreMode } from "./types.js";

/**
 * AlertEngine — Giai doan 4, nhom B (doc muc 8, TC-04/05/06/07/10).
 *
 * Chay duoc trong Node, khong import React/Tauri. Moi rule enabled co 1
 * AlertStateMachine rieng + bo dem on dinh (dieu kien lien tuc thoa
 * >= stabilitySec GIAY va >= 3 tick, dem theo timestamp cua tick/nen —
 * KHONG dung Date.now() de replay test duoc).
 *
 * Luong du lieu:
 * - start() chi dang ky "tick" tren bus (ghi nhan timestamp tick theo
 *   symbol). Nen theo khung cua rule do tang goi dua vao qua
 *   onCandleUpdate/onCandleClose: bus cua Hub chi phat nen M1, con Candle
 *   khong mang symbol/timeframe, nen tang goi (app / harness test) chiu
 *   trach nhiem chi dua nen dung khung/symbol cho engine — trong thuc te
 *   moi engine instance phuc vu mot symbol + mot khung, hoac app loc
 *   truoc khi goi. Gate theo symbol (paused/hasRealData/isReliable) la
 *   lop bao ve khi nen sai symbol lot vao.
 * - Gia tri chi bao lay qua IndicatorValuesProvider (snapshot hien tai +
 *   snapshot truoc). Gia tri commit luc dong nen do provider cap nhat
 *   truoc khi tang goi goi onCandleClose.
 */

export interface IndicatorValuesProvider {
  getSnapshot(): {
    indicators: IndicatorSnapshot;
    prevIndicators: IndicatorSnapshot;
    price: number;
    prevPrice: number | null;
    atr: number | null;
  };
}

export interface DataGate {
  isReliable(symbol: string, candleTs: number): boolean;
  paused(symbol: string): boolean;
  hasRealData(symbol: string): boolean;
}

export interface AlertEngineOptions {
  rules: RuleStore;
  bus: EventBus;
  values: IndicatorValuesProvider;
  gate: DataGate;
  /** Nhat ky dung chung (mac dinh engine tu tao). App truyen engine.log vao Dispatcher. */
  log?: AlertLog;
  /**
   * Dong ho wall-clock cho kiem stale rieng cua PRE (D-22, v1.2 §2).
   * Mac dinh Date.now. Desktop truyen () => nowMs(symbol) theo tung key;
   * test/backtest truyen dong ho mo phong — neu de Date.now mac dinh
   * trong replay thi tick lich su luon bi coi la stale va khong co PRE.
   * Can rieng vi gio danh gia (updateNowMs) CHINH la gio tick nen
   * nowMs - lastTickMs luon ~0 neu dung gio danh gia — kiem se vo nghia.
   */
  now?: () => number;
  /**
   * Nguong stale (ms) cua PRE theo ma. Mac dinh defaultPreStaleMs:
   * vang 5000ms, con lai 3000ms. Doc lap voi nguong stale chung cua Hub
   * (V11-1, D-9) — hai cong AND.
   */
  staleMsFor?: (symbol: string) => number;
}

/**
 * Nguong stale mac dinh cua PRE theo loai tai san (D-22, v1.2 §2):
 * XAUUSD/XAGUSD -> 5000ms, con lai (crypto/forex) -> 3000ms.
 */
export function defaultPreStaleMs(symbol: string): number {
  return symbol === "XAUUSD" || symbol === "XAGUSD" ? 5000 : 3000;
}

interface RuleRuntime {
  rule: AlertRule;
  machine: AlertStateMachine;
  /** Timestamp (tick) dau tien dieu kien lien tuc thoa; null khi chua thoa. */
  metSinceMs: number | null;
  /** So lan danh gia lien tiep thoa (moi onCandleUpdate met = +1). */
  metCount: number;
  /** Timestamp cua lan danh gia truoc (cho cross/projected). */
  prevEvalMs: number | null;
  /** Timestamp tick moi nhat cua symbol nay (null neu chua co tick). */
  lastTickMs: number | null;
  /** Event PRE cua nen dang cho xac nhan (null neu khong o PRE_ALERT). */
  preEvent: AlertEvent | null;
  /** So nen dong con lai trong cooldown (0 = het). */
  cooldownLeft: number;
  /**
   * Gia tri commit cua nen DA DONG gan nhat (tich hop GD4, muc 3.2a):
   * lam moc "nen truoc" cho giao cat giu den dong nen. Cap nhat SAU moi
   * lan danh gia dong nen (uu tien snapshot cua lan update cuoi cung cua
   * nen do — tinh tren mang nen ket thuc o nen do — hon snapshot luc
   * dong nen neu provider da thay nen moi).
   */
  prevClosedSnapshot: { indicators: IndicatorSnapshot; price: number } | null;
  /** Snapshot cua lan onCandleUpdate gan nhat (kem barTs de doi chieu). */
  lastUpdateSnapshot: { indicators: IndicatorSnapshot; price: number; barTs: number } | null;
}

/** Nen mang co thieu du lieu that: missing=true va chua duoc va (gapFilled). */
function candleIsMissing(c: Candle): boolean {
  return c.missing === true && c.gapFilled !== true;
}

/** Sao chep nong snapshot chi bao (moi defId 1 object moi) de snapshot luu khong bi provider sua sau do. */
function copySnapshot(s: IndicatorSnapshot): IndicatorSnapshot {
  const out: IndicatorSnapshot = {};
  for (const [defId, outs] of Object.entries(s)) out[defId] = { ...outs };
  return out;
}

const KIND_LABEL: Record<string, string> = {
  conditions: "conditions",
  proximity: "proximity",
  projected: "projected",
};

export class AlertEngine {
  private readonly rules: RuleStore;
  private readonly bus: EventBus;
  private readonly values: IndicatorValuesProvider;
  private readonly gate: DataGate;
  private readonly alertLog: AlertLog;
  /** Wall-clock cho kiem stale PRE (D-22); mac dinh Date.now. */
  private readonly wallNow: () => number;
  /** Nguong stale PRE theo ma; mac dinh defaultPreStaleMs. */
  private readonly staleMsForFn: (symbol: string) => number;
  private readonly runtimes = new Map<string, RuleRuntime>();
  private started = false;
  private unsubscribeTick: (() => void) | null = null;

  constructor(opts: AlertEngineOptions) {
    this.rules = opts.rules;
    this.bus = opts.bus;
    this.values = opts.values;
    this.gate = opts.gate;
    this.alertLog = opts.log ?? new AlertLog();
    this.wallNow = opts.now ?? Date.now;
    this.staleMsForFn = opts.staleMsFor ?? defaultPreStaleMs;
    this.syncRules();
  }

  /** Nhat ky engine dang dung — app truyen vao NotificationDispatcher. */
  get log(): AlertLog {
    return this.alertLog;
  }

  /** Dang ky "tick" tren bus de ghi nhan timestamp tick (cho dem on dinh). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.unsubscribeTick = this.bus.on("tick", (t) => this.onTick(t));
  }

  stop(): void {
    this.unsubscribeTick?.();
    this.unsubscribeTick = null;
    this.started = false;
  }

  /**
   * Ghi nhan tick: chi cap nhat timestamp/gia theo symbol, KHONG danh gia
   * (danh gia xay ra o onCandleUpdate — moi tick tuong ung 1 lan danh gia —
   * de khong dem trung do on dinh).
   */
  onTick(t: Tick): void {
    this.syncRules();
    for (const rt of this.runtimes.values()) {
      if (rt.rule.symbol === t.symbol) rt.lastTickMs = t.ts;
    }
  }

  /** Danh gia dieu kien tren nen chua dong (update). */
  onCandleUpdate(c: Candle): void {
    this.syncRules();
    for (const rt of this.runtimes.values()) {
      this.evaluate(rt, c, this.updateNowMs(rt, c), false);
    }
  }

  /** Danh gia lai tren gia tri commit khi nen dong. */
  onCandleClose(c: Candle): void {
    this.syncRules();
    for (const rt of this.runtimes.values()) {
      this.evaluate(rt, c, this.closeNowMs(rt, c), true);
    }
  }

  stateOf(ruleId: string): AlertState {
    return this.runtimes.get(ruleId)?.machine.current ?? AlertState.IDLE;
  }

  /** Cac canh bao Som dang cho xac nhan (rule o PRE_ALERT). */
  activeAlerts(): AlertEvent[] {
    const out: AlertEvent[] = [];
    for (const rt of this.runtimes.values()) {
      if (rt.machine.current === AlertState.PRE_ALERT && rt.preEvent !== null) {
        out.push({ ...rt.preEvent, deliveredChannels: [...rt.preEvent.deliveredChannels] });
      }
    }
    return out;
  }

  getLog(): AlertLogEntry[] {
    return this.alertLog.list();
  }

  markDelivered(eventId: string, channels: AlertChannel[]): void {
    this.alertLog.markDelivered(eventId, channels);
  }

  // ---- Noi bo ----

  /** Dong bo runtime voi RuleStore: them rule moi, bo rule da xoa/tat. */
  private syncRules(): void {
    const enabled = this.rules.list().filter((r) => r.enabled);
    const seen = new Set<string>();
    for (const rule of enabled) {
      seen.add(rule.id);
      const rt = this.runtimes.get(rule.id);
      if (rt === undefined) {
        this.runtimes.set(rule.id, {
          rule,
          machine: new AlertStateMachine(rule.timeframe),
          metSinceMs: null,
          metCount: 0,
          prevEvalMs: null,
          lastTickMs: null,
          preEvent: null,
          cooldownLeft: 0,
          prevClosedSnapshot: null,
          lastUpdateSnapshot: null,
        });
      } else {
        rt.rule = rule;
      }
    }
    for (const id of [...this.runtimes.keys()]) {
      if (!seen.has(id)) this.runtimes.delete(id);
    }
  }

  private updateNowMs(rt: RuleRuntime, c: Candle): number {
    // "Now" = timestamp tick moi nhat; chua co tick thi dung moc mo nen.
    return rt.lastTickMs ?? c.ts;
  }

  private closeNowMs(rt: RuleRuntime, c: Candle): number {
    const closeTs = c.ts + timeframeToMs(rt.rule.timeframe);
    if (rt.lastTickMs === null) return closeTs;
    return Math.max(rt.lastTickMs, closeTs);
  }

  /** Gate (muc 8 + TC-10/TC-11): chan khi tam dung / thieu du lieu that / nen thieu. */
  private gateBlocked(rule: AlertRule, c: Candle): boolean {
    if (this.gate.paused(rule.symbol)) return true;
    if (!this.gate.hasRealData(rule.symbol)) return true;
    if (!this.gate.isReliable(rule.symbol, c.ts)) return true;
    if (candleIsMissing(c)) return true;
    return false;
  }

  /** Reset ve IDLE, KHONG phat event (dung khi gate chan). */
  private resetSilent(rt: RuleRuntime): void {
    rt.machine = new AlertStateMachine(rt.rule.timeframe);
    rt.metSinceMs = null;
    rt.metCount = 0;
    rt.preEvent = null;
    rt.cooldownLeft = 0;
  }

  private evaluate(rt: RuleRuntime, c: Candle, nowMs: number, isClose: boolean): void {
    const { rule } = rt;
    const snap = this.values.getSnapshot();
    if (this.gateBlocked(rule, c)) {
      this.resetSilent(rt);
      if (isClose) this.promoteClosed(rt, c, snap);
      return;
    }

    const state = rt.machine.current;
    if (state === AlertState.COOLDOWN) {
      if (isClose) {
        rt.cooldownLeft -= 1;
        if (rt.cooldownLeft <= 0) {
          rt.cooldownLeft = 0;
          rt.machine.transition({ type: "cooldownDone" }); // COOLDOWN -> IDLE
        }
        this.promoteClosed(rt, c, snap);
      }
      return; // Trong cooldown: bo qua moi danh gia update/close.
    }
    if (state === AlertState.CONFIRMED || state === AlertState.CANCELLED) {
      if (isClose) this.promoteClosed(rt, c, snap);
      return; // Trang thai trung gian — engine chuyen sang COOLDOWN ngay khi ban.
    }

    const remainingSec = isClose ? 0 : (c.ts + timeframeToMs(rule.timeframe) - nowMs) / 1000;
    const ctx: EvalContext = {
      price: snap.price,
      prevPrice: snap.prevPrice,
      atr: snap.atr,
      nowMs,
      prevNowMs: rt.prevEvalMs,
      candleRemainingSec: remainingSec,
      indicators: snap.indicators,
      prevIndicators: snap.prevIndicators,
      // Moc "nen truoc" cho giao cat giu den dong nen (muc 3.2a).
      prevCandleIndicators: rt.prevClosedSnapshot?.indicators,
      prevCandlePrice: rt.prevClosedSnapshot?.price ?? null,
    };
    const res = evaluateRule(rule, ctx);
    rt.prevEvalMs = nowMs;

    if (isClose) {
      this.handleClose(rt, c, nowMs, res.met, res.kind, res.projected, snap.price);
      this.promoteClosed(rt, c, snap);
    } else {
      this.handleUpdate(rt, c, nowMs, res.met, res.kind, res.projected, remainingSec, snap.price);
      rt.lastUpdateSnapshot = {
        indicators: copySnapshot(snap.indicators),
        price: snap.price,
        barTs: c.ts,
      };
    }
  }

  /**
   * Sau khi danh gia dong nen: nen vua dong tro thanh moc "nen truoc" cho
   * nen ke tiep. Uu tien snapshot cua lan update cuoi cung cua nen do
   * (tinh tren mang nen ket thuc o nen do); neu nen khong co update nao
   * (vd. engine moi start giua nen) thi dung snapshot luc dong nen.
   */
  private promoteClosed(
    rt: RuleRuntime,
    c: Candle,
    snap: { indicators: IndicatorSnapshot; price: number },
  ): void {
    const last = rt.lastUpdateSnapshot;
    if (last !== null && last.barTs === c.ts) {
      rt.prevClosedSnapshot = { indicators: copySnapshot(last.indicators), price: last.price };
    } else {
      rt.prevClosedSnapshot = { indicators: copySnapshot(snap.indicators), price: snap.price };
    }
  }

  private handleUpdate(
    rt: RuleRuntime,
    c: Candle,
    nowMs: number,
    met: boolean,
    kind: string | null,
    projected: boolean,
    remainingSec: number,
    price: number,
  ): void {
    const { rule } = rt;
    const state = rt.machine.current;

    if (!met) {
      // Dieu kien mat truoc khi du on dinh (ARMED) -> ve IDLE, khong bao gi.
      // Dang o PRE_ALERT ma mat: giu nguyen, cho dong nen moi quyet dinh
      // (TC-05: Huy chi ban o luc dong nen, khong ban ngay khi mat).
      if (state === AlertState.ARMED) {
        rt.machine.transition({ type: "conditionLost" });
        rt.metSinceMs = null;
        rt.metCount = 0;
      }
      return;
    }

    if (state === AlertState.IDLE) {
      rt.machine.transition({ type: "conditionMet" }); // -> ARMED
      rt.metSinceMs = nowMs;
      rt.metCount = 1;
      return;
    }
    if (state !== AlertState.ARMED) return; // PRE_ALERT: da bao Som, cho dong nen.

    rt.metCount += 1;
    const elapsedSec = rt.metSinceMs !== null ? (nowMs - rt.metSinceMs) / 1000 : 0;
    if (elapsedSec < rule.stabilitySec || rt.metCount < 3) return; // Chua du on dinh.

    // V11-4a — dieu kien phat PRE theo dung pseudo-code v1.2 §2 (thay
    // hanh vi cu: chi phat khi remainingSec >= effLead — do chinh la
    // che do "earliest" chua dat ten). Thu tu kiem:
    const effLead = rt.machine.effectiveLeadTimeSec(rule.leadTimeSec);
    const preMode: PreMode = rule.preMode ?? DEFAULT_PRE_MODE; // "window"
    const minReaction = rule.minReactionSec ?? DEFAULT_MIN_REACTION_SEC; // 10
    // D-22: kiem stale rieng cua PRE — so wall-clock voi timestamp tick.
    // lastTickMs === null (engine moi start giua nen, chua co tick) thi
    // khong PRE. CONFIRM luc dong nen khong bi kiem nay chan.
    const staleMs = this.staleMsForFn(rule.symbol);
    const dataOk = rt.lastTickMs !== null && this.wallNow() - rt.lastTickMs <= staleMs;
    if (!dataOk) return; // GIU ARMED, khong reset metSince/metCount — tick sau tuoi thi xet lai.
    if (preMode === "window") {
      if (remainingSec > effLead) return; // Chua vao cua so — GIU ARMED, cho.
      if (remainingSec < minReaction) return; // Qua muon trong nen nay — GIU ARMED toi luc dong nen.
    } else {
      // "earliest": ban ngay khi on dinh, mien con du thoi gian phan ung.
      if (remainingSec < minReaction) return;
    }
    rt.machine.transition({ type: "stable" }); // -> PRE_ALERT
    this.fire(rt, "PRE", c, nowMs, price, kind, projected, remainingSec, effLead);
  }

  private handleClose(
    rt: RuleRuntime,
    c: Candle,
    nowMs: number,
    met: boolean,
    kind: string | null,
    projected: boolean,
    price: number,
  ): void {
    const state = rt.machine.current;
    if (state === AlertState.PRE_ALERT) {
      if (met) {
        rt.machine.transition({ type: "candleCloseMet" }); // -> CONFIRMED
        this.fire(rt, "CONFIRM", c, nowMs, price, kind, projected, 0, 0);
      } else {
        rt.machine.transition({ type: "candleCloseLost" }); // -> CANCELLED
        this.fire(rt, "CANCEL", c, nowMs, price, kind, projected, 0, 0, "Đã hủy");
      }
      // CONFIRMED / CANCELLED -> COOLDOWN ngay, dem theo nen dong.
      rt.machine.transition({ type: "cooldownDone" });
      rt.cooldownLeft = rt.rule.cooldownBars;
      if (rt.cooldownLeft <= 0) {
        rt.machine.transition({ type: "cooldownDone" }); // COOLDOWN -> IDLE
      }
      rt.metSinceMs = null;
      rt.metCount = 0;
      return;
    }
    if (state === AlertState.ARMED) {
      // V11-4a — CONFIRM muon (TC-04c, v1.2 §2): dieu kien hinh thanh khi
      // nen con < minReactionSec thi khong co PRE, nhung neu van thoa +
      // on dinh luc dong nen thi CONFIRM ma khong can PRE truoc do.
      // Chua du on dinh luc dong nen thi reset lang, khong xac nhan.
      const elapsedSec = rt.metSinceMs !== null ? (nowMs - rt.metSinceMs) / 1000 : 0;
      if (met && elapsedSec >= rt.rule.stabilitySec && rt.metCount >= 3) {
        rt.machine.transition({ type: "stable" }); // ARMED -> PRE_ALERT
        rt.machine.transition({ type: "candleCloseMet" }); // -> CONFIRMED
        this.fire(rt, "CONFIRM", c, nowMs, price, kind, projected, 0, 0);
        rt.machine.transition({ type: "cooldownDone" });
        rt.cooldownLeft = rt.rule.cooldownBars;
        if (rt.cooldownLeft <= 0) {
          rt.machine.transition({ type: "cooldownDone" }); // COOLDOWN -> IDLE
        }
        rt.metSinceMs = null;
        rt.metCount = 0;
        return;
      }
      this.resetSilent(rt);
    }
    // IDLE: khong co gi de lam.
  }

  private fire(
    rt: RuleRuntime,
    stage: AlertEventStage,
    c: Candle,
    nowMs: number,
    price: number,
    kind: string | null,
    projected: boolean,
    remainingSec: number,
    effectiveLeadSec: number,
    note?: string,
  ): AlertEvent {
    const { rule } = rt;
    const kindLabel = kind === null ? "none" : (KIND_LABEL[kind] ?? kind);
    const event: AlertEvent = {
      id: `${rule.id}-${stage}-${c.ts}`,
      ruleId: rule.id,
      stage,
      // V11-4a §2 (D-52): engine chi phat canh bao dieu kien; event
      // quyet dinh (kind "decision") chi co o V11-4b (chua co producer).
      kind: "condition",
      barTs: c.ts,
      firedAt: nowMs,
      price,
      deliveredChannels: [],
      payload: {
        kind: kindLabel,
        projected,
        ...(stage === "PRE"
          ? {
              remainingSec: Math.round(remainingSec * 10) / 10,
              requestedLeadTimeSec: rule.leadTimeSec,
              effectiveLeadTimeSec: effectiveLeadSec,
            }
          : {}),
      },
    };
    const entry: AlertLogEntry = {
      ...event,
      symbol: rule.symbol,
      side: rule.side,
      timeframe: rule.timeframe,
      ...(note !== undefined ? { note } : {}),
    };
    this.alertLog.add(entry);
    // Cap nhat preEvent TRUOC khi emit bus de activeAlerts() dung ngay
    // trong luc handler cua listener chay.
    rt.preEvent = stage === "PRE" ? event : null;

    const busStage: AlertStage =
      stage === "PRE" ? "PRE" : stage === "CONFIRM" ? "CONFIRM" : "CANCEL";
    const busEvent =
      stage === "PRE" ? "alert:pre" : stage === "CONFIRM" ? "alert:confirm" : "alert:cancel";
    let busNote: string | undefined;
    if (stage === "CANCEL") {
      busNote = "Đã hủy";
    } else {
      busNote = kindLabel;
      if (stage === "PRE" && effectiveLeadSec > 0 && effectiveLeadSec < rule.leadTimeSec) {
        // V11-4a §1.5 (TC-07): dong cat lead — chi khi eff < requested.
        busNote += ` — Khung ${rule.timeframe} chỉ báo trước tối đa ${effectiveLeadSec} giây`;
      }
      if (projected) busNote += ` — ${PROJECTED_LOW_CONFIDENCE_LABEL}`;
    }
    const payload: AlertBusPayload = {
      ruleId: rule.id,
      symbol: rule.symbol,
      side: rule.side,
      stage: busStage,
      price,
      barTs: c.ts,
      ...(busNote !== undefined ? { note: busNote } : {}),
    };
    this.bus.emit(busEvent, payload);
    return event;
  }
}
