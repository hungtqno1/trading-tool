import { create } from "zustand";
import type { ProviderStatus, SourceLight } from "@goldpulse/core";
import type { AlertEvent, AlertRule, AlertState } from "@goldpulse/alerts";
import { RuleStore } from "@goldpulse/alerts";
import type { AlertLogEntry } from "@goldpulse/alerts";
import { getIndicator, MAX_INDICATORS_PER_CHART } from "@goldpulse/indicators";
import type { DecisionPanelView } from "./engine/decision-panel-view.js";
import type { PlanOverlayView } from "./engine/plan-overlay-view.js";
import type { RiskAccountSource } from "@goldpulse/decision";
import {
  canEnableDecisionSupport,
  initialOnboardingState,
  ONBOARDING_STEPS,
  passStep,
} from "@goldpulse/onboarding";
import type { OnboardingState, OnboardingStepId } from "@goldpulse/onboarding";

/** Loai thong bao popup trong app (V11-3 §4.4, R3 quyet): PRE thiet lap dat chuan = vang, canh bao dieu kien = xanh. */
export type NoticeKind = "info" | "condition" | "decision";

export type CandleType = "candles" | "heikin-ashi" | "line";
export type LayoutMode = 1 | 2 | 4;
export type SourceMode = "demo" | "live" | "ready";
export type Language = "vi" | "en";
export type RightTab = "watchlist" | "signals" | "alerts" | "backtest" | "orders" | "journal";
export type DrawingTool =
  "cursor" | "hline" | "vline" | "trend" | "rect" | "fib" | "text" | "measure" | "erase";

export interface ActiveIndicator {
  instanceId: string; // `ind-<so tang dan>` — duy nhat trong cell
  defId: string; // id trong INDICATOR_REGISTRY (17 chi bao)
  params: Record<string, number | string>;
  color: string; // mau duong chinh, lay tu bang mau (dac ta muc 7)
  lineWidth: 1 | 2 | 3; // mac dinh 2 — sua o tab Hien thi (dac ta muc 6)
  visible: boolean;
}

export interface ChartCellState {
  id: string; // "c1".."c4"
  symbol: string;
  timeframe: string; // "M1"|"M3"|"M5"|"M9"|"M15"|"M20"|"M30"|"M45"|"H1"|"H4"|"D1"|"M<n>"
  candleType: CandleType;
  indicators: ActiveIndicator[];
  /**
   * TPO §7: view-model Trade Plan Overlay cua cell (plan ACTIVE +
   * marker + bang thong ke); null khi khong co ke hoach ACTIVE va
   * chua co CONFIRM nao. Engine cap nhat theo dung duong cap nhat
   * state hien co (setPlanOverlay); ChartCell chi doc.
   */
  planOverlay: PlanOverlayView | null;
}

export interface SourceStateView {
  light: SourceLight;
  latencyMs: number | null;
  providerStatus: ProviderStatus;
  marketClosed: boolean;
  note: string; // vd. "Chua co key Twelve Data — dang hien thi du lieu demo"
  /** Nguon suy ra theo tung ma (D-40): "demo" = fixture mau, "live" = provider that. */
  source: "demo" | "live";
}

export const INDICATOR_COLORS: readonly string[] = [
  "#2962FF",
  "#FF6D00",
  "#00B8D9",
  "#FFAB00",
  "#7C4DFF",
  "#00C853",
  "#FF5252",
  "#00BFA5",
  "#FFD740",
  "#2979FF",
];

export const LIMIT10_NOTICE = "Đã đủ 10 chỉ báo — xóa bớt trước khi thêm";

// ---- Canh bao GD4 (nhom D) ----

/** Key localStorage luu rule canh bao — CHI luu rule, KHONG luu key/token. */
export const ALERT_RULES_KEY = "goldpulse.alerts.rules.v1";
/** Nhat ky canh bao chi giu 200 muc moi nhat (append-only, cat phan cu). */
export const ALERT_LOG_MAX = 200;

/**
 * Nhat ky canh bao dung kieu AlertLogEntry cua nhom B
 * (packages/alerts/src/log.ts: AlertEvent + note?). Ma/huong lay tu rule
 * theo ruleId khi render (entry khong mang symbol/side).
 */
export type { AlertLogEntry };

/** Du lieu mo san cho dialog tao canh bao (Alt+A / nut chuong). */
export interface AlertDialogPrefill {
  preset: "trend-buy" | "trend-sell" | "price" | "custom";
  price?: number;
  priceSource?: "crosshair" | "tick" | "none";
  /**
   * B39: quy tac dang sua (che do sua thay vi tao moi). Dialog dien san
   * cac truong tu quy tac nay (qua draftRuleEdit) va luu bang
   * updateAlertRule — id giu nguyen. Khong co thi dialog tao rule moi.
   */
  editRule?: AlertRule;
}

/** Doc rule da luu qua RuleStore (nhom A): validate + dien mac dinh. */
function loadPersistedRules(): AlertRule[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(ALERT_RULES_KEY);
    if (!raw) return [];
    return RuleStore.fromJSON(JSON.parse(raw)).list();
  } catch {
    return [];
  }
}

function persistRules(rules: AlertRule[]): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(ALERT_RULES_KEY, JSON.stringify(new RuleStore(rules).toJSON()));
  } catch {
    /* bo qua — khong ghi duoc thi rule chi ton tai trong phien */
  }
}

let alertSeq = 0;

/** Sinh id rule duy nhat trong phien (`alert-<base36 ms>-<so tang dan>`). */
export function nextAlertRuleId(): string {
  alertSeq += 1;
  return `alert-${Date.now().toString(36)}-${alertSeq}`;
}

/**
 * Dinh nghia "so canh bao dang chay" (ADR-0015): so rule DANG BAT
 * (rule.enabled) ma may trang thai cua no dang o ARMED hoac PRE_ALERT.
 * Rule tat, IDLE, CONFIRMED, CANCELLED, COOLDOWN deu khong tinh.
 */
export function countRunningAlerts(s: {
  rules: AlertRule[];
  alertStates: Record<string, AlertState>;
}): number {
  let n = 0;
  for (const rule of s.rules) {
    if (!rule.enabled) continue;
    const st = s.alertStates[rule.id];
    if (st === "ARMED" || st === "PRE_ALERT") n += 1;
  }
  return n;
}

interface AppState {
  language: Language;
  sourceMode: SourceMode;
  layout: LayoutMode;
  cells: ChartCellState[];
  activeCellId: string;
  drawingTool: DrawingTool;
  libraryOpen: boolean;
  settingsInstanceId: string | null; // instanceId dang sua, null = dong
  notice: string | null;
  /** Loai popup hien tai (mau): "info" mac dinh, "condition" xanh, "decision" vang. */
  noticeKind: NoticeKind;
  /**
   * Nguon tai khoan rui ro dang chon (V11-4b §6): "paper" mac dinh khi
   * cai moi; "manual" = tu khai; "mt5" = v2.0 (khong mo o UI v1.x);
   * "none" = tat cong rui ro tai khoan. Luu localStorage (mau
   * sourceMode); doi nguon phai qua engine.setRiskAccountSource (D-59:
   * reset bo dem ngay + ghi risk_config_log), khong set truc tiep.
   */
  riskAccountSource: RiskAccountSource;
  /** View-model Decision Panel theo symbol (V11-3 §4.2) — engine cap nhat 1 lan/giay. */
  decisionPanels: Record<string, DecisionPanelView>;
  rightOpen: boolean;
  rightTab: RightTab;
  firstRunAck: boolean;
  /** Trang thai onboarding V11-6 (R5 muc 1) — luu localStorage. */
  onboarding: OnboardingState;
  /** Mo modal onboarding theo yeu cau (xem lai huong dan). */
  onboardingOpen: boolean;
  watchlist: Record<string, { price: number; ts: number }>;
  sourceStates: Record<string, SourceStateView>;
  serverNowMs: number;
  // Canh bao GD4 (nhom D) — xem ADR-0015.
  rules: AlertRule[];
  /** Trang thai may canh bao hien tai theo rule id (engine cap nhat). */
  alertStates: Record<string, AlertState>;
  /** Su kien PRE/CONFIRM chua het cooldown — moi nhat theo rule. */
  activeAlerts: AlertEvent[];
  /** Nhat ky canh bao (kieu AlertLogEntry cua nhom B), moi nhat truoc. */
  alertLog: AlertLogEntry[];
  soundEnabled: boolean;
  alertDialogOpen: boolean;
  alertDialogPrefill: AlertDialogPrefill | null;
  /** Man Cai dat GD5 (nhom D) mo hay dong. */
  settingsOpen: boolean;
  /** Nhom Cài đặt cần cuộn/focus tới khi mở (V11-3b §3.1: "Twelve Data"), null = không focus. */
  settingsFocusProvider: string | null;
  setLanguage(l: Language): void;
  setSourceMode(m: SourceMode): void;
  /** Dat nguon tai khoan rui ro + luu localStorage (goi tu engine sau khi lam D-59). */
  setRiskAccountSource(s: RiskAccountSource): void;
  setLayout(l: LayoutMode): void;
  setActiveCell(id: string): void;
  setCellSymbol(cellId: string, symbol: string): void;
  setCellTimeframe(cellId: string, tf: string): void;
  setCellCandleType(cellId: string, t: CandleType): void;
  /** Nap template da luu (layout + toan bo cell) — dung khi tai template. */
  applyTemplate(layout: LayoutMode, cells: ChartCellState[]): void;
  /** Tra false + dat notice khi dat gioi han 10 (TC-12). */
  addIndicator(cellId: string, defId: string): boolean;
  removeIndicator(cellId: string, instanceId: string): void;
  updateIndicatorParams(
    cellId: string,
    instanceId: string,
    params: Record<string, number | string>,
  ): void;
  updateIndicatorColor(cellId: string, instanceId: string, color: string): void;
  updateIndicatorWidth(cellId: string, instanceId: string, width: 1 | 2 | 3): void;
  toggleIndicatorVisible(cellId: string, instanceId: string): void;
  setDrawingTool(t: DrawingTool): void;
  openLibrary(): void;
  closeLibrary(): void;
  openIndicatorSettings(instanceId: string): void;
  closeIndicatorSettings(): void;
  setNotice(msg: string | null, kind?: NoticeKind): void;
  /** Dat/xoa view Decision Panel cua 1 ma (null = xoa khi dung ma). */
  setDecisionPanel(symbol: string, view: DecisionPanelView | null): void;
  /** Dat view Trade Plan Overlay cua 1 cell (TPO §7; null = khong co overlay). */
  setPlanOverlay(cellId: string, view: PlanOverlayView | null): void;
  setRightOpen(open: boolean): void;
  setRightTab(t: RightTab): void;
  ackFirstRun(): void;
  openOnboarding(): void;
  closeOnboarding(): void;
  /** Danh dau 1 buoc onboarding da vuot quiz (luu ngay). */
  passOnboardingStep(step: OnboardingStepId): void;
  /** Buoc 3: da luu von / % rui ro / gioi han lo ngay. */
  setOnboardingRiskLimitsSet(): void;
  setOnboardingAcknowledged(acknowledged: boolean): void;
  setOnboardingK1Attested(k1Attested: boolean): void;
  /** Chi bat khi du dieu kien (canEnableDecisionSupport) — khong bat ep. */
  enableDecisionSupport(): void;
  disableDecisionSupport(): void;
  /** Tick thu cong 1 muc checklist "Tuan dau voi Decision Support". */
  setPracticeManual(item: string, done: boolean): void;
  setWatchTick(symbol: string, price: number, ts: number): void;
  setSourceState(symbol: string, s: SourceStateView): void;
  setServerNow(ms: number): void;
  addAlertRule(rule: AlertRule): void;
  updateAlertRule(id: string, patch: Partial<AlertRule>): void;
  removeAlertRule(id: string): void;
  setAlertRuleEnabled(id: string, enabled: boolean): void;
  recordAlertEvent(e: AlertEvent): void;
  /** Thay toan bo nhat ky bang ban moi nhat truoc (cat 200 muc). */
  setAlertLog(entries: AlertLogEntry[]): void;
  setAlertState(ruleId: string, state: AlertState): void;
  setSoundEnabled(enabled: boolean): void;
  openAlertDialog(prefill: AlertDialogPrefill | null): void;
  closeAlertDialog(): void;
  openSettings(provider?: string | null): void;
  closeSettings(): void;
}

const ACK_KEY = "goldpulse.firstrun.ack";

/**
 * V11-3b (D-40, spec §2.7): luu lua chon mode qua lan mo app — lan mo sau
 * giu nguyen lua chon cua nguoi dung, khong ep lai mac dinh. Chi luu
 * mode, KHONG luu key/token. Gia tri la thi bo qua (ve null -> mac dinh).
 */
const SOURCE_MODE_KEY = "goldpulse.sourcemode";

export function readPersistedSourceMode(): SourceMode | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(SOURCE_MODE_KEY);
    if (raw === "demo" || raw === "live" || raw === "ready") return raw;
    return null;
  } catch {
    return null;
  }
}

function persistSourceMode(mode: SourceMode): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SOURCE_MODE_KEY, mode);
  } catch {
    // Bo nho trinh duyet khong ghi duoc — giu mode trong phien, khong vo app.
  }
}

/**
 * V11-4b §6.1: luu nguon tai khoan rui ro dang chon qua lan mo app.
 * Chi luu ten nguon, KHONG luu von/key. Gia tri la thi bo qua (ve
 * null -> mac dinh "paper").
 */
const RISK_ACCOUNT_SOURCE_KEY = "goldpulse.riskAccountSource";

export function readPersistedRiskAccountSource(): RiskAccountSource | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(RISK_ACCOUNT_SOURCE_KEY);
    if (raw === "paper" || raw === "manual" || raw === "mt5" || raw === "none") return raw;
    return null;
  } catch {
    return null;
  }
}

function persistRiskAccountSource(source: RiskAccountSource): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(RISK_ACCOUNT_SOURCE_KEY, source);
  } catch {
    // Bo nho trinh duyet khong ghi duoc — giu nguon trong phien, khong vo app.
  }
}

function defaultCell(id: string, symbol: string, timeframe: string): ChartCellState {
  return { id, symbol, timeframe, candleType: "candles", indicators: [], planOverlay: null };
}

/** Cell mac dinh them khi mo rong layout (dac ta muc 1). */
function cellForLayoutSlot(id: string): ChartCellState | null {
  if (id === "c2") return defaultCell("c2", "BTCUSDT", "M15");
  if (id === "c3") return defaultCell("c3", "ETHUSDT", "H1");
  if (id === "c4") return defaultCell("c4", "XAUUSD", "D1");
  return null;
}

function nextInstanceId(cells: ChartCellState[]): string {
  let max = 0;
  for (const cell of cells) {
    for (const ind of cell.indicators) {
      const m = /^ind-(\d+)$/.exec(ind.instanceId);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return `ind-${max + 1}`;
}

function readAck(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(ACK_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * V11-6: luu trang thai onboarding qua lan mo app (chi luu tien trinh,
 * KHONG luu key/token). Gia tri la thi bo qua (ve trang thai moi).
 * Nguoi dung cu (firstRunAck da true, chua co state luu) duoc grandfathered
 * — Decision Support da bat, khong bat hoc lai (ADR-0054).
 */
const ONBOARDING_KEY = "goldpulse.onboarding.v1";

function readOnboarding(): OnboardingState {
  const grandfathered = readAck();
  try {
    if (typeof localStorage === "undefined") return initialOnboardingState(grandfathered);
    const raw = localStorage.getItem(ONBOARDING_KEY);
    if (raw === null) return initialOnboardingState(grandfathered);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return initialOnboardingState(grandfathered);
    const o = parsed as Partial<OnboardingState>;
    const base = initialOnboardingState(false);
    const completedSteps = Array.isArray(o.completedSteps)
      ? o.completedSteps.filter((s): s is OnboardingStepId =>
          ONBOARDING_STEPS.includes(s as OnboardingStepId),
        )
      : [];
    const practiceManual =
      typeof o.practiceManual === "object" && o.practiceManual !== null
        ? Object.fromEntries(
            Object.entries(o.practiceManual).filter(([, v]) => typeof v === "boolean"),
          )
        : {};
    return {
      ...base,
      completedSteps,
      riskLimitsSet: o.riskLimitsSet === true,
      acknowledged: o.acknowledged === true,
      k1Attested: o.k1Attested === true,
      decisionSupportEnabled: o.decisionSupportEnabled === true,
      grandfathered: o.grandfathered === true,
      practiceManual,
    };
  } catch {
    return initialOnboardingState(grandfathered);
  }
}

function persistOnboarding(state: OnboardingState): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(ONBOARDING_KEY, JSON.stringify(state));
  } catch {
    // Bo nho trinh duyet khong ghi duoc — giu state trong phien, khong vo app.
  }
}

export const useAppStore = create<AppState>()((set, get) => ({
  language: "vi",
  // V11-3b: mo lai lua chon mode da luu (neu co); lan dau thi "demo" o store,
  // engine se ep thanh "ready" tren desktop / giu "demo" tren web (R3 §3.4).
  sourceMode: readPersistedSourceMode() ?? "demo",
  layout: 1,
  cells: [defaultCell("c1", "XAUUSD", "M9")],
  activeCellId: "c1",
  drawingTool: "cursor",
  libraryOpen: false,
  settingsInstanceId: null,
  notice: null,
  noticeKind: "info",
  riskAccountSource: readPersistedRiskAccountSource() ?? "paper",
  decisionPanels: {},
  rightOpen: true,
  rightTab: "watchlist",
  firstRunAck: readAck(),
  onboarding: readOnboarding(),
  onboardingOpen: false,
  watchlist: {},
  sourceStates: {},
  serverNowMs: Date.now(),
  rules: loadPersistedRules(),
  alertStates: {},
  activeAlerts: [],
  alertLog: [],
  soundEnabled: true,
  alertDialogOpen: false,
  alertDialogPrefill: null,
  settingsOpen: false,
  settingsFocusProvider: null,
  setLanguage: (language) => set({ language }),
  setSourceMode: (sourceMode) => {
    // V11-3b (spec §2.7): luu lua chon mode de lan mo sau giu nguyen.
    persistSourceMode(sourceMode);
    set({ sourceMode });
  },
  setRiskAccountSource: (riskAccountSource) => {
    persistRiskAccountSource(riskAccountSource);
    set({ riskAccountSource });
  },
  setLayout: (layout) => {
    const cells = [...get().cells];
    const wanted = layout === 1 ? ["c1"] : layout === 2 ? ["c1", "c2"] : ["c1", "c2", "c3", "c4"];
    for (const id of wanted) {
      if (!cells.some((c) => c.id === id)) {
        const extra = cellForLayoutSlot(id);
        if (extra) cells.push(extra);
      }
    }
    // Thu nho layout khong xoa cell — giu lai de mo lai con.
    set({ layout, cells });
  },
  setActiveCell: (activeCellId) => {
    if (get().cells.some((c) => c.id === activeCellId)) set({ activeCellId });
  },
  setCellSymbol: (cellId, symbol) =>
    set((s) => ({
      cells: s.cells.map((c) => (c.id === cellId ? { ...c, symbol } : c)),
    })),
  setCellTimeframe: (cellId, timeframe) =>
    set((s) => ({
      cells: s.cells.map((c) => (c.id === cellId ? { ...c, timeframe } : c)),
    })),
  setCellCandleType: (cellId, candleType) =>
    set((s) => ({
      cells: s.cells.map((c) => (c.id === cellId ? { ...c, candleType } : c)),
    })),
  applyTemplate: (layout, cells) =>
    set({
      layout,
      cells: cells.map((c) => ({
        ...c,
        indicators: c.indicators.map((ind) => ({ ...ind })),
      })),
      activeCellId: cells[0]?.id ?? "c1",
    }),
  addIndicator: (cellId, defId) => {
    const state = get();
    const cell = state.cells.find((c) => c.id === cellId);
    if (!cell) return false;
    if (cell.indicators.length >= MAX_INDICATORS_PER_CHART) {
      set({ notice: LIMIT10_NOTICE });
      return false;
    }
    const meta = getIndicator(defId);
    if (!meta) {
      set({ notice: `Không tìm thấy chỉ báo: ${defId}` });
      return false;
    }
    // Chi bao chi hien thi (V11-2 — CMF): khong cho them vao bieu do.
    if (meta.unavailableReason !== undefined) {
      set({ notice: meta.unavailableReason });
      return false;
    }
    const color = INDICATOR_COLORS[cell.indicators.length % INDICATOR_COLORS.length] ?? "#2962FF";
    const indicator: ActiveIndicator = {
      instanceId: nextInstanceId(state.cells),
      defId,
      params: { ...meta.defaults },
      color,
      lineWidth: 2,
      visible: true,
    };
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId ? { ...c, indicators: [...c.indicators, indicator] } : c,
      ),
    }));
    return true;
  },
  removeIndicator: (cellId, instanceId) =>
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId
          ? { ...c, indicators: c.indicators.filter((ind) => ind.instanceId !== instanceId) }
          : c,
      ),
      settingsInstanceId: s.settingsInstanceId === instanceId ? null : s.settingsInstanceId,
    })),
  updateIndicatorParams: (cellId, instanceId, params) =>
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId
          ? {
              ...c,
              indicators: c.indicators.map((ind) =>
                ind.instanceId === instanceId
                  ? { ...ind, params: { ...ind.params, ...params } }
                  : ind,
              ),
            }
          : c,
      ),
    })),
  updateIndicatorColor: (cellId, instanceId, color) =>
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId
          ? {
              ...c,
              indicators: c.indicators.map((ind) =>
                ind.instanceId === instanceId ? { ...ind, color } : ind,
              ),
            }
          : c,
      ),
    })),
  updateIndicatorWidth: (cellId, instanceId, width) =>
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId
          ? {
              ...c,
              indicators: c.indicators.map((ind) =>
                ind.instanceId === instanceId ? { ...ind, lineWidth: width } : ind,
              ),
            }
          : c,
      ),
    })),
  toggleIndicatorVisible: (cellId, instanceId) =>
    set((s) => ({
      cells: s.cells.map((c) =>
        c.id === cellId
          ? {
              ...c,
              indicators: c.indicators.map((ind) =>
                ind.instanceId === instanceId ? { ...ind, visible: !ind.visible } : ind,
              ),
            }
          : c,
      ),
    })),
  setDrawingTool: (drawingTool) => set({ drawingTool }),
  openLibrary: () => set({ libraryOpen: true }),
  closeLibrary: () => set({ libraryOpen: false }),
  openIndicatorSettings: (settingsInstanceId) => set({ settingsInstanceId }),
  closeIndicatorSettings: () => set({ settingsInstanceId: null }),
  setNotice: (notice, kind) =>
    set({ notice, noticeKind: notice === null ? "info" : (kind ?? "info") }),
  setDecisionPanel: (symbol, view) =>
    set((s) => {
      const next = { ...s.decisionPanels };
      if (view === null) delete next[symbol];
      else next[symbol] = view;
      return { decisionPanels: next };
    }),
  setPlanOverlay: (cellId, view) =>
    set((s) => ({
      cells: s.cells.map((c) => (c.id === cellId ? { ...c, planOverlay: view } : c)),
    })),
  setRightOpen: (rightOpen) => set({ rightOpen }),
  setRightTab: (rightTab) => set({ rightTab }),
  ackFirstRun: () => {
    try {
      localStorage.setItem(ACK_KEY, "1");
    } catch {
      /* bo qua */
    }
    set({ firstRunAck: true });
  },
  openOnboarding: () => set({ onboardingOpen: true }),
  closeOnboarding: () => set({ onboardingOpen: false }),
  passOnboardingStep: (step) =>
    set((s) => {
      const onboarding = passStep(s.onboarding, step);
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  setOnboardingRiskLimitsSet: () =>
    set((s) => {
      const onboarding = { ...s.onboarding, riskLimitsSet: true };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  setOnboardingAcknowledged: (acknowledged) =>
    set((s) => {
      const onboarding = { ...s.onboarding, acknowledged };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  setOnboardingK1Attested: (k1Attested) =>
    set((s) => {
      const onboarding = { ...s.onboarding, k1Attested };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  enableDecisionSupport: () =>
    set((s) => {
      if (!canEnableDecisionSupport(s.onboarding)) return s;
      const onboarding = { ...s.onboarding, decisionSupportEnabled: true };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  disableDecisionSupport: () =>
    set((s) => {
      const onboarding = { ...s.onboarding, decisionSupportEnabled: false };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  setPracticeManual: (item, done) =>
    set((s) => {
      const onboarding = {
        ...s.onboarding,
        practiceManual: { ...s.onboarding.practiceManual, [item]: done },
      };
      persistOnboarding(onboarding);
      return { onboarding };
    }),
  setWatchTick: (symbol, price, ts) =>
    set((s) => ({ watchlist: { ...s.watchlist, [symbol]: { price, ts } } })),
  setSourceState: (symbol, sourceState) =>
    set((s) => ({ sourceStates: { ...s.sourceStates, [symbol]: sourceState } })),
  setServerNow: (serverNowMs) => set({ serverNowMs }),
  addAlertRule: (rule) => {
    const rules = [...get().rules, rule];
    persistRules(rules);
    set((s) => ({
      rules,
      alertStates: { ...s.alertStates, [rule.id]: "IDLE" },
    }));
  },
  updateAlertRule: (id, patch) => {
    const rules = get().rules.map((r) => (r.id === id ? { ...r, ...patch, id: r.id } : r));
    persistRules(rules);
    set({ rules });
  },
  removeAlertRule: (id) => {
    const rules = get().rules.filter((r) => r.id !== id);
    persistRules(rules);
    set((s) => {
      const alertStates = { ...s.alertStates };
      delete alertStates[id];
      return {
        rules,
        alertStates,
        activeAlerts: s.activeAlerts.filter((a) => a.ruleId !== id),
        alertLog: s.alertLog.filter((l) => l.ruleId !== id),
      };
    });
  },
  setAlertRuleEnabled: (id, enabled) => {
    const rules = get().rules.map((r) => (r.id === id ? { ...r, enabled } : r));
    persistRules(rules);
    set({ rules });
  },
  recordAlertEvent: (e) => {
    // Chi cap nhat activeAlerts (PRE/CONFIRM moi nhat theo rule; CANCEL
    // xoa). Nhat ky nam o AlertLog cua engine, sync qua setAlertLog.
    const s = get();
    const activeAlerts =
      e.stage === "CANCEL"
        ? s.activeAlerts.filter((a) => a.ruleId !== e.ruleId)
        : [...s.activeAlerts.filter((a) => a.ruleId !== e.ruleId), e];
    set({ activeAlerts });
  },
  setAlertLog: (entries) => set({ alertLog: entries.slice(0, ALERT_LOG_MAX) }),
  setAlertState: (ruleId, alertState) => {
    if (get().alertStates[ruleId] === alertState) return;
    set((s) => ({ alertStates: { ...s.alertStates, [ruleId]: alertState } }));
  },
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  openAlertDialog: (alertDialogPrefill) => set({ alertDialogOpen: true, alertDialogPrefill }),
  closeAlertDialog: () => set({ alertDialogOpen: false, alertDialogPrefill: null }),
  openSettings: (provider) => set({ settingsOpen: true, settingsFocusProvider: provider ?? null }),
  closeSettings: () => set({ settingsOpen: false, settingsFocusProvider: null }),
}));
