/**
 * MT5 Live zustand store — S3 PR C (buoc 6, ADR-0052 §5).
 *
 * Nhan trang thai tu Mt5LiveService (engine truyen onSnapshot) va goi
 * lai service qua cac action. Store nay KHONG tu tinh toan unlock/mode
 * — moi logic nam o Mt5LiveService. Components chi doc state + goi action.
 */
import { create } from "zustand";
import type { TradingMode } from "@goldpulse/risk";
import type {
  Mt5ChecklistItem,
  Mt5LiveService,
  Mt5LiveStatus,
  Mt5UnlockState,
} from "./mt5-live.js";

export interface Mt5LiveState {
  status: Mt5LiveStatus;
  /** Unlock state cua account live hien tai (null = chua co account). */
  unlock: Mt5UnlockState | null;
  checklist: Mt5ChecklistItem[];
  /** Service goi khi co thay doi (engine truyen onSnapshot). */
  applyStatus: (
    status: Mt5LiveStatus,
    unlock: Mt5UnlockState | null,
    checklist: Mt5ChecklistItem[],
  ) => void;
  setMode: (
    mode: TradingMode,
    confirmedRealMoney?: boolean,
  ) => Promise<{ ok: boolean; reason?: string }>;
  setLiveToggle: (accountId: string, on: boolean) => { ok: boolean; reason?: string };
  acceptDisclaimer: (accountId: string) => void;
  startServer: () => Promise<{ port: number }>;
  stopServer: () => Promise<void>;
  exportEa: () => Promise<string | null>;
}

/** Service hien tai (engine bind sau khi khoi tao). */
let boundService: Mt5LiveService | null = null;

export function bindMt5LiveService(service: Mt5LiveService | null): void {
  boundService = service;
}

export function getMt5LiveService(): Mt5LiveService | null {
  return boundService;
}

const EMPTY_STATUS: Mt5LiveStatus = {
  mode: "PAPER",
  liveAccount: null,
  eaConnected: false,
  serverStarted: false,
  lastStatus: null,
};

export const useMt5LiveStore = create<Mt5LiveState>()((set) => ({
  status: EMPTY_STATUS,
  unlock: null,
  checklist: [],

  applyStatus: (status, unlock, checklist) => {
    set({ status, unlock, checklist });
  },

  setMode: async (mode, confirmedRealMoney) => {
    const service = boundService;
    if (service === null) return { ok: false, reason: "MT5 chưa khởi động" };
    return service.setMode(mode, { confirmedRealMoney });
  },

  setLiveToggle: (accountId, on) => {
    const service = boundService;
    if (service === null) return { ok: false, reason: "MT5 chưa khởi động" };
    return service.setLiveToggle(accountId, on);
  },

  acceptDisclaimer: (accountId) => {
    boundService?.acceptDisclaimer(accountId);
  },

  startServer: async () => {
    const service = boundService;
    if (service === null) throw new Error("MT5 chưa khởi động");
    return service.startServer();
  },

  stopServer: async () => {
    const service = boundService;
    if (service === null) throw new Error("MT5 chưa khởi động");
    return service.stopServer();
  },

  exportEa: async () => {
    const service = boundService;
    if (service === null) return null;
    return service.exportEa();
  },
}));
