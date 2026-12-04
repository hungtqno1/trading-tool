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
      { tf: "H1", closedCount: 600, required: 600, ready: true, failed: false },
      { tf: "H4", closedCount: 600, required: 600, ready: true, failed: false },
      { tf: "D1", closedCount: 120, required: 600, ready: false, failed: false },
    ],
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
      maxOpenPositions: 3,
      newsPauseMin: 15,
      killSwitchOn: false,
    },
    contractSpec: { present: false, source: null, verifiedByUser: false },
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
      { tf: "H1", closedCount: 0, required: 600, ready: false, failed: false },
      { tf: "H4", closedCount: 0, required: 600, ready: false, failed: false },
      { tf: "D1", closedCount: 0, required: 600, ready: false, failed: false },
    ],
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
    contractSpec: { present: false, source: null, verifiedByUser: false },
    conditionAlerts: [],
  };
}

/** Cac token trinh bay diem/thiet lap MUA/BAN — khong duoc xuat hien. */
const FORBIDDEN = ["BUY", "SELL", "Trade Plan", "81,2", "81.2", "/100"];

function expectNoForbidden(html: string): void {
  for (const token of FORBIDDEN) {
    expect(html, `khong duoc chua "${token}"`).not.toContain(token);
  }
}

/** Prime state ban dau ma SSR doc (xem ghi chu dau file). */
function primeInitial(opts: {
  view?: DecisionPanelView | null;
  language?: "vi" | "en";
  rightTab?: "watchlist" | "signals";
}): void {
  const initial = useAppStore.getInitialState();
  initial.language = opts.language ?? "vi";
  initial.decisionPanels = opts.view ? { XAUUSD: opts.view } : {};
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
  "waitExplain",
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
    // V11-4b: waitExplain moi (text V11-3 "Decision Engine ở V11-4b..."
    // da loi thoi — Decision Engine chay that, WAIT co nghia la chua du
    // dieu kien chu khong phai "panel chi hien thi du lieu").
    expect(html).toContain(
      "Chưa đủ điều kiện để có thiết lập — điểm chưa đạt ngưỡng, đang chờ thêm dữ liệu, hoặc thiết lập đã bị chặn bởi một cổng kiểm tra.",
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
