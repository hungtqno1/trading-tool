/**
 * Decision Service — V11-4b §4 + §6 (may trang thai + dieu phoi).
 *
 * Dieu phoi 1 lan chay (1 giay / 1 lan dong nen) cho 1 symbol + 1
 * khung vao lenh:
 *   ScoreCalculator -> Decision Gate -> may trang thai PRE/CONFIRM/
 *   CANCEL -> Trade Plan -> decision_events records.
 *
 * May trang thai (moi symbol|TF — candidate chi co toi da 1 phia
 * tai 1 thoi diem):
 *   NO_CANDIDATE -> CANDIDATE (candidate on dinh, chua PRE)
 *                -> PRE (da phat thong bao PRE, co Trade Plan tam)
 *                -> CONFIRMED (dong nen, R:R dat) / CANCELLED
 *   - Candidate CHI ton tai trong 1 nen: dong nen thi candidate bi
 *     tieu thu (CONFIRM/CANCEL) hoac roi (khong PRE thi im lang).
 *   - Toi da 1 PRE / nen / phia (preEmitted, reset theo nen).
 *   - PRE chi khi on dinh >= stabilitySec + nam trong cua so
 *     [dong-60s, dong-10s] (preMode "window"); "earliest" thi PRE
 *     ngay khi on dinh, khong kiem cua so.
 *   - Late CONFIRM (TC-04c): candidate hinh thanh khi con
 *     < minReactionSec (khong kip PRE) van CONFIRM o dong nen neu
 *     dat chuan — khong can PRE truoc.
 *   - R:R chi kiem o CONFIRM (D-62): PRE hien R:R that ke ca < 1,5.
 *   - Nen dong bi gap-filled (closeGapFilled): khong CONFIRM;
 *     PRE -> CANCEL GATE_DATA; khong PRE -> im lang, nen sau danh
 *     gia lai.
 *   - Nen moi ma khong qua lan dong nen (mat du lieu): candidate cu
 *     het hieu luc im lang (khong CONFIRM/CANCEL vi khong co gia dong).
 *
 * Service THUAN theo nghia: moi input duoc truyen vao (khong doc
 * Hub/store, khong Date.now — nowMs do driver truyen); trang thai
 * noi bo chi la candidate/confirmed cua tung slot. Service TRA VE
 * records + events — driver moi ghi DB / phat thong bao (tach rieng
 * de test duoc bang replay + dong ho gia).
 *
 * Records (TC-36 writer): 1 record moi lan chuyen trang thai
 * (PRE/CONFIRM/CANCEL) + 1 record moi nen dong (khi service chay o
 * nen dong do). reasons[0] = loai su kien (PRE/CONFIRM/CANCEL/CLOSE).
 * Diem trong record: diem da chan tran cua Gate khi Gate vuot cong 3,
 * neu khong thi diem tho tu ScoreCalculator (xac dinh — xem
 * decision-events-store.ts).
 */

import type { Regime } from "@goldpulse/regime";
import type { DecisionEventRecord, PlanHitEventRecord } from "@goldpulse/core";
import type { ContractSpec } from "@goldpulse/core";
import { planHitEventId } from "@goldpulse/core";
import { detectPlanHits, type PlanHit } from "./plan-hit-detector.js";
import { evaluateGate, type GateInput, type GateResult } from "./decision-gate.js";
import { buildTradePlan } from "./trade-plan.js";
import type { RiskAccountCheckResult } from "./risk-account.js";
import type { ScoreOutput } from "./score-calculator.js";
import type { Decision, DecisionResult, TradePlan } from "./types.js";
import type { StrategyConfig } from "./strategy-config.js";
import { decisionParamsOf, thresholdsOf } from "./strategy-config.js";

export type DecisionMachineState = "NO_CANDIDATE" | "CANDIDATE" | "PRE" | "CONFIRMED" | "CANCELLED";

export interface DecisionRunInput {
  symbol: string;
  timeframeMinutes: number;
  /** Dong ho gia — driver truyen Date.now() that; test truyen gia tri co dinh. */
  nowMs: number;
  /**
   * Moc dong cua nen ma lan chay nay thuoc ve. Lan dong nen: moc dong
   * cua nen vua dong. Lan tick: moc dong cua nen dang chay.
   */
  candleCloseTs: number;
  /** ms con lai toi khi nen hien tai dong (>= 0; = 0 o lan dong nen). */
  timeToCloseMs: number;
  /** true khi lan chay nay o dung luc dong nen (gia tri commit). */
  isCandleClose: boolean;
  /** Nen vua dong (OHLC) — chi co khi isCandleClose (TPO: phat hien
   * cham muc overlay); null o lan tick. ts la moc mo nen, ms. */
  closedCandle: { ts: number; high: number; low: number } | null;
  /** true khi nen vua dong la nen duoc va (gap-filled) — khong CONFIRM. */
  closeGapFilled: boolean;
  /** PRE: gia live; CONFIRM: gia dong. */
  price: number;
  /** Output cua ScoreCalculator cho lan chay nay. */
  scores: ScoreOutput;
  entryRegime: Regime;
  setupRegime: Regime;
  trendRegime: Regime;
  regimeConfidence: number | null;
  mtfConflict: boolean;
  marketOpen: boolean;
  providerDown: boolean;
  timeSyncOk: boolean;
  dataStale: boolean;
  gapUnpatched: boolean;
  risk: RiskAccountCheckResult | null;
  riskEnforce: boolean;
  spread: number | null;
  atr14: number | null;
  invalidation: number | null;
  /** Muc TP1: khang cu gan nhat phia tren (BUY) / ho tro gan nhat phia duoi (SELL). */
  nearestTarget: number | null;
  /** Spec hop dong da kiem tra dung duoc; null = SPEC_MISSING. */
  spec: ContractSpec | null;
  equity: number;
  /** % von rui ro moi lenh — driver lay tu RiskPolicy (paper 0,005 — D-2). */
  riskPct: number;
  config: StrategyConfig;
}

export interface DecisionEmittedEvent {
  kind: "PRE" | "CONFIRM" | "CANCEL";
  side: "BUY" | "SELL";
  /** Trade Plan kem theo (PRE/CONFIRM); CANCEL thi plan cua PRE bi huy (co the null). */
  plan: TradePlan | null;
  /** Ma huy (chi CANCEL): SCORE_DROP / GATE_DATA / MTF_CONFLICT / RR_FAILED / RISK_*. */
  code: string | null;
}

export interface DecisionRunOutput {
  result: DecisionResult;
  machineState: DecisionMachineState;
  /** Su kien driver can phat (thong bao) — rong khi khong co chuyen trang thai. */
  emitted: DecisionEmittedEvent[];
  /** Records driver can ghi vao decision_events. */
  records: DecisionEventRecord[];
  /** Su kien cham muc overlay ghi trong lan chay nay (TPO §3.3) —
   * driver ghi vao plan_hit_events. Rong khi khong co cham moi. */
  hitEvents: PlanHitEventRecord[];
  /** Trade Plan hien hanh (PRE hoac CONFIRM) — panel hien thi; null khi khong co. */
  plan: TradePlan | null;
}

interface CandidateState {
  side: "BUY" | "SELL";
  sinceTs: number;
  preEmitted: boolean;
  plan: TradePlan | null;
}

interface SlotState {
  candidate: CandidateState | null;
  confirmed: { side: "BUY" | "SELL"; plan: TradePlan } | null;
  currentCandleCloseTs: number | null;
  /**
   * Ke hoach overlay dang theo doi (TPO §4): ke hoach CONFIRM gan
   * nhat cua slot — TON TAI DOC LAP voi `confirmed` (confirmed xoa
   * khi het expiry de panel an plan; overlay van theo doi toi SL /
   * TP3 / CANCEL / CONFIRM moi — D-TPO-04). `hits` la cac su kien
   * cham da ghi cua ke hoach nay (ban sao bo nho — ban ben o DB).
   * hasTp3 = false voi ke hoach cu truoc TPO (tp3 NULL trong DB —
   * khong ve/khong cham TP3).
   */
  overlay: { plan: TradePlan; confirmTs: number; hits: PlanHit[]; hasTp3: boolean } | null;
}

type RecordKind = "PRE" | "CONFIRM" | "CANCEL" | "CLOSE";

function slotKey(symbol: string, timeframeMinutes: number): string {
  return `${symbol}|${timeframeMinutes}`;
}

export class DecisionService {
  private readonly slots = new Map<string, SlotState>();

  constructor(private config: StrategyConfig) {}

  updateConfig(config: StrategyConfig): void {
    this.config = config;
  }

  /** Trang thai may hien tai (phuc vu panel/test). */
  machineState(symbol: string, timeframeMinutes: number): DecisionMachineState {
    const slot = this.slots.get(slotKey(symbol, timeframeMinutes));
    if (slot === undefined) return "NO_CANDIDATE";
    if (slot.confirmed !== null) return "CONFIRMED";
    if (slot.candidate === null) return "NO_CANDIDATE";
    return slot.candidate.preEmitted ? "PRE" : "CANDIDATE";
  }

  /** Plan CONFIRM dang hieu luc (chua het han) — panel hien thi. */
  confirmedPlan(symbol: string, timeframeMinutes: number, nowMs: number): TradePlan | null {
    const slot = this.slots.get(slotKey(symbol, timeframeMinutes));
    if (slot?.confirmed === null || slot?.confirmed === undefined) return null;
    if (nowMs > slot.confirmed.plan.expiryTs) return null;
    return slot.confirmed.plan;
  }

  /**
   * Trang thai overlay cua slot (TPO §4) — ke hoach CONFIRM dang
   * theo doi + moc CONFIRM + cac su kien cham da ghi. null khi
   * khong co ke hoach nao dang ACTIVE. Engine doc de xay
   * PlanOverlayView (khong dung cho panel — panel dung
   * confirmedPlan, an plan sau expiry).
   */
  overlayState(
    symbol: string,
    timeframeMinutes: number,
  ): { plan: TradePlan; confirmTs: number; hits: PlanHit[]; hasTp3: boolean } | null {
    const slot = this.slots.get(slotKey(symbol, timeframeMinutes));
    if (slot?.overlay === null || slot?.overlay === undefined) return null;
    return {
      plan: slot.overlay.plan,
      confirmTs: slot.overlay.confirmTs,
      hits: [...slot.overlay.hits],
      hasTp3: slot.overlay.hasTp3,
    };
  }

  /**
   * Khoi phuc overlay khi khoi dong app (TPO §4.2): ke hoach CONFIRM
   * gan nhat chua co su kien SL/TP3 va chua bi CANCEL sau do (engine
   * suy ra tu decision_events + plan_hit_events truoc khi goi).
   * Ghi de overlay hien tai cua slot (neu co).
   */
  restoreOverlayPlan(
    symbol: string,
    timeframeMinutes: number,
    plan: TradePlan,
    confirmTs: number,
    hits: PlanHit[],
    hasTp3 = true,
  ): void {
    const key = slotKey(symbol, timeframeMinutes);
    let slot = this.slots.get(key);
    if (slot === undefined) {
      slot = { candidate: null, confirmed: null, currentCandleCloseTs: null, overlay: null };
      this.slots.set(key, slot);
    }
    slot.overlay = { plan, confirmTs, hits: [...hits], hasTp3 };
  }

  run(input: DecisionRunInput): DecisionRunOutput {
    const key = slotKey(input.symbol, input.timeframeMinutes);
    let slot = this.slots.get(key);
    if (slot === undefined) {
      slot = { candidate: null, confirmed: null, currentCandleCloseTs: null, overlay: null };
      this.slots.set(key, slot);
    }

    // Nen moi ma khong qua lan dong nen (mat du lieu): candidate cu het
    // hieu luc im lang.
    if (
      !input.isCandleClose &&
      slot.currentCandleCloseTs !== null &&
      input.candleCloseTs !== slot.currentCandleCloseTs
    ) {
      slot.candidate = null;
    }
    slot.currentCandleCloseTs = input.candleCloseTs;

    // Het han CONFIRM cu (qua expiry) thi xoa — panel khong hien plan cu.
    if (slot.confirmed !== null && input.nowMs > slot.confirmed.plan.expiryTs) {
      slot.confirmed = null;
    }

    const params = decisionParamsOf(this.config);
    const thresholds = thresholdsOf(this.config);
    const gateInput: GateInput = {
      buyScore: input.scores.insufficientData ? null : input.scores.buyScore,
      sellScore: input.scores.insufficientData ? null : input.scores.sellScore,
      insufficientData: input.scores.insufficientData,
      insufficientReason: input.scores.insufficientReason,
      structureBuy: input.scores.structureBuy,
      structureSell: input.scores.structureSell,
      entryRegime: input.entryRegime,
      setupRegime: input.setupRegime,
      trendRegime: input.trendRegime,
      mtfConflict: input.mtfConflict,
      heldSide: slot.candidate?.side ?? null,
      buyMin: thresholds.buyMin,
      sellMin: thresholds.sellMin,
      minDiff: thresholds.minDiff,
      params,
      marketOpen: input.marketOpen,
      providerDown: input.providerDown,
      timeSyncOk: input.timeSyncOk,
      dataStale: input.dataStale,
      gapUnpatched: input.gapUnpatched,
      risk: input.risk,
      riskEnforce: input.riskEnforce,
      spread: input.spread,
      atr14: input.atr14,
      invalidation: input.invalidation,
    };
    const gate = evaluateGate(gateInput);

    const timeframeLabel = `M${input.timeframeMinutes}`;
    const recordScores = {
      buy: gate.buyScore ?? input.scores.buyScore,
      sell: gate.sellScore ?? input.scores.sellScore,
    };
    const makeRecord = (
      ts: number,
      kind: RecordKind,
      decision: Decision,
      reasons: string[],
    ): DecisionEventRecord => ({
      id: `${input.symbol}|${timeframeLabel}|${ts}|${kind}`,
      symbol: input.symbol,
      timeframe: timeframeLabel,
      ts,
      decision,
      buyScore: recordScores.buy,
      sellScore: recordScores.sell,
      regime: input.entryRegime,
      reasons: [kind, ...reasons],
      strategyVersion: this.config.version,
      dataSnapshotId: null,
    });

    if (input.isCandleClose) {
      return this.runClose(input, slot, gate, thresholds.rrMin, makeRecord);
    }
    return this.runTick(input, slot, gate, params, makeRecord);
  }

  /**
   * Phat hien cham muc overlay tren nen vua dong (TPO §3/§4.3).
   * Goi DUY NHAT o dau runClose (truoc moi chuyen trang thai) — nen
   * dong co the vua cham TP/SL vua la nen CONFIRM/CANCEL: ghi hit
   * truoc, roi moi ap dung chuyen trang thai (ke hoach cham TP1
   * truoc khi huy van tinh TP1 — §6.2).
   * - Khong goi khi nen gap-filled (OHLC la du lieu va — khong phat
   *   hien cham tren nen tong hop).
   * - Moi muc chi ghi 1 lan (cham dau tien): hit da co trong
   *   slot.overlay.hits thi bo qua (chay lai cung nen khong tao trung).
   * - SL hoac TP3 cham -> overlay ket thuc (xoa sau khi ghi hit).
   */
  private detectOverlayHits(input: DecisionRunInput, slot: SlotState): PlanHitEventRecord[] {
    const overlay = slot.overlay;
    if (overlay === null) return [];
    const candle = input.closedCandle;
    if (candle === null || input.closeGapFilled) return [];
    const timeframeLabel = `M${input.timeframeMinutes}`;
    const hits = detectPlanHits(
      overlay.hasTp3 ? overlay.plan : { ...overlay.plan, tp3: null },
      candle,
    );
    const records: PlanHitEventRecord[] = [];
    for (const hit of hits) {
      if (overlay.hits.some((h) => h.level === hit.level)) continue;
      overlay.hits.push(hit);
      records.push({
        id: planHitEventId(overlay.plan.id, hit.level),
        planId: overlay.plan.id,
        decisionId: overlay.plan.decisionId,
        symbol: input.symbol,
        timeframe: timeframeLabel,
        level: hit.level,
        hitCandleTs: hit.hitCandleTs,
        hitPrice: hit.hitPrice,
        ambiguous: hit.ambiguous,
        createdAt: input.nowMs,
      });
    }
    // SL hoac TP3 cham -> overlay ket thuc (TP1/TP2 cham thi van theo doi).
    if (hits.some((h) => h.level === "SL" || h.level === "TP3")) {
      slot.overlay = null;
    }
    return records;
  }

  /**
   * CANCEL (TPO §4.2/§4.3): xoa overlay dang ACTIVE. Ghi chu ve
   * phia: record CANCEL khong luu phia cua ke hoach bi huy nen
   * khong phan biet duoc CANCEL cung phia hay khac phia — xoa overlay
   * khi bat ky CANCEL nao phat ra sau CONFIRM (xem ADR-0056). Nguoc
   * lai, hit TP1/SL da ghi truoc do van giu nguyen (§6.2).
   */
  private clearOverlayOnCancel(slot: SlotState): void {
    slot.overlay = null;
  }

  private runTick(
    input: DecisionRunInput,
    slot: SlotState,
    gate: GateResult,
    params: ReturnType<typeof decisionParamsOf>,
    makeRecord: (
      ts: number,
      kind: RecordKind,
      decision: Decision,
      reasons: string[],
    ) => DecisionEventRecord,
  ): DecisionRunOutput {
    const emitted: DecisionEmittedEvent[] = [];
    const records: DecisionEventRecord[] = [];
    const currentPlan = (): TradePlan | null =>
      slot.candidate?.plan ?? this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs);

    if (gate.decision === "BUY" || gate.decision === "SELL") {
      const side = gate.decision;
      if (slot.candidate === null) {
        slot.candidate = { side, sinceTs: input.nowMs, preEmitted: false, plan: null };
      } else if (slot.candidate.side !== side) {
        // Doi phia: PRE cu (neu co) bi huy.
        if (slot.candidate.preEmitted) {
          const code = gate.code ?? "SCORE_DROP";
          emitted.push({
            kind: "CANCEL",
            side: slot.candidate.side,
            plan: slot.candidate.plan,
            code,
          });
          records.push(makeRecord(input.nowMs, "CANCEL", "WAIT", [code]));
          // TPO §4.2: CANCEL xoa overlay dang ACTIVE.
          this.clearOverlayOnCancel(slot);
        }
        slot.candidate = { side, sinceTs: input.nowMs, preEmitted: false, plan: null };
      }
      const cand = slot.candidate;
      const stable = input.nowMs - cand.sinceTs >= params.stabilitySec * 1000;
      const inWindow =
        params.preMode === "earliest"
          ? true
          : input.timeToCloseMs <= params.leadTimeSec * 1000 &&
            input.timeToCloseMs >= params.minReactionSec * 1000;
      if (stable && inWindow && !cand.preEmitted) {
        const plan = this.buildPlan(
          input,
          side,
          input.price,
          input.candleCloseTs + input.timeframeMinutes * 60_000,
          `pre-${input.symbol}-${input.candleCloseTs}-${side}`,
        );
        if (plan !== null) {
          cand.preEmitted = true;
          cand.plan = plan;
          emitted.push({ kind: "PRE", side, plan, code: null });
          records.push(makeRecord(input.nowMs, "PRE", side, gate.reasons));
        }
      }
      return {
        result: this.toResult(input, gate),
        machineState: this.machineState(input.symbol, input.timeframeMinutes),
        emitted,
        records,
        hitEvents: [],
        plan: currentPlan(),
      };
    }

    // Gate khong con candidate: PRE (neu co) bi huy, candidate roi.
    if (slot.candidate?.preEmitted === true) {
      const code = gate.code ?? "SCORE_DROP";
      emitted.push({ kind: "CANCEL", side: slot.candidate.side, plan: slot.candidate.plan, code });
      records.push(makeRecord(input.nowMs, "CANCEL", gate.decision, [code]));
      slot.candidate = null;
      // TPO §4.2: CANCEL xoa overlay dang ACTIVE.
      this.clearOverlayOnCancel(slot);
      return {
        result: this.toResult(input, gate, code),
        machineState: "CANCELLED",
        emitted,
        records,
        hitEvents: [],
        plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
      };
    }
    slot.candidate = null;
    return {
      result: this.toResult(input, gate),
      machineState: this.machineState(input.symbol, input.timeframeMinutes),
      emitted,
      records,
      hitEvents: [],
      plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
    };
  }

  private runClose(
    input: DecisionRunInput,
    slot: SlotState,
    gate: GateResult,
    rrMin: number,
    makeRecord: (
      ts: number,
      kind: RecordKind,
      decision: Decision,
      reasons: string[],
    ) => DecisionEventRecord,
  ): DecisionRunOutput {
    const emitted: DecisionEmittedEvent[] = [];
    const records: DecisionEventRecord[] = [];
    const closingTs = input.candleCloseTs;
    const expiryTs = closingTs + input.timeframeMinutes * 60_000;
    const hadPre = slot.candidate?.preEmitted === true;
    const preSide = slot.candidate?.side ?? null;
    const prePlan = slot.candidate?.plan ?? null;
    slot.candidate = null;

    // TPO §4.3: phat hien cham muc overlay tren nen vua dong TRUOC
    // moi chuyen trang thai (hit ghi truoc, chuyen trang thai sau).
    const hitEvents = this.detectOverlayHits(input, slot);

    const cancelPre = (code: string): DecisionRunOutput => {
      if (hadPre && preSide !== null) {
        emitted.push({ kind: "CANCEL", side: preSide, plan: prePlan, code });
        records.push(makeRecord(closingTs, "CANCEL", "NO_TRADE", [code]));
        // TPO §4.2: CANCEL xoa overlay dang ACTIVE.
        this.clearOverlayOnCancel(slot);
        return {
          result: this.toResult(input, gate, code, "NO_TRADE"),
          machineState: "CANCELLED",
          emitted,
          records,
          hitEvents,
          plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
        };
      }
      records.push(makeRecord(closingTs, "CLOSE", "NO_TRADE", [code]));
      return {
        result: this.toResult(input, gate, code, "NO_TRADE"),
        machineState: "NO_CANDIDATE",
        emitted,
        records,
        hitEvents,
        plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
      };
    };

    // Nen gap-filled: khong CONFIRM.
    if (input.closeGapFilled) {
      return cancelPre("GATE_DATA");
    }

    // Gate van dat o dong nen -> xet CONFIRM.
    if (gate.decision === "BUY" || gate.decision === "SELL") {
      const side = gate.decision;
      const plan = this.buildPlan(
        input,
        side,
        input.price,
        expiryTs,
        `dec-${input.symbol}-${closingTs}-${side}`,
      );
      if (plan === null) {
        // Khong lap duoc plan (atr14 null): nhu GATE_DATA.
        return cancelPre("GATE_DATA");
      }
      // R:R chi kiem o CONFIRM (D-62).
      if (plan.rr < rrMin) {
        return cancelPre("RR_FAILED");
      }
      slot.confirmed = { side, plan };
      // TPO §4.1: CONFIRM moi thay overlay cu (ke hoach cu xu ly nhu
      // CANCEL ve mat thong ke — §6.2). Plan moi luon co tp3.
      slot.overlay = { plan, confirmTs: closingTs, hits: [], hasTp3: true };
      emitted.push({ kind: "CONFIRM", side, plan, code: null });
      records.push(makeRecord(closingTs, "CONFIRM", side, gate.reasons));
      return {
        result: this.toResult(input, gate),
        machineState: "CONFIRMED",
        emitted,
        records,
        hitEvents,
        plan,
      };
    }

    // Gate khong dat o dong nen: PRE (neu co) bi huy.
    if (hadPre && preSide !== null) {
      const code = gate.code ?? "SCORE_DROP";
      emitted.push({ kind: "CANCEL", side: preSide, plan: prePlan, code });
      records.push(makeRecord(closingTs, "CANCEL", gate.decision, [code]));
      // TPO §4.2: CANCEL xoa overlay dang ACTIVE.
      this.clearOverlayOnCancel(slot);
      return {
        result: this.toResult(input, gate, code),
        machineState: "CANCELLED",
        emitted,
        records,
        hitEvents,
        plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
      };
    }
    records.push(makeRecord(closingTs, "CLOSE", gate.decision, gate.reasons));
    return {
      result: this.toResult(input, gate),
      machineState: "NO_CANDIDATE",
      emitted,
      records,
      hitEvents,
      plan: this.confirmedPlan(input.symbol, input.timeframeMinutes, input.nowMs),
    };
  }

  private buildPlan(
    input: DecisionRunInput,
    side: "BUY" | "SELL",
    entry: number,
    expiryTs: number,
    decisionId: string,
  ): TradePlan | null {
    return buildTradePlan({
      decisionId,
      side,
      entry,
      atr14: input.atr14,
      invalidation: input.invalidation,
      nearestTarget: input.nearestTarget,
      expiryTs,
      spread: input.spread,
      slippage: 0,
      spec: input.spec,
      equity: input.equity,
      riskPct: input.riskPct,
      strategyVersion: this.config.version,
    });
  }

  private toResult(
    input: DecisionRunInput,
    gate: GateResult,
    codeOverride?: string | null,
    decisionOverride?: Decision,
  ): DecisionResult {
    const showScores = gate.buyScore !== null && gate.sellScore !== null;
    return {
      decision: decisionOverride ?? gate.decision,
      candidateSide: decisionOverride !== undefined ? null : gate.candidateSide,
      buyScore: gate.buyScore,
      sellScore: gate.sellScore,
      breakdownBuy: showScores ? input.scores.breakdownBuy : null,
      breakdownSell: showScores ? input.scores.breakdownSell : null,
      applicableGroups: input.scores.applicableGroups,
      regime: input.entryRegime,
      regimeConfidence: input.regimeConfidence,
      reasons: gate.reasons,
      code: codeOverride ?? gate.code,
      spreadSkipped: gate.spreadSkipped,
      invalidation: input.invalidation,
    };
  }
}
