/**
 * Execution zustand store — GD8 S2.
 *
 * Nhan snapshot tu ExecutionService (engine truyen onSnapshot -> applySnapshot)
 * va goi lai service qua cac action. Store nay KHONG tu tinh toan lot/risk —
 * moi logic nam o service/packages. Components chi doc state + goi action.
 */
import { create } from "zustand";
import {
  computeJournalStats,
  type ExecutionIntent,
  type JournalStats,
  type JournalTrade,
  type Position,
} from "@goldpulse/execution";
import type { KillSwitchState, RiskPolicy, TradingMode } from "@goldpulse/risk";
import type {
  ConfirmOutcome,
  ExecutionService,
  ExecutionSnapshot,
  PaperAccount,
  PendingConfirmView,
} from "./execution-service.js";

export interface DailyLossView {
  used: number;
  limit: number;
  dayKey: string | null;
}

interface ExecutionState {
  intents: ExecutionIntent[];
  positions: Position[];
  journalTrades: JournalTrade[];
  statsPaper: JournalStats;
  statsLive: JournalStats;
  killSwitchOn: boolean;
  killSwitch: KillSwitchState | null;
  policies: Record<TradingMode, RiskPolicy> | null;
  paperAccount: PaperAccount;
  dailyLossPaper: DailyLossView;
  pendingConfirm: PendingConfirmView | null;
  /** S3 PR C: mode giao dich hien tai + account live (TopBar badge). */
  mode: TradingMode;
  liveAccount: { login: number; server: string } | null;
  /** Service goi khi co snapshot moi (engine truyen onSnapshot). */
  applySnapshot: (snap: ExecutionSnapshot) => void;
  /** Xac nhan lenh dang cho (hop xac nhan). Tra ket qua de dialog hien loi. */
  confirmPending: (manual?: {
    stopLoss: number;
    takeProfit?: number | null;
  }) => Promise<ConfirmOutcome>;
  cancelPending: () => void;
  enableKillSwitch: () => void;
  disableKillSwitch: (accountChecked: boolean) => { ok: boolean; reason?: string };
  savePolicy: (policy: RiskPolicy, actor?: string) => { ok: boolean; errors: string[] };
  setPaperAccount: (equity: number, balance?: number) => { ok: boolean; reason?: string };
}

/** Service hien tai (engine bind sau khi khoi tao). */
let boundService: ExecutionService | null = null;

export function bindExecutionService(service: ExecutionService | null): void {
  boundService = service;
}

export function getExecutionService(): ExecutionService | null {
  return boundService;
}

const EMPTY_STATS: JournalStats = computeJournalStats([]);

export const useExecutionStore = create<ExecutionState>()((set, get) => ({
  intents: [],
  positions: [],
  journalTrades: [],
  statsPaper: EMPTY_STATS,
  statsLive: EMPTY_STATS,
  killSwitchOn: false,
  killSwitch: null,
  policies: null,
  paperAccount: { equity: 10_000, balance: 10_000 },
  dailyLossPaper: { used: 0, limit: 200, dayKey: null },
  pendingConfirm: null,
  mode: "PAPER",
  liveAccount: null,

  applySnapshot: (snap) => {
    set({
      intents: snap.intents,
      positions: snap.positions,
      journalTrades: snap.journalTrades,
      statsPaper: snap.statsPaper,
      statsLive: snap.statsLive,
      killSwitchOn: snap.killSwitchOn,
      killSwitch: snap.killSwitch,
      policies: snap.policies,
      paperAccount: snap.paperAccount,
      dailyLossPaper: snap.dailyLossPaper,
      pendingConfirm: snap.pendingConfirm,
      mode: snap.mode,
      liveAccount: snap.liveAccount,
    });
  },

  confirmPending: async (manual) => {
    const service = boundService;
    const pending = get().pendingConfirm;
    if (service === null || pending === null) {
      return { ok: false, reason: "Không có lệnh nào đang chờ xác nhận" };
    }
    return service.confirmIntent(pending.intent.id, manual);
  },

  cancelPending: () => {
    const service = boundService;
    const pending = get().pendingConfirm;
    if (service === null || pending === null) return;
    service.cancelIntent(pending.intent.id);
  },

  enableKillSwitch: () => {
    boundService?.enableKillSwitch("user");
  },

  disableKillSwitch: (accountChecked) => {
    const service = boundService;
    if (service === null) return { ok: false, reason: "Execution chưa khởi động" };
    return service.disableKillSwitch(accountChecked, "user");
  },

  savePolicy: (policy, actor = "user") => {
    const service = boundService;
    if (service === null) return { ok: false, errors: ["Execution chưa khởi động"] };
    return service.savePolicy(policy, actor);
  },

  setPaperAccount: (equity, balance) => {
    const service = boundService;
    if (service === null) return { ok: false, reason: "Execution chưa khởi động" };
    return service.setPaperAccount(equity, balance);
  },
}));

/** Export CSV cho Journal tab: LUON co cot is_paper (R3 §6.4). */
export function journalTradesToCsv(trades: JournalTrade[]): string {
  const header = [
    "id",
    "client_order_id",
    "ticket",
    "symbol",
    "side",
    "entry_ts",
    "exit_ts",
    "entry_price",
    "exit_price",
    "volume",
    "pnl",
    "pnl_r",
    "fees",
    "sl",
    "tp",
    "is_paper",
    "is_admin_test",
    "rule_id",
    // V11-3b (D-37): cot note o CUOI de giu nguyen chi so cac cot cu (test dung index 15 = is_paper).
    "note",
    // V11-5 §8.2–§8.3 (buoc 9): them o CUOI de khong doi chi so cot cu.
    "decision_id",
    "followed_plan",
  ].join(",");
  const rows = trades.map((t) =>
    [
      t.id,
      t.clientOrderId ?? "",
      t.ticket ?? "",
      t.symbol,
      t.side,
      t.entryTs,
      t.exitTs ?? "",
      t.entryPrice,
      t.exitPrice ?? "",
      t.volume,
      t.pnl ?? "",
      t.pnlR ?? "",
      t.fees,
      t.sl ?? "",
      t.tp ?? "",
      t.isPaper ? "1" : "0",
      t.isAdminTest ? "1" : "0",
      t.ruleId ?? "",
      t.note ?? "",
      t.decisionId ?? "",
      t.followedPlan === null || t.followedPlan === undefined ? "" : t.followedPlan ? "1" : "0",
    ].join(","),
  );
  return [header, ...rows].join("\n");
}
