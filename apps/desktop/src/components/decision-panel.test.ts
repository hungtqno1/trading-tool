import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DecisionPanel } from "./DecisionPanel.js";
import { RightPanel } from "./RightPanel.js";
import { STRINGS } from "../i18n.js";
import { useAppStore } from "../store.js";
import type { DecisionPanelView } from "../engine/decision-panel-view.js";

/**
 * Decision Panel V11-3 §4.3 + §5.2 — render test (react-dom/server, Node
 * env, khong jsdom): WAIT + du lieu that hien du, KHONG co chuoi
 * BUY/SELL/Trade Plan/diem so dang so; i18n du vi+en; tab doi ten
 * "Quyet dinh" khong them tab thu 7 (B38).
 *
 * Ghi chu ve "diem so" (§5.2 vs §4.3): dong giai thich WAIT ma thiet ke
 * §4.4 bat viet nguyen van ("chưa có điểm số, chưa có thiết lập
 * MUA/BÁN, chưa có kế hoạch giao dịch") TU no chua cac tu do o dang
 * phu dinh. Test nay vi vay cam cac token TRINH BAY diem/thiet lap:
 * "BUY", "SELL", "Trade Plan" va dang so ("81,2", "/100") — va assert
 * dong WAIT nguyen van CO hien. Doc them ADR-0045 §3.
 *
 * Ghi chu ve zustand + SSR: zustand v5 truyen
 * `() => selector(api.getInitialState())` lam server snapshot cho
 * useSyncExternalStore, nen renderToStaticMarkup CHI thay state BAN
 * DAU, khong thay setState() sau do. Test nay vi vay prime truc tiep
 * object initial state (chi trong file test nay, khoi phuc sau moi
 * test) thay vi goi setDecisionPanel/setLanguage/setRightTab.
 */
const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);

function fullView(): DecisionPanelView {
  return {
    symbol: "XAUUSD",
    entryTimeframe: "M1",
    running: true,
    price: 2648.5,
    light: "green",
    sourceLabel: "Twelve Data",
    lastWsClose: null,
    circuitBreaker: null,
    marketClosed: false,
    decision: "WAIT",
    buyScore: null,
    sellScore: null,
    breakdownBuy: null,
    breakdownSell: null,
    breakdownAllowed: false,
    applicableGroups: [],
    regime: { entry: null, setup: null, trend: null },
    reasons: [],
    invalidation: null,
    tradePlan: null,
    explanation: null,
    aiExplanation: null,
    setupExplain: null,
    setupState: "NONE",
    hysteresisApplied: false,
    mtfConflict: null,
    riskAccount: {
      source: "paper",
      label: "Tài khoản rủi ro: Paper Trading (vốn giả lập 10.000 USD)",
      warning: null,
      enforced: false,
    },
    dataQuality: {
      provider: "twelvedata",
      dataAgeSec: 3,
      stale: false,
      hasUnpatchedGap: false,
      providerDown: false,
      spread: null,
      spreadAbnormal: false,
      spreadAtrRatio: null,
      volumeKind: "tick",
      volumeUnusable: false,
    },
    fingerprint: {
      dataSource: "twelvedata",
      fromTs: T0 - 1440 * 60_000,
      toTs: T0,
      candleCount: 1440,
    },
    warmup: [
      {
        tf: "H1",
        closedCount: 600,
        required: 600,
        ready: true,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
      {
        tf: "H4",
        closedCount: 600,
        required: 600,
        ready: true,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
      {
        tf: "D1",
        closedCount: 600,
        required: 600,
        ready: true,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
    ],
    warmupRetrying: false,
    historyFailed: false,
    m1Retrying: false,
    m1AutoRetryPending: false,
    volume: {
      kind: "tick",
      lastVolume: 1234,
      zeroVolumeShare: 0.05,
      unusable: false,
      obv: 123456,
      mfi: 62.5,
      cmf: null,
    },
    credit: {
      hasKey: true,
      used: 32,
      remaining: 768,
      cap: 800,
      nearCap: false,
      exceeded: false,
      silverPoll: {
        lastPollAtMs: T0,
        nextPollAtMs: T0 + 180_000,
        stoppedReason: "none",
      },
    },
    risk: {
      riskPct: 0.01,
      dailyLossLimitPct: 0.02,
      drawdownLimitPct: 0.1,
      maxOpenPositions: 3,
      newsPauseMin: 15,
      killSwitchOn: false,
    },
    openPositionsSameDirection: 0,
    contractSpec: { present: false, source: null, verifiedByUser: false },
    macro: null,
    spotCheck: null,
    fundingOi: [],
    conditionAlerts: [{ ruleId: "r1", ruleName: "Test rule", state: "ARMED", enabled: true }],
  };
}

function emptyView(): DecisionPanelView {
  return {
    symbol: "XAUUSD",
    entryTimeframe: "M9",
    running: false,
    price: null,
    light: "red",
    sourceLabel: "—",
    lastWsClose: null,
    circuitBreaker: null,
    marketClosed: false,
    decision: "WAIT",
    buyScore: null,
    sellScore: null,
    breakdownBuy: null,
    breakdownSell: null,
    breakdownAllowed: false,
    applicableGroups: [],
    regime: { entry: null, setup: null, trend: null },
    reasons: [],
    invalidation: null,
    tradePlan: null,
    explanation: null,
    aiExplanation: null,
    setupExplain: null,
    setupState: "NONE",
    hysteresisApplied: false,
    mtfConflict: null,
    riskAccount: {
      source: "paper",
      label: "Tài khoản rủi ro: Paper Trading (vốn giả lập 10.000 USD)",
      warning: null,
      enforced: false,
    },
    dataQuality: null,
    fingerprint: null,
    warmup: [
      {
        tf: "H1",
        closedCount: 0,
        required: 600,
        ready: false,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
      {
        tf: "H4",
        closedCount: 0,
        required: 600,
        ready: false,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
      {
        tf: "D1",
        closedCount: 0,
        required: 600,
        ready: false,
        failed: false,
        short: false,
        shortRetryPending: false,
        lastError: null,
      },
    ],
    warmupRetrying: false,
    historyFailed: false,
    m1Retrying: false,
    m1AutoRetryPending: false,
    volume: null,
    credit: {
      hasKey: false,
      used: 0,
      remaining: 800,
      cap: 800,
      nearCap: false,
      exceeded: false,
      silverPoll: { lastPollAtMs: null, nextPollAtMs: null, stoppedReason: "none" },
    },
    risk: null,
    openPositionsSameDirection: 0,
    contractSpec: { present: false, source: null, verifiedByUser: false },
    macro: null,
    spotCheck: null,
    fundingOi: [],
    conditionAlerts: [],
  };
}

/** Cac token trinh bay diem/thiet lap MUA/BAN — khong duoc xuat hien. */
const FORBIDDEN = ["BUY", "SELL", "Trade Plan", "81,2", "81.2", "/100"];

function expectNoForbidden(html: string): void {
  // V11-6: cau empty-state nguyen van R5 ("No qualified BUY/SELL setup
  // today" / "Hom nay chua co thiet lap MUA/BAN dat chuan nao") noi KHONG
  // co thiet lap — phu dinh, khong phai trinh bay thiet lap — nen loai
  // truoc khi kiem (cung nguyen tac cat phu dinh cua wording guard).
  const cleaned = html
    .replaceAll(STRINGS["vi"]["empty.noSetupToday"] as string, "")
    .replaceAll(STRINGS["en"]["empty.noSetupToday"] as string, "");
  for (const token of FORBIDDEN) {
    expect(cleaned, `khong duoc chua "${token}"`).not.toContain(token);
  }
}

/** Prime state ban dau ma SSR doc (xem ghi chu dau file). */
function primeInitial(opts: {
  view?: DecisionPanelView | null;
  language?: "vi" | "en";
  rightTab?: "watchlist" | "signals";
  symbol?: string;
}): void {
  const initial = useAppStore.getInitialState();
  initial.language = opts.language ?? "vi";
  initial.decisionPanels = opts.view ? { [opts.symbol ?? "XAUUSD"]: opts.view } : {};
  initial.rightTab = opts.rightTab ?? "watchlist";
}

function restoreInitial(): void {
  const initial = useAppStore.getInitialState();
  initial.language = "vi";
  initial.decisionPanels = {};
  initial.rightTab = "watchlist";
}

/** Cac key decision.* ma DecisionPanel.tsx dung (grep tu component). */
const DECISION_KEYS = [
  "noData",
  "marketClosed",
  "marketOpen",
  "wait",
  "dataQuality",
  "provider",
  "dataAge",
  "stale",
  "fresh",
  "spread",
  "noSpread",
  "candles",
  "gapUnpatched",
  "providerDown",
  "wsLastClose",
  "wsCloseUnknown",
  "wsCloseCodeWord",
  "wsCloseAt",
  "wsCloseAttempt",
  "wsCloseCode.1000",
  "wsCloseCode.1001",
  "wsCloseCode.1006",
  "wsCloseCode.1008",
  "wsCloseCode.1011",
  "wsCloseCode.1012",
  "wsCloseCode.1013",
  "circuitOpen",
  "warmup",
  "warmupFailed",
  "warmupShort",
  "warmupShortRetrying",
  "m1HistoryFailed",
  "m1HistoryFailedNoRetry",
  "retryM1",
  "retryingM1",
  "retryHtf",
  "retryingHtf",
  "volume",
  "tickVolumeTip",
  "obvUnavailable",
  "mfiUnavailable",
  "cmfUnavailable",
  "credit",
  "noKey",
  "creditUsed",
  "creditRemaining",
  "creditNearCap",
  "creditExceeded",
  "silverPoll",
  "silverPollNever",
  "silverPollLast",
  "silverPollNext",
  "silverKeyError",
  "risk",
  "riskPerTrade",
  "dailyLoss",
  "maxPositions",
  "newsPause",
  "minutes",
  "killSwitch",
  "killSwitchOn",
  "killSwitchOff",
  "contractSpec",
  "contractSpecMissing",
  "contractSpecPresent",
  "contractSpecPreset",
  "conditionAlerts",
  "conditionExplain",
  "noConditionAlerts",
  "ruleDisabled",
  "m1note",
  "m1noteTip",
  "contextualWarnings",
  "macroTitle",
  "macroTreasury10y",
  "macroFedFunds",
  "macroCpi12m",
  "macroUnemployment",
  "macroPrevious",
  "macroChangeUnit",
  "macroDataDate",
  "macroAlertPrefix",
  "spotCheckTitle",
  "spotCheckGoldApi",
  "spotCheckCoinGecko",
  "spotDiff",
  "spotVsMain",
  "spotChange24h",
  "spotDivergenceAlert",
  // Giai thich Decision Engine trong app (R5 ban cuoi 2026-12-12).
  "howToReadTitle",
  "intro",
  "introAi",
  "inputsTitle",
  "input.priceHistory",
  "input.indicators",
  "input.supportResistance",
  "input.volume",
  "input.volatilitySpread",
  "input.riskAccount",
  "input.context",
  "statesTitle",
  "stateLabel.warmup",
  "stateLabel.wait",
  "stateLabel.pre",
  "stateLabel.confirmed",
  "stateLabel.cancelled",
  "stateLabel.noTrade",
  "stateLabel.noData",
  "stateWarmupMeaning",
  "stateWaitMeaning",
  "statePreNote",
  "stateConfirmedNote",
  "stateCancelNext",
  "stateNoTradeMeaning",
  "stateNoDataMeaning",
  "stateChangeNote",
  "regimeExplain",
  "scoreHowItWorks",
  "scoreGroupTip.trend",
  "scoreGroupTip.momentum",
  "scoreGroupTip.structure",
  "scoreGroupTip.volume",
  "scoreGroupTip.volatility",
  "scoreGroupTip.mtf",
  "tradePlanExplain",
  "planTip.entry",
  "planTip.stopLoss",
  "planTip.takeProfit",
  "planTip.rr",
  "planTip.sizeRisk",
  "planTip.expiry",
  "planTip.costs",
  "planTip.hitRate",
  "alertsExplain",
  "onboarding1",
  "onboarding2",
  "onboarding3",
  "onboardingDismiss",
  "fundingTitle",
  "fundingRate",
  "fundingNext",
  "fundingOi",
  "fundingNote",
  "fundingExtreme",
];

describe("DecisionPanel render V11-3", () => {
  beforeEach(() => {
    primeInitial({ view: fullView() });
  });
  afterEach(() => {
    restoreInitial();
  });

  it("vi: hien WAIT + cac muc du lieu that, dung tu ngu R5 nguyen van", () => {
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("CHỜ — chưa có quyết định");
    // V11-6: waitExplain cu da thay bang copy empty-state (WAIT khong diem,
    // khong ly do -> "hom nay chua co thiet lap").
    expect(html).toContain(
      "Hôm nay chưa có thiết lập MUA/BÁN đạt chuẩn nào. Đây là bình thường — CHỜ cũng là một quyết định.",
    );
    expect(html).toContain("Chất lượng dữ liệu");
    expect(html).toContain("Twelve Data");
    expect(html).toContain("không có dữ liệu spread");
    expect(html).toContain("Tick volume");
    expect(html).toContain("Không khả dụng"); // CMF luon "Không khả dụng" (D-24)
    expect(html).toContain("Poll bạc");
    expect(html).toContain("Rủi ro");
    expect(html).toContain("Chưa có thông số hợp đồng đã xác nhận");
    expect(html).toContain("Cảnh báo điều kiện");
    expect(html).toContain(
      "Đây là cảnh báo theo quy tắc bạn tự dựng. Nó không phải thiết lập MUA/BÁN đạt chuẩn, không có điểm số và không có kế hoạch giao dịch kèm theo.",
    );
    expect(html).toContain("Test rule");
    expect(html).toContain("Khung M1 chỉ báo trước tối đa 30 giây");
    expectNoForbidden(html);
  });

  it("en: hien WAIT + cac muc, khong co token BUY/SELL/Trade Plan/diem so", () => {
    primeInitial({ view: fullView(), language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("WAIT — no decision yet");
    expect(html).toContain("Condition alerts");
    expect(html).toContain("no spread data");
    expect(html).toContain("On M1, the early warning is at most 30 seconds");
    expectNoForbidden(html);
  });

  it("trang thai trong: hien 'chua co' trung thuc, van khong co token cam", () => {
    primeInitial({ view: emptyView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("CHỜ — chưa có quyết định");
    expect(html).toContain("Chưa có dữ liệu cho mã này");
    expect(html).toContain("Chưa có key Twelve Data — không tính credit");
    expect(html).toContain("Chưa có cảnh báo điều kiện cho mã này");
    expect(html).not.toContain("Khung M1 chỉ báo trước tối đa 30 giây"); // khung M9
    expectNoForbidden(html);
  });

  it("slice H1/D1 §10 (c) T3: khung fail -> nut 'Tai lai lich su' + ly do; dang retry -> disabled", () => {
    // Khong co khung fail: khong co nut.
    const htmlOk = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlOk).not.toContain("Tải lại lịch sử");
    const failedView: DecisionPanelView = {
      ...fullView(),
      warmup: [
        {
          tf: "H1",
          closedCount: 0,
          required: 600,
          ready: false,
          failed: true,
          short: false,
          shortRetryPending: false,
          lastError: "fake history 1h loi",
        },
        {
          tf: "H4",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
        {
          tf: "D1",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
      ],
      warmupRetrying: false,
    };
    primeInitial({ view: failedView });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("chưa tải được lịch sử H1");
    expect(html).toContain("H1: fake history 1h loi");
    expect(html).toContain("Tải lại lịch sử");
    expect(html).not.toContain("đang tải lại...");
    // Dang retry: nut doi nhan + disabled (SSR render "disabled").
    primeInitial({ view: { ...failedView, warmupRetrying: true } });
    const htmlRetrying = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlRetrying).toContain("đang tải lại...");
    expect(htmlRetrying).toContain("disabled");
  });

  it("D-WARM-03: khung short -> dong giai thich + nut 'Tai lai lich su'; dang cho tu thu lai -> them cau 5 phut", () => {
    const shortView: DecisionPanelView = {
      ...fullView(),
      warmup: [
        {
          tf: "H1",
          closedCount: 438,
          required: 600,
          ready: false,
          failed: false,
          short: true,
          shortRetryPending: false,
          lastError: null,
        },
        {
          tf: "H4",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
        {
          tf: "D1",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
      ],
      warmupRetrying: false,
    };
    primeInitial({ view: shortView });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Đã tải H1 438/600 — chưa đủ 600 nến, quyết định chưa chạy.");
    expect(html).not.toContain("Đang thử tải lại sau 5 phút.");
    expect(html).toContain("Tải lại lịch sử");
    // Dang cho tu thu lai: them cau 5 phut.
    const pendingView: DecisionPanelView = {
      ...shortView,
      warmup: shortView.warmup.map((w) => (w.tf === "H1" ? { ...w, shortRetryPending: true } : w)),
    };
    primeInitial({ view: pendingView });
    const htmlPending = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlPending).toContain("Đang thử tải lại sau 5 phút.");
    expect(htmlPending).toContain("Tải lại lịch sử");
  });

  it("D-WARM-03 (en): khung short hien cau tieng Anh, khong con chuoi Viet o dong warm-up", () => {
    const shortView: DecisionPanelView = {
      ...fullView(),
      warmup: [
        {
          tf: "H1",
          closedCount: 438,
          required: 600,
          ready: false,
          failed: false,
          short: true,
          shortRetryPending: true,
          lastError: null,
        },
        {
          tf: "H4",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
        {
          tf: "D1",
          closedCount: 600,
          required: 600,
          ready: true,
          failed: false,
          short: false,
          shortRetryPending: false,
          lastError: null,
        },
      ],
      warmupRetrying: false,
    };
    primeInitial({ view: shortView, language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(
      "Loaded H1 438/600 — not enough 600 candles yet, no decision yet. Retrying in 5 minutes.",
    );
    expect(html).not.toContain("chưa đủ 600 nến");
  });

  it("D-WARM-04: M1 preload loi -> note + nut 'Tai lai lich su M1'; dang retry -> disabled", () => {
    // Khong loi M1: khong co note/nut.
    const htmlOk = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlOk).not.toContain("Chưa tải được lịch sử M1");
    expect(htmlOk).not.toContain("Tải lại lịch sử M1");
    // Con luot tu thu: note dai ("dang thu tai lai").
    primeInitial({
      view: { ...fullView(), historyFailed: true, m1Retrying: false, m1AutoRetryPending: true },
    });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Chưa tải được lịch sử M1 — đang thử tải lại.");
    expect(html).toContain("Tải lại lịch sử M1");
    expect(html).not.toContain("đang tải lại M1...");
    primeInitial({
      view: { ...fullView(), historyFailed: true, m1Retrying: true, m1AutoRetryPending: true },
    });
    const htmlRetrying = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlRetrying).toContain("đang tải lại M1...");
    expect(htmlRetrying).toContain("disabled");
  });

  it("D-WARM-04 (R5 §4): M1 het luot tu thu -> note ngan, khong con 'dang thu tai lai'; nut tay van hien", () => {
    // Da het luot (khong timer dang cho, khong luot dang chay): note
    // ngan — khong hua hen mot luot thu khong bao gio den.
    primeInitial({
      view: { ...fullView(), historyFailed: true, m1Retrying: false, m1AutoRetryPending: false },
    });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Chưa tải được lịch sử M1.");
    expect(html).not.toContain("đang thử tải lại");
    expect(html).toContain("Tải lại lịch sử M1");
    // EN: cau ngan tuong ung, cung khong co "retrying".
    primeInitial({
      view: { ...fullView(), historyFailed: true, m1Retrying: false, m1AutoRetryPending: false },
      language: "en",
    });
    const htmlEn = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlEn).toContain("M1 history not loaded yet.");
    expect(htmlEn).not.toContain("retrying");
    expect(htmlEn).toContain("Reload M1 history");
    // Con luot (EN): note dai co "retrying".
    primeInitial({
      view: { ...fullView(), historyFailed: true, m1Retrying: false, m1AutoRetryPending: true },
      language: "en",
    });
    const htmlEnPending = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlEnPending).toContain("M1 history not loaded yet — retrying.");
    expect(htmlEnPending).toContain("Reload M1 history");
  });

  it("i18n: moi key decision.* dung trong component deu co du vi+en, khong lech tap", () => {
    for (const key of DECISION_KEYS) {
      const full = `decision.${key}`;
      const vi = (STRINGS.vi as Record<string, string>)[full];
      const en = (STRINGS.en as Record<string, string>)[full];
      expect(vi, `thieu vi: ${full}`).toBeTruthy();
      expect(en, `thieu en: ${full}`).toBeTruthy();
    }
    const viKeys = Object.keys(STRINGS.vi).filter((k) => k.startsWith("decision."));
    const enKeys = Object.keys(STRINGS.en).filter((k) => k.startsWith("decision."));
    expect([...viKeys].sort()).toEqual([...enKeys].sort());
    expect((STRINGS.vi as Record<string, string>)["panel.decision"]).toBe("Quyết định");
    expect((STRINGS.en as Record<string, string>)["panel.decision"]).toBe("Decision");
  });

  it("hotfix WS: dong socket dong lan cuoi + breaker hien dung (vi)", () => {
    const view = fullView();
    view.lastWsClose = { code: 1006, reason: "", atMs: T0, attempt: 3 };
    view.circuitBreaker = { remainingSec: 42 };
    view.light = "yellow";
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Socket đóng lần cuối");
    // T0 = 2026-12-09 12:00 UTC = 19:00:00 gio Viet Nam.
    expect(html).toContain("mã 1006 (đóng bất thường) lúc 19:00:00, lần thử 3");
    expect(html).toContain("WS tạm dừng — quá nhiều lần rớt liên tiếp, thử lại tự động");
    expect(html).toContain("42 s");
    expectNoForbidden(html);
  });

  it("hotfix WS: dong socket dong lan cuoi + breaker hien dung (en)", () => {
    const view = fullView();
    view.lastWsClose = { code: 1011, reason: "server error", atMs: T0, attempt: 1 };
    view.circuitBreaker = { remainingSec: 7 };
    primeInitial({ view, language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Last socket close");
    expect(html).toContain("code 1011 (server error) at 19:00:00, attempt 1");
    expect(html).toContain("WS paused — too many consecutive drops, retrying automatically");
    expect(html).toContain("7 s");
    expectNoForbidden(html);
  });

  it("hotfix WS: khong co lastWsClose/breaker thi khong hien dong chan doan", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain("Socket đóng lần cuối");
    expect(html).not.toContain("WS tạm dừng");
    expectNoForbidden(html);
  });
});

describe("DecisionPanel — V11-6 §2.3 + empty-state + footer", () => {
  beforeEach(() => {
    primeInitial({ view: fullView() });
  });
  afterEach(() => {
    restoreInitial();
  });

  it("§2.3: spread/ATR > 1 + HIGH_VOLATILITY + 2 vi the cung huong -> hien 3 canh bao", () => {
    const view = fullView();
    if (view.dataQuality !== null) view.dataQuality.spreadAtrRatio = 1.5;
    view.regime = { entry: "HIGH_VOLATILITY", setup: null, trend: null };
    view.openPositionsSameDirection = 2;
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Cảnh báo theo bối cảnh");
    expect(html).toContain("Spread đang cao so với biến động (spread/ATR: 1.50)");
    expect(html).toContain("Biến động đang tăng mạnh.");
    expect(html).toContain("Bạn đang có 2 vị thế cùng hướng");
    expect(html).not.toContain("Giới hạn lỗ ngày");
    expectNoForbidden(html);
  });

  it("§2.3: khong co dieu kien -> khong hien muc canh bao; spread/ATR thieu -> an hang spread", () => {
    const view = fullView();
    if (view.dataQuality !== null) view.dataQuality.spreadAtrRatio = null;
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain("Cảnh báo theo bối cảnh");
    expect(html).not.toContain("Spread đang cao");
  });

  it("§2.3: cham gioi han lo ngay + drawdown -> hien ca 2, drawdown khong co thoi diem reset", () => {
    const view = fullView();
    view.reasons = ["RISK_DAILY_LOSS", "RISK_DRAWDOWN"];
    if (view.risk !== null) {
      view.risk.dailyLossLimitPct = 0.02;
      view.risk.drawdownLimitPct = 0.1;
    }
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Bạn đã chạm giới hạn lỗ ngày (2%). Hệ thống chặn tín hiệu mới cho tới");
    expect(html).toContain(
      "Bạn đã chạm giới hạn sụt giảm (10%). Hệ thống chặn tín hiệu mới cho tới khi vốn hồi phục.",
    );
    expectNoForbidden(html);
  });

  it("empty-state: WAIT co ly do -> longWait; NO_TRADE + GATE_DATA -> du lieu gian doan", () => {
    const waiting = fullView();
    waiting.reasons = ["MTF_CONFLICT"];
    primeInitial({ view: waiting });
    const htmlWait = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlWait).toContain("Hệ thống đang CHỜ vì Xung đột đa khung.");
    expect(htmlWait).toContain("Bạn không bỏ lỡ gì khi điều kiện chưa rõ.");

    const noTrade = fullView();
    noTrade.decision = "NO_TRADE";
    noTrade.reasons = ["GATE_DATA"];
    primeInitial({ view: noTrade });
    const htmlNoTrade = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(htmlNoTrade).toContain(
      "Dữ liệu đang gián đoạn — GoldPulse không đoán khi không có dữ liệu.",
    );
    expectNoForbidden(htmlNoTrade);
  });

  it("footer: disclaimer ngan §2.1 + nut mo lai huong dan", () => {
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(
      "GoldPulse là công cụ hỗ trợ ra quyết định, không phải dịch vụ khuyến nghị đầu tư cho cá nhân. Mọi quyết định giao dịch là của bạn. Kết quả quá khứ không đảm bảo kết quả tương lai.",
    );
    expect(html).toContain("Xem lại hướng dẫn người mới");
    expectNoForbidden(html);
  });
});

describe("RightPanel — tab doi ten 'Quyet dinh', khong them tab thu 7 (B38)", () => {
  beforeEach(() => {
    primeInitial({ view: fullView(), rightTab: "signals" });
  });
  afterEach(() => {
    restoreInitial();
  });

  it("tab 'Quyet dinh' hien Decision Panel o tren cung; du 6 tab, khong con 'Luong tin hieu'", () => {
    const html = renderToStaticMarkup(createElement(RightPanel));
    for (const label of ["Theo dõi", "Quyết định", "Cảnh báo", "Backtest", "Lệnh", "Nhật ký"]) {
      expect(html, `thieu tab "${label}"`).toContain(label);
    }
    expect(html).not.toContain("Luồng tín hiệu");
    expect(html).toContain("CHỜ — chưa có quyết định");
    expectNoForbidden(html);
  });
});

/**
 * Dong giai thich duoi canh bao (R5 2026-12-06, Founder duyet huong (a)):
 * 4 truong hop PRE/CONFIRMED x Tang/Giam, vi+en — dong moi hien NGAY DUOI
 * tieu de thiet lap (truoc cac dong diem so), F4 giu nguyen o vi tri cu
 * (duoi diem so). Khong dung expectNoForbidden o day: fixture thiet lap
 * co diem so that (81,2/100, BUY/SELL) nen cac token do hien dung.
 */
describe("DecisionPanel — dong giai thich duoi canh bao (R5 2026-12-06)", () => {
  afterEach(() => {
    restoreInitial();
  });

  function setupView(opts: {
    decision: "BUY" | "SELL";
    setupState: "PRE" | "CONFIRMED";
    language: "vi" | "en";
  }): DecisionPanelView {
    const view = fullView();
    const lang = opts.language;
    view.decision = opts.decision;
    view.buyScore = 81.2;
    view.sellScore = 69.4;
    view.setupState = opts.setupState;
    const f4Key =
      opts.setupState === "PRE"
        ? opts.decision === "BUY"
          ? "decision.explanationBuyPre"
          : "decision.explanationSellPre"
        : opts.decision === "BUY"
          ? "decision.explanationBuyConfirmed"
          : "decision.explanationSellConfirmed";
    const explainKey =
      opts.setupState === "PRE"
        ? opts.decision === "BUY"
          ? "decision.explainPreUp"
          : "decision.explainPreDown"
        : opts.decision === "BUY"
          ? "decision.explainConfirmedUp"
          : "decision.explainConfirmedDown";
    view.explanation = STRINGS[lang][f4Key] as string;
    view.setupExplain = STRINGS[lang][explainKey] as string;
    return view;
  }

  it.each([
    { decision: "BUY", setupState: "PRE", language: "vi" },
    { decision: "SELL", setupState: "PRE", language: "en" },
    { decision: "BUY", setupState: "CONFIRMED", language: "en" },
    { decision: "SELL", setupState: "CONFIRMED", language: "vi" },
  ] as const)(
    "dong moi hien dung nguyen van + truoc diem so, F4 van o sau diem so ($decision $setupState $language)",
    ({ decision, setupState, language }) => {
      const view = setupView({ decision, setupState, language });
      primeInitial({ view, language });
      const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
      // renderToStaticMarkup escape dau ' thanh &#x27; — giai ma truoc khi so
      // sanh nguyen van (chuoi EN PRE co "don't").
      const text = html
        .replaceAll("&#x27;", "'")
        .replaceAll("&quot;", '"')
        .replaceAll("&amp;", "&");
      const explainKey =
        setupState === "PRE"
          ? decision === "BUY"
            ? "decision.explainPreUp"
            : "decision.explainPreDown"
          : decision === "BUY"
            ? "decision.explainConfirmedUp"
            : "decision.explainConfirmedDown";
      const f4Key =
        setupState === "PRE"
          ? decision === "BUY"
            ? "decision.explanationBuyPre"
            : "decision.explanationSellPre"
          : decision === "BUY"
            ? "decision.explanationBuyConfirmed"
            : "decision.explanationSellConfirmed";
      const explainText = STRINGS[language][explainKey] as string;
      const f4Text = STRINGS[language][f4Key] as string;
      const buyScoreLabel = STRINGS[language]["decision.buyScore"] as string;
      const sellScoreLabel = STRINGS[language]["decision.sellScore"] as string;
      expect(text).toContain(explainText);
      expect(text).toContain(f4Text);
      // Dong moi truoc dong diem MUA; F4 sau dong diem BAN.
      expect(text.indexOf(explainText)).toBeLessThan(text.indexOf(buyScoreLabel));
      expect(text.indexOf(f4Text)).toBeGreaterThan(text.indexOf(sellScoreLabel));
    },
  );

  it("khong co thiet lap (setupExplain null) thi khong hien dong moi", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain(STRINGS["vi"]["decision.explainPreUp"] as string);
    expect(html).not.toContain(STRINGS["vi"]["decision.explainConfirmedUp"] as string);
    expectNoForbidden(html);
  });
});

describe("DecisionPanel — muc AI giai thich (AI-ADV giai doan A)", () => {
  afterEach(() => {
    restoreInitial();
  });

  it("vi: co aiExplanation thi hien muc + dong + nhan bat buoc + dong so do", () => {
    const view = fullView();
    view.decision = "BUY";
    view.buyScore = 81.2;
    view.sellScore = 34.5;
    view.aiExplanation = [
      "Quyết định là MUA — điểm MUA 81,2 cao hơn điểm BÁN 34,5.",
      "Regime khung vào lệnh: xu hướng tăng (độ tin cậy 90/100).",
    ];
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("AI giải thích");
    expect(html).toContain("Quyết định là MUA — điểm MUA 81,2 cao hơn điểm BÁN 34,5.");
    expect(html).toContain("Regime khung vào lệnh: xu hướng tăng (độ tin cậy 90/100).");
    expect(html).toContain("Không phải khuyến nghị đầu tư.");
    expect(html).toContain(
      "Độ chính xác đo được: 40,7% (held-out, +2,66 điểm so với đoán lớp đa số) — chưa đạt chuẩn 80% để làm tín hiệu.",
    );
  });

  it("en: muc AI giai thich bang tieng Anh", () => {
    const view = fullView();
    view.decision = "BUY";
    view.buyScore = 81.2;
    view.sellScore = 34.5;
    view.aiExplanation = [
      "The decision is BUY — the BUY score 81.2 is higher than the SELL score 34.5.",
    ];
    primeInitial({ view, language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("AI explanation");
    expect(html).toContain("Not investment advice.");
    expect(html).toContain(
      "Measured accuracy: 40.7% (held-out, +2.66 pts vs majority-class baseline) — below the 80% bar for signals.",
    );
  });

  it("aiExplanation null thi khong hien muc AI giai thich", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain("AI giải thích");
    expect(html).not.toContain("Không phải khuyến nghị đầu tư.");
  });

  it("key ai.* du vi+en", () => {
    for (const key of ["ai.explanationTitle", "ai.notInvestmentAdvice", "ai.accuracyNote"]) {
      expect(STRINGS.vi[key], `thieu vi: ${key}`).toBeTruthy();
      expect(STRINGS.en[key], `thieu en: ${key}`).toBeTruthy();
    }
  });
});

describe("DecisionPanel — the Boi canh vi mo FRED (SRC-MAP lat 1, R3 §3.2)", () => {
  afterEach(() => {
    restoreInitial();
  });

  function macroView(): DecisionPanelView {
    const view = fullView();
    view.macro = {
      treasury10y: { value: 4.32, previous: 4.28, change: 0.04, date: "2026-12-10" },
      fedFunds: { value: 4.08, previous: 4.33, change: -0.25, date: "2026-11-01" },
      cpi12m: { value: 2.7, previous: 2.9, change: -0.2, date: "2026-10-01" },
      unemployment: { value: 4.2, previous: 4.1, change: 0.1, date: "2026-11-01" },
    };
    return view;
  }

  it("vi: hien the + 4 chi so + ky truoc + ngay so lieu + attribution FRED", () => {
    primeInitial({ view: macroView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Bối cảnh vĩ mô");
    expect(html).toContain("Lợi suất trái phiếu Mỹ 10 năm");
    expect(html).toContain("4,32%");
    expect(html).toContain("kỳ trước 4,28% (+0,04 điểm %)");
    expect(html).toContain("Lãi suất Fed");
    expect(html).toContain("Lạm phát CPI 12 tháng");
    expect(html).toContain("2,7%");
    expect(html).toContain("Tỷ lệ thất nghiệp Mỹ");
    expect(html).toContain("số liệu ngày 10/12/2026");
    expect(html).toContain("Source: Federal Reserve Bank of St. Louis (FRED)");
  });

  it("en: hien the bang tieng Anh + attribution", () => {
    primeInitial({ view: macroView(), language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Macro context");
    expect(html).toContain("US 10-year Treasury yield");
    expect(html).toContain("4.32%");
    expect(html).toContain("previous 4.28% (+0.04 pp)");
    expect(html).toContain("CPI inflation (12-month)");
    expect(html).toContain("data as of 10 Dec 2026");
    expect(html).toContain("Source: Federal Reserve Bank of St. Louis (FRED)");
  });

  it("khong du lieu (macro null) -> khong the, khong attribution", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain("Bối cảnh vĩ mô");
    expect(html).not.toContain("Federal Reserve Bank of St. Louis");
  });
});

describe("DecisionPanel — dong doi chieu spot (SRC-MAP lat 2, R3 §3.3/§3.4)", () => {
  afterEach(() => {
    restoreInitial();
  });

  function goldSpotView(): DecisionPanelView {
    const view = fullView();
    view.spotCheck = {
      symbol: "XAUUSD",
      spotSource: "goldApi.dev",
      mainSource: "Twelve Data",
      spotPrice: 3788.5,
      mainPrice: 3788.7,
      diff: -0.2,
      diffPct: (-0.2 / 3788.7) * 100,
      change24hPct: null,
      polledAtMs: new Date(2026, 11, 11, 12, 4, 30).getTime(),
    };
    return view;
  }

  function cryptoSpotView(): DecisionPanelView {
    const view = fullView();
    view.symbol = "BTCUSDT";
    view.spotCheck = {
      symbol: "BTCUSDT",
      spotSource: "CoinGecko",
      mainSource: "Binance",
      spotPrice: 96950,
      mainPrice: 97000,
      diff: -50,
      diffPct: (-50 / 97000) * 100,
      change24hPct: 1.25,
      polledAtMs: new Date(2026, 11, 11, 12, 4, 30).getTime(),
    };
    return view;
  }

  it("vi vang: hien spot + lech co dau + % + nguon chinh + gio poll", () => {
    primeInitial({ view: goldSpotView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Đối chiếu giá");
    expect(html).toContain("Spot đối chiếu (goldApi.dev)");
    expect(html).toContain("3.788,5 — lệch -0,2 (-0,01%) so với Twelve Data · 12:04:30");
    expect(html).not.toContain("Data provided by CoinGecko");
  });

  it("en vang: hien bang tieng Anh", () => {
    primeInitial({ view: goldSpotView(), language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Price cross-check");
    expect(html).toContain("Cross-check spot (goldApi.dev)");
    expect(html).toContain("3,788.5 — difference -0.2 (-0.01%) vs Twelve Data · 12:04:30");
  });

  it("vi coin: lech so voi Binance + thay doi 24 gio + attribution CoinGecko", () => {
    primeInitial({ view: cryptoSpotView(), symbol: "BTCUSDT" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "BTCUSDT" }));
    expect(html).toContain("Giá đối chiếu (CoinGecko)");
    expect(html).toContain("so với Binance");
    expect(html).toContain("24 giờ +1,3%");
    expect(html).toContain("Data provided by CoinGecko");
  });

  it("khong du lieu (spotCheck null) -> khong muc doi chieu", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).not.toContain("Đối chiếu giá");
    expect(html).not.toContain("goldApi.dev");
  });
});

describe("DecisionPanel — giai thich Decision Engine (R5 2026-12-12)", () => {
  afterEach(() => {
    restoreInitial();
  });

  it("vi WAIT: dong y nghia + ban lam gi duoi trang thai; muc Cach doc tab nay thu gon", () => {
    primeInitial({ view: fullView() });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.vi["decision.stateWaitMeaning"]);
    expect(html).toContain("Cách đọc tab này");
    expect(html).toContain('aria-expanded="false"');
    // Thu gon: noi dung mo rong chua render (ke ca dong AI 40,7%).
    expect(html).not.toContain(STRINGS.vi["decision.intro"]);
    expect(html).not.toContain(STRINGS.vi["decision.introAi"]);
  });

  it("en WAIT: meaning line + How to read this tab collapsed", () => {
    primeInitial({ view: fullView(), language: "en" });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.en["decision.stateWaitMeaning"]);
    expect(html).toContain("How to read this tab");
  });

  it("INSUFFICIENT_DATA -> dong warm-up; NO_TRADE -> dong khong giao dich", () => {
    const warm = fullView();
    warm.decision = "INSUFFICIENT_DATA";
    primeInitial({ view: warm });
    let html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.vi["decision.stateWarmupMeaning"]);

    const blocked = fullView();
    blocked.decision = "NO_TRADE";
    primeInitial({ view: blocked });
    html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.vi["decision.stateNoTradeMeaning"]);
  });

  it("PRE/CONFIRMED: giu setupExplain cu + them ghi chu R5 §3", () => {
    const pre = fullView();
    pre.decision = "BUY";
    pre.setupState = "PRE";
    pre.setupExplain = "Dong giai thich cu";
    primeInitial({ view: pre });
    let html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain("Dong giai thich cu");
    expect(html).toContain(STRINGS.vi["decision.statePreNote"]);

    const confirmed = fullView();
    confirmed.decision = "BUY";
    confirmed.setupState = "CONFIRMED";
    confirmed.setupExplain = "Dong giai thich cu";
    primeInitial({ view: confirmed });
    html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.vi["decision.stateConfirmedNote"]);
  });

  it("khong co view: dong chua co du lieu + y nghia + muc Cach doc tab nay", () => {
    primeInitial({ view: null });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(STRINGS.vi["decision.stateNoDataMeaning"]);
    expect(html).toContain("Cách đọc tab này");
  });

  it("co diem: tooltip diem so + tooltip nhom diem (title)", () => {
    const view = fullView();
    view.buyScore = 60;
    view.sellScore = 40;
    view.breakdownAllowed = true;
    view.applicableGroups = ["trend", "momentum", "volume", "structure", "volatility", "mtf"];
    view.breakdownBuy = { trend: 60, momentum: 60, volume: 60, structure: 60, volatility: 60, mtf: 60 };
    view.breakdownSell = { trend: 40, momentum: 40, volume: 40, structure: 40, volatility: 40, mtf: 40 };
    primeInitial({ view });
    const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
    expect(html).toContain(`title="${STRINGS.vi["decision.scoreHowItWorks"]}"`);
    expect(html).toContain(`title="${STRINGS.vi["decision.scoreGroupTip.trend"]}"`);
    expect(html).toContain(`title="${STRINGS.vi["decision.scoreGroupTip.mtf"]}"`);
  });
});
