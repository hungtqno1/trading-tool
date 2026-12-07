/**
 * Mt5LiveService — dich vu live MT5 (S3 PR C, buoc 6, ADR-0052 §5).
 *
 * So huu ket noi EA (qua port + LocalTransport), tai khoan MT5 (HELLO),
 * wizard mo khoa live 5 buoc, mode switch Paper/Live, checklist §5.3.
 *
 * KHONG dat lenh truc tiep — chi cung cap LiveOrderContext cho
 * ExecutionService (noi dat lenh duy nhat, qua ConfirmOrderDialog).
 * Live unlock S3 CHI tai khoan demo — tai khoan that (is_demo=0) bi
 * chan cung o setLiveToggle + isUnlocked. Nguon is_demo duy nhat la
 * tradeMode tho tu EA (HELLO + GET_ACCOUNT, delta is_demo R3 07/12,
 * ADR-0052 §5.1): isDemo = (tradeMode === 0 || tradeMode === 1);
 * NULL = chua biet = chan mo khoa (fail-closed).
 */

import type { ContractSpecStore, DiagnosticEventKind } from "@goldpulse/core";
import type { ExecutionStore } from "@goldpulse/execution";
import type { TradingMode } from "@goldpulse/risk";
import { LocalTransport } from "@goldpulse/providers/src/mt5/local-transport.js";
import type { Mt5ServerPort } from "@goldpulse/providers/src/mt5/local-transport.js";
import { parseMt5Line } from "@goldpulse/providers/src/mt5/protocol.js";
import { parseMt5TradeMode, tradeModeToIsDemo } from "@goldpulse/providers/src/mt5/trade-mode.js";
import type { LiveOrderContext } from "./execution-service.js";
import type { Mt5StatusPayload } from "./mt5-port.js";
import { MT5_SETTING_LIVE_ACCOUNT, MT5_SETTING_MODE, mt5AccountId } from "./mt5-store.js";
import type { Mt5AccountRow, Mt5Store } from "./mt5-store.js";
import { Mt5SymbolMap, MT5_MAPPABLE_SYMBOLS } from "./mt5-symbol-map.js";

/** So lenh Paper FILLED toi thieu truoc khi mo khoa live (§5 buoc 1). */
export const MT5_MIN_PAPER_FILLED = 5;

/** Phien ban tuyen bo rui ro hien tai (R5 duyet nguyen van, 2026-12-07). */
export const MT5_DISCLAIMER_VERSION = "1.0";

/** Timeout heartbeat EA (§1.5): >15s khong co dong nao -> coi nhu mat. */
export const MT5_HEARTBEAT_TIMEOUT_MS = 15_000;

/** Port mac dinh cua Rust TCP server (§1). */
export const MT5_DEFAULT_PORT = 17342;

export interface Mt5LiveServiceDeps {
  port: Mt5ServerPort;
  transport: LocalTransport;
  store: Mt5Store;
  executionStore: ExecutionStore;
  specStore: ContractSpecStore;
  symbolMap: Mt5SymbolMap;
  nowMs?: () => number;
  logDiagnostic?: (kind: DiagnosticEventKind, detail: Record<string, unknown>) => void;
  logRiskEvent?: (kind: string, detail: Record<string, unknown>, actor: string) => void;
  invokeTauri?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  isKillSwitchOn?: () => boolean;
  /**
   * Vai tro phien hien tai (GD7: Admin la cong tac local cua chu may,
   * doc qua loadSessionState — giong getSession cua ExecutionService).
   * Dung de ghi unlockedBy 'admin' thay vi 'user' khi admin mo khoa.
   * Thieu -> mac dinh 'user' (test / chay khong co session).
   */
  getSessionRole?: () => "admin" | "user";
  /** Goi khi trang thai live thay doi (UI doc lai snapshot). */
  onSnapshot?: () => void;
}

export interface Mt5UnlockState {
  accountId: string;
  /** Buoc 1: so lenh Paper FILLED (can >= 5). */
  paperFilled: number;
  paperFilledRequired: number;
  /** Buoc 2a: EA dang noi (HELLO + heartbeat). */
  eaConnected: boolean;
  /** Buoc 2b: co >= 1 symbol da map + spec con han. */
  hasMappedSpec: boolean;
  /** Buoc 3: da doc + tick tuyen bo rui ro. */
  disclaimerAccepted: boolean;
  disclaimerVersion: string | null;
  /** Buoc 4: toggle "Cho phep giao dich live" dang bat. */
  liveToggle: boolean;
  /** Buoc 5: tai khoan demo (S3 chi demo). */
  isDemo: boolean;
  /** So nguyen tho ACCOUNT_TRADE_MODE (0/1/2) — NULL = chua biet. */
  tradeMode: number | null;
  /** Tong: du dieu kien mo khoa live. */
  unlocked: boolean;
}

export interface Mt5ChecklistItem {
  id: string;
  ok: boolean;
  /** Khoa i18n cho hanh dong khac phuc (UI hien nut khi !ok). */
  actionKey: string;
}

export interface Mt5LiveStatus {
  mode: TradingMode;
  liveAccount: { login: number; server: string; tradeMode: number | null } | null;
  eaConnected: boolean;
  serverStarted: boolean;
  lastStatus: Mt5StatusPayload | null;
}

/** Ket qua doi mode / bat toggle: ok hoac ly do chan (hien cho user). */
export type Mt5ActionResult = { ok: true } | { ok: false; reason: string };

function randomTokenHex(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class Mt5LiveService {
  private readonly deps: Mt5LiveServiceDeps;
  private readonly nowMs: () => number;
  private eaConnected = false;
  private lastStatus: Mt5StatusPayload | null = null;
  private lastHelloAtMs: number | null = null;
  private liveAccountRow: Mt5AccountRow | null = null;
  private accountEquity: number | null = null;
  private accountLeverage: number | null = null;
  /** Currency cua account tu GET_ACCOUNT (O-b: thay "USD" hard-code). */
  private accountCurrency: string | null = null;
  private serverStarted = false;
  private started = false;

  constructor(deps: Mt5LiveServiceDeps) {
    this.deps = deps;
    this.nowMs = deps.nowMs ?? (() => Date.now());
  }

  /** Dang ky nhan dong + status tu port (goi 1 lan khi khoi dong engine). */
  start(): void {
    if (this.started) return;
    this.started = true;
    this.deps.port.onLine((line) => this.onPortLine(line));
    const portWithStatus = this.deps.port as Mt5ServerPort & {
      onStatus?: (cb: (status: Mt5StatusPayload) => void) => () => void;
    };
    if (typeof portWithStatus.onStatus === "function") {
      portWithStatus.onStatus((status) => this.onPortStatus(status));
    }
    // Khoi phuc mode + account da luu (MT5-12: ton tai qua restart).
    const savedAccount = this.deps.store.getSetting(MT5_SETTING_LIVE_ACCOUNT);
    if (savedAccount !== null) {
      try {
        const parsed: unknown = JSON.parse(savedAccount);
        if (
          typeof parsed === "object" &&
          parsed !== null &&
          typeof (parsed as { login?: unknown }).login === "number" &&
          typeof (parsed as { server?: unknown }).server === "string"
        ) {
          const login = (parsed as { login: number }).login;
          const server = (parsed as { server: string }).server;
          this.liveAccountRow = this.deps.store.getAccount(mt5AccountId(login, server));
        }
      } catch {
        // Setting hong -> bo qua, dung Paper.
      }
    }
  }

  // ---------------------------------------------------------------- mode

  getMode(): TradingMode {
    return this.deps.store.getSetting(MT5_SETTING_MODE) === "LIVE" ? "LIVE" : "PAPER";
  }

  getLiveAccount(): { login: number; server: string; tradeMode: number | null } | null {
    if (this.liveAccountRow === null) return null;
    return {
      login: this.liveAccountRow.login,
      server: this.liveAccountRow.server,
      tradeMode: this.liveAccountRow.tradeMode,
    };
  }

  getStatus(): Mt5LiveStatus {
    return {
      mode: this.getMode(),
      liveAccount: this.getLiveAccount(),
      eaConnected: this.eaConnected,
      serverStarted: this.serverStarted,
      lastStatus: this.lastStatus === null ? null : { ...this.lastStatus },
    };
  }

  /**
   * Doi mode Paper <-> Live (§5.2).
   * Paper -> Live: can xac nhan rieng (confirmedRealMoney = checkbox
   * "Toi hieu day la tien that") + da mo khoa + EA noi + kill switch
   * tat + MT5-23 (LIVE policy da duoc Save 1 lan). Live -> Paper:
   * ngay lap tuc, vi the khong dong.
   */
  async setMode(
    mode: TradingMode,
    opts: { confirmedRealMoney?: boolean } = {},
  ): Promise<Mt5ActionResult> {
    const now = this.nowMs();
    if (mode === this.getMode()) return { ok: true };
    if (mode === "PAPER") {
      this.deps.store.setSetting(MT5_SETTING_MODE, "PAPER");
      this.deps.executionStore.logRiskEvent(
        "MODE_SWITCH",
        JSON.stringify({ from: "LIVE", to: "PAPER", atMs: now }),
        "user",
      );
      this.deps.onSnapshot?.();
      return { ok: true };
    }
    // Paper -> Live.
    if (opts.confirmedRealMoney !== true) {
      return { ok: false, reason: "Bạn phải tick xác nhận “Tôi hiểu đây là tiền thật”." };
    }
    const account = this.liveAccountRow;
    if (account === null) {
      return { ok: false, reason: "Chưa chọn tài khoản MT5 live (chưa có EA kết nối)." };
    }
    const accountId = mt5AccountId(account.login, account.server);
    const unlock = this.getUnlockState(accountId);
    if (!unlock.unlocked) {
      return {
        ok: false,
        reason: "Tài khoản chưa mở khóa live — hoàn thành 5 bước mở khóa trước.",
      };
    }
    if (this.deps.isKillSwitchOn?.() === true) {
      return {
        ok: false,
        reason: "Kill switch đang BẬT — tắt kill switch trước khi chuyển sang Live.",
      };
    }
    const livePolicy = this.deps.executionStore.getRiskPolicy("LIVE");
    if (livePolicy.userSavedAt == null) {
      return {
        ok: false,
        reason: "Chưa lưu Risk Settings cho tab LIVE — mở Settings → Risk → Save một lần trước.",
      };
    }
    this.deps.store.setSetting(MT5_SETTING_MODE, "LIVE");
    this.deps.store.setSetting(
      MT5_SETTING_LIVE_ACCOUNT,
      JSON.stringify({ login: account.login, server: account.server }),
    );
    this.deps.executionStore.logRiskEvent(
      "MODE_SWITCH",
      JSON.stringify({ from: "PAPER", to: "LIVE", accountId, atMs: now }),
      "user",
    );
    // Lay so du that ngay khi vao Live (equity dung cho RiskGate).
    await this.refreshAccount().catch(() => undefined);
    this.deps.onSnapshot?.();
    return { ok: true };
  }

  // ------------------------------------------------------------- unlock

  /** Dem lenh Paper FILLED tu execution_intents (§5 buoc 1). */
  countPaperFilled(): number {
    return this.deps.executionStore.listIntents({ mode: "PAPER", state: "FILLED" }).length;
  }

  getUnlockState(accountId: string): Mt5UnlockState {
    const account = this.deps.store.getAccount(accountId);
    const paperFilled = this.countPaperFilled();
    const row = this.deps.store.getUnlock(accountId);
    const disclaimerAccepted =
      row !== null && row.disclaimerAt > 0 && row.disclaimerVersion === MT5_DISCLAIMER_VERSION;
    const liveToggle = row !== null && row.revokedAt === null && row.unlockedAt > 0;
    const hasMappedSpec = this.deps.symbolMap
      .listMaps(accountId)
      .some(
        (m) => this.deps.symbolMap.getSpec(m.goldpulseSymbol, accountId, this.nowMs()) !== null,
      );
    const isDemo = account?.isDemo === true;
    const unlocked =
      paperFilled >= MT5_MIN_PAPER_FILLED &&
      this.eaConnected &&
      hasMappedSpec &&
      disclaimerAccepted &&
      liveToggle &&
      isDemo;
    return {
      accountId,
      paperFilled,
      paperFilledRequired: MT5_MIN_PAPER_FILLED,
      eaConnected: this.eaConnected,
      hasMappedSpec,
      disclaimerAccepted,
      disclaimerVersion: row?.disclaimerVersion ?? null,
      liveToggle,
      isDemo,
      tradeMode: account?.tradeMode ?? null,
      unlocked,
    };
  }

  /** Vai tro cua nguoi dang thao tac (O-d): 'admin' khi phien Admin dang bat, 'user' neu khong. */
  private actorRole(): "admin" | "user" {
    return this.deps.getSessionRole?.() === "admin" ? "admin" : "user";
  }

  /** Buoc 3: ghi nhan da doc + tick tuyen bo rui ro (version "1.0"). */
  acceptDisclaimer(accountId: string): void {
    const now = this.nowMs();
    const row = this.deps.store.getUnlock(accountId);
    this.deps.store.saveUnlock({
      accountId,
      unlockedAt: row?.unlockedAt ?? 0,
      disclaimerAt: now,
      disclaimerVersion: MT5_DISCLAIMER_VERSION,
      paperFilledAtUnlock: row?.paperFilledAtUnlock ?? this.countPaperFilled(),
      unlockedBy: row?.unlockedBy ?? this.actorRole(),
      revokedAt: row?.revokedAt ?? null,
      revokeReason: row?.revokeReason ?? null,
    });
    this.deps.onSnapshot?.();
  }

  /**
   * Buoc 4: bat/tat toggle "Cho phep giao dich live" theo account.
   * Bat: kiem tra du 4 buoc truoc + demo-only (S3 chan cung tien that).
   * Tat: revoke (vi the live dang mo KHONG tu dong dong — MT5-11).
   */
  setLiveToggle(accountId: string, on: boolean): Mt5ActionResult {
    const now = this.nowMs();
    if (!on) {
      const row = this.deps.store.getUnlock(accountId);
      if (row !== null && row.revokedAt === null) {
        this.deps.store.revokeUnlock(accountId, now, "user toggled off");
        // Ve Paper ngay khi thu hoi mo khoa (khong cho lenh live moi).
        if (this.getMode() === "LIVE") {
          this.deps.store.setSetting(MT5_SETTING_MODE, "PAPER");
        }
        this.deps.onSnapshot?.();
      }
      return { ok: true };
    }
    const account = this.deps.store.getAccount(accountId);
    if (account !== null && account.isDemo === false) {
      return {
        ok: false,
        reason:
          "Tài khoản live (tiền thật) chưa được hỗ trợ ở S3 — chỉ tài khoản demo được mở khóa.",
      };
    }
    if (account !== null && account.isDemo !== true) {
      return {
        ok: false,
        reason: "Chưa xác định được loại tài khoản — đang chờ EA báo.",
      };
    }
    const state = this.getUnlockState(accountId);
    if (state.paperFilled < MT5_MIN_PAPER_FILLED) {
      return {
        ok: false,
        reason: `Cần ít nhất ${MT5_MIN_PAPER_FILLED} lệnh Paper FILLED (đang có ${state.paperFilled}).`,
      };
    }
    if (!state.eaConnected) {
      return { ok: false, reason: "EA chưa kết nối — kết nối EA trước khi mở khóa." };
    }
    if (!state.hasMappedSpec) {
      return {
        ok: false,
        reason: "Chưa map symbol + spec — map ít nhất 1 symbol trước khi mở khóa.",
      };
    }
    if (!state.disclaimerAccepted) {
      return { ok: false, reason: "Chưa đọc và tick tuyên bố rủi ro." };
    }
    const row = this.deps.store.getUnlock(accountId);
    this.deps.store.saveUnlock({
      accountId,
      unlockedAt: now,
      disclaimerAt: row?.disclaimerAt ?? 0,
      disclaimerVersion: row?.disclaimerVersion ?? MT5_DISCLAIMER_VERSION,
      paperFilledAtUnlock: state.paperFilled,
      unlockedBy: this.actorRole(),
      revokedAt: null,
      revokeReason: null,
    });
    this.deps.onSnapshot?.();
    return { ok: true };
  }

  // ---------------------------------------------------------- checklist

  /** Checklist MT5 Settings §5.3 (moi muc ✅/❌ + khoa hanh dong). */
  getChecklist(): Mt5ChecklistItem[] {
    const account = this.liveAccountRow;
    const accountId = account === null ? null : mt5AccountId(account.login, account.server);
    const unlock = accountId === null ? null : this.getUnlockState(accountId);
    const hasMappedSpec = unlock?.hasMappedSpec ?? false;
    const livePolicy = this.deps.executionStore.getRiskPolicy("LIVE");
    // Heartbeat tuoi: uu tien lastPingAtMs tu Rust (dong EA gan nhat),
    // fallback HELLO (truoc khi co status nao).
    const lastPing = this.lastStatus?.lastPingAtMs ?? this.lastHelloAtMs;
    const heartbeatFresh =
      this.eaConnected && lastPing !== null && this.nowMs() - lastPing <= MT5_HEARTBEAT_TIMEOUT_MS;
    return [
      {
        id: "terminal",
        ok: this.eaConnected,
        actionKey: "mt5.checklistActionTerminal",
      },
      {
        id: "ea-connected",
        ok: heartbeatFresh,
        actionKey: "mt5.checklistActionEa",
      },
      {
        id: "symbol-map",
        ok: hasMappedSpec,
        actionKey: "mt5.checklistActionSymbolMap",
      },
      {
        id: "live-unlock",
        ok: unlock?.unlocked ?? false,
        actionKey: "mt5.checklistActionUnlock",
      },
      {
        id: "risk-saved",
        ok: livePolicy.userSavedAt != null,
        actionKey: "mt5.checklistActionRiskSaved",
      },
      {
        id: "tcp-port",
        ok: this.serverStarted,
        actionKey: "mt5.checklistActionServer",
      },
    ];
  }

  // ------------------------------------------------------- live context

  /**
   * Context live cho ExecutionService (§4): tra null khi chua co
   * account (chua co HELLO) — service fail-closed LIVE_UNAVAILABLE.
   */
  getLiveOrderContext(): LiveOrderContext | null {
    const account = this.liveAccountRow;
    if (account === null) return null;
    const accountId = mt5AccountId(account.login, account.server);
    return {
      accountLogin: account.login,
      accountId,
      server: account.server,
      unlocked: this.getUnlockState(accountId).unlocked,
      eaConnected: this.eaConnected,
      equity: this.accountEquity,
      leverage: this.accountLeverage,
      getSpec: (symbol) => this.deps.symbolMap.getSpec(symbol, accountId, this.nowMs()),
      getBrokerSymbol: (symbol) => this.deps.symbolMap.resolve(symbol, accountId),
      checkStopsLevel: (symbol, entry, sl, tp) => {
        const row = this.deps.symbolMap.getMapRow(symbol, accountId);
        return row === null ? null : this.deps.symbolMap.checkStopsLevel(row, entry, sl, tp);
      },
    };
  }

  /** Danh sach symbol trong Market Watch cua broker (UI chon de map). */
  async listBrokerSymbols(): Promise<string[]> {
    return this.deps.symbolMap.listBrokerSymbols();
  }

  /** Tat ca map cua 1 account (UI hien thi). */
  getMaps(accountId: string): import("./mt5-store.js").Mt5SymbolMapRow[] {
    return this.deps.symbolMap.listMaps(accountId);
  }

  /**
   * Map 1 symbol GoldPulse -> broker symbol (UI chon xong goi):
   * lay spec tu EA, luu map + contract_specs (source "broker").
   * Currency cua account lay tu GET_ACCOUNT (HELLO/refresh, O-b) —
   * chi dung "USD" khi chua co GET_ACCOUNT nao thanh cong.
   * Tra null khi chua co account live.
   */
  async mapSymbol(
    goldpulseSymbol: string,
    brokerSymbol: string,
  ): Promise<import("./mt5-store.js").Mt5SymbolMapRow | null> {
    const account = this.liveAccountRow;
    if (account === null) return null;
    const row = await this.deps.symbolMap.fetchAndSet(
      goldpulseSymbol,
      brokerSymbol,
      mt5AccountId(account.login, account.server),
      this.accountCurrency ?? "USD",
    );
    this.deps.onSnapshot?.();
    return row;
  }

  /**
   * Lam moi so du + don bay + tradeMode tu GET_ACCOUNT (goi khi HELLO /
   * vao Live). GET_ACCOUNT la nguon that lien tuc cho is_demo (§5.1):
   * tradeMode tu ACCOUNT thang khi xung dot HELLO.
   */
  async refreshAccount(): Promise<void> {
    try {
      const acc = await this.deps.transport.getAccount();
      this.accountEquity = acc.equity;
      this.accountLeverage = acc.leverage;
      this.accountCurrency = acc.currency || null;
      const row = this.liveAccountRow;
      if (row !== null && acc.login === row.login) {
        const accountId = mt5AccountId(row.login, row.server);
        const applied = this.applyAccountTradeMode(accountId, acc.tradeMode);
        if (applied.isDemo !== row.isDemo || applied.tradeMode !== row.tradeMode) {
          this.liveAccountRow = this.deps.store.upsertAccount(
            { ...row, isDemo: applied.isDemo, tradeMode: applied.tradeMode },
            this.nowMs(),
          );
          this.deps.onSnapshot?.();
        }
      }
    } catch {
      this.accountEquity = null;
      this.accountLeverage = null;
      this.accountCurrency = null;
    }
  }

  /**
   * Ap dung tradeMode moi cho 1 account (tu HELLO hoac GET_ACCOUNT).
   * Tra { isDemo, tradeMode } de ghi vao row.
   * - tradeMode moi = null (EA cu / doc loi) -> GIU gia tri cu neu co
   *   (khong xoa thong tin da biet vi 1 lan doc loi).
   * - tradeMode da biet truoc do va DOI (cung accountId) -> thu hoi
   *   mo khoa + diagnostic mt5-trade-mode-changed + journal note;
   *   neu dang LIVE thi ve Paper (giong duong tat toggle — MT5-11:
   *   vi the khong tu dong dong). Phat hien theo accountId
   *   (login@server) — cung mo hinh dinh danh nhu unlock.
   */
  private applyAccountTradeMode(
    accountId: string,
    tradeModeRaw: number | null | undefined,
  ): { isDemo: boolean | null; tradeMode: number | null } {
    const prev = this.deps.store.getAccount(accountId);
    const incoming = parseMt5TradeMode(tradeModeRaw);
    if (incoming === null) {
      if (prev === null) return { isDemo: null, tradeMode: null };
      return { isDemo: prev.isDemo, tradeMode: prev.tradeMode };
    }
    const prevMode = prev === null ? null : parseMt5TradeMode(prev.tradeMode);
    if (prevMode !== null && prevMode !== incoming) {
      const now = this.nowMs();
      const row = this.deps.store.getUnlock(accountId);
      if (row !== null && row.revokedAt === null) {
        this.deps.store.revokeUnlock(accountId, now, "trade mode changed");
      }
      if (this.getMode() === "LIVE") {
        this.deps.store.setSetting(MT5_SETTING_MODE, "PAPER");
      }
      this.deps.logDiagnostic?.("mt5-trade-mode-changed", {
        accountId,
        fromTradeMode: prevMode,
        toTradeMode: incoming,
        atMs: now,
      });
      this.deps.executionStore.logRiskEvent(
        "MT5_TRADE_MODE_CHANGED",
        JSON.stringify({ accountId, fromTradeMode: prevMode, toTradeMode: incoming, atMs: now }),
        "system",
      );
    }
    return { isDemo: tradeModeToIsDemo(incoming), tradeMode: incoming };
  }

  /**
   * Khoi dong Rust TCP server: sinh token 32 byte, dua cho transport
   * (auth), goi mt5_start_server. Token KHONG ghi log.
   */
  async startServer(port: number = MT5_DEFAULT_PORT): Promise<{ port: number }> {
    const token = randomTokenHex();
    this.deps.transport.setAuthToken(token);
    const invoke = this.deps.invokeTauri;
    if (invoke !== undefined) {
      await invoke("mt5_start_server", { token, port });
    }
    this.serverStarted = true;
    this.deps.onSnapshot?.();
    return { port };
  }

  async stopServer(): Promise<void> {
    const invoke = this.deps.invokeTauri;
    if (invoke !== undefined) {
      await invoke("mt5_stop_server", {});
    }
    this.serverStarted = false;
    this.deps.onSnapshot?.();
  }

  /** Copy EA ra %APPDATA%\GoldPulse\GoldPulseBridge.mq5 (§1.5). */
  async exportEa(): Promise<string | null> {
    const invoke = this.deps.invokeTauri;
    if (invoke === undefined) return null;
    const res = (await invoke("mt5_export_ea", {})) as { path?: unknown } | null;
    return typeof res?.path === "string" ? res.path : null;
  }

  // -------------------------------------------------------------- events

  private onPortLine(line: string): void {
    const parsed = parseMt5Line(line);
    if (parsed === null || parsed.type !== "HELLO") return;
    const payload = parsed.payload as {
      eaVersion?: unknown;
      accountLogin?: unknown;
      terminalBuild?: unknown;
      port?: unknown;
      tradeMode?: unknown;
    };
    const login =
      typeof payload.accountLogin === "number"
        ? payload.accountLogin
        : typeof payload.accountLogin === "string"
          ? Number.parseInt(payload.accountLogin, 10)
          : Number.NaN;
    if (!Number.isFinite(login)) return;
    const now = this.nowMs();
    this.lastHelloAtMs = now;
    this.eaConnected = true;
    const eaVersion = typeof payload.eaVersion === "string" ? payload.eaVersion : null;
    // tradeMode tu HELLO (thieu -> null, chua biet) — registerAccount
    // dung ngay, khong co cua so "chua biet" luc noi (§5.1).
    void this.registerAccount(login, eaVersion, parseMt5TradeMode(payload.tradeMode));
  }

  /**
   * Dang ky account tu HELLO. HELLO khong mang ten server — lay ten
   * server that tu GET_ACCOUNT (tra login + server); neu GET_ACCOUNT
   * loi thi giu server cu (cung login) hoac placeholder "MT5".
   * Account van dang ky, equity null -> fail-closed o RiskGate.
   * tradeMode: GET_ACCOUNT thang khi xung dot HELLO (§5.1); ca hai
   * deu thieu -> NULL (chua biet, chan mo khoa).
   */
  private async registerAccount(
    login: number,
    eaVersion: string | null,
    helloTradeMode: number | null,
  ): Promise<void> {
    const now = this.nowMs();
    const prev = this.liveAccountRow;
    let server = prev !== null && prev.login === login ? prev.server : "MT5";
    let accountTradeMode: number | null = helloTradeMode;
    try {
      const acc = await this.deps.transport.getAccount();
      if (acc.login === login && acc.server.length > 0) {
        server = acc.server;
      }
      this.accountEquity = acc.equity;
      this.accountLeverage = acc.leverage;
      this.accountCurrency = acc.currency || null;
      // GET_ACCOUNT thang khi xung dot; thieu -> dung tradeMode HELLO.
      accountTradeMode = parseMt5TradeMode(acc.tradeMode) ?? helloTradeMode;
    } catch {
      // Giu tradeMode tu HELLO — equity null, fail-closed.
    }
    const accountId = mt5AccountId(login, server);
    const applied = this.applyAccountTradeMode(accountId, accountTradeMode);
    const account = this.deps.store.upsertAccount(
      {
        id: accountId,
        login,
        server,
        broker: null,
        isDemo: applied.isDemo,
        tradeMode: applied.tradeMode,
        eaPort: MT5_DEFAULT_PORT,
        eaVersionLastSeen: eaVersion,
      },
      now,
    );
    this.liveAccountRow = account;
    this.deps.store.setSetting(MT5_SETTING_LIVE_ACCOUNT, JSON.stringify({ login, server }));
    // Lam moi spec het han nen (best-effort, khong chan HELLO).
    void this.deps.symbolMap.refreshStaleSpecs(accountId).catch(() => undefined);
    this.deps.onSnapshot?.();
  }

  private onPortStatus(status: Mt5StatusPayload): void {
    const wasConnected = this.eaConnected;
    this.lastStatus = { ...status };
    this.eaConnected = status.connected;
    if (!status.connected && wasConnected) {
      // EA ngat sau khi da noi: diagnostic mt5-ea-disconnect (§5.3).
      this.deps.logDiagnostic?.("mt5-ea-disconnect", {
        reason: status.reason ?? "unknown",
        atMs: this.nowMs(),
      });
    }
    this.deps.onSnapshot?.();
  }
}

/** Danh sach symbol co the map (§3). */
export { MT5_MAPPABLE_SYMBOLS };
