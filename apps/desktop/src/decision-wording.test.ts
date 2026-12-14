import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NotificationDispatcher } from "@goldpulse/alerts";
import type { AlertEvent, AlertRule } from "@goldpulse/alerts";
import { DecisionPanel } from "./components/DecisionPanel.js";
import { PlanStatsPanel } from "./components/PlanStatsPanel.js";
import type { PlanStatsView } from "./engine/plan-overlay-view.js";
import { STRINGS } from "./i18n.js";
import { useAppStore } from "./store.js";
import type { DecisionPanelView } from "./engine/decision-panel-view.js";

/**
 * Decision wording guard (V11-4b §10 v1.2 — R5 V12-R5-01 §3, Serious =
 * auto Critical): khong mat hien thi decision nao trinh bay diem nhu
 * xac suat thang ("85% thắng", "tỷ lệ thắng", "xác suất thắng", ...) hay
 * dung tu cam ("chắc thắng", "đảm bảo lợi nhuận", "không thể thua",
 * "dự báo chính xác 100%").
 *
 * Kiem tra tren 3 be mat:
 * (a) toan bo chuoi decision/risk/contract trong i18n (vi+en);
 * (b) output formatDecisionText cua Dispatcher (PRE/CONFIRM/CANCEL,
 *     day du payload diem + Trade Plan + F4 + ly do huy);
 * (c) HTML render cua DecisionPanel voi fixture BUY 81,2 (TC-32,
 *     Volume bi loai — dong "không phải 81,2% thắng" phai vuot qua).
 *
 * Nhan biet phu dinh: truoc khi kiem mau "xac suat thang", cat bo menh
 * de phu dinh "không phải …" / "not a …" toi het cau — vi scoreSubtext
 * va dong TC-32 dung chinh cac tu nay o dang phu dinh ("…không phải
 * xác suất thắng.", "…không phải 81,2% thắng."). Tu cam thi kiem nghiem
 * ngat (khong cat phu dinh) — khong duoc xuat hien du o dang phu dinh.
 *
 * Ghi chu ve zustand + SSR: xem decision-panel.test.ts — prime truc
 * tiep object initial state, khoi phuc sau moi test.
 */

/** Tu cam — khong duoc xuat hien o bat ky mat decision nao. */
const FORBIDDEN_WORDS = [
  "chắc thắng",
  "đảm bảo lợi nhuận",
  "không thể thua",
  "dự báo chính xác 100%",
  "guaranteed profit",
  "can't lose",
  "cannot lose",
  "100% accurate",
  "sure win",
];

/** Mau "diem nhu xac suat thang" — chi cam khi KHONG o trong menh de phu dinh. */
const WIN_PROBABILITY_PATTERNS = [
  "% thắng",
  "tỷ lệ thắng",
  "xác suất thắng",
  "cơ hội thắng",
  "% win",
  "win probability",
  "probability of winning",
  "win rate",
  "chance of winning",
];

/**
 * Cat menh de phu dinh "không phải …" / "not a …" toi het cau.
 * Dau cham thap phan (vd. "81.2") duoc bao ve truoc khi cat — neu
 * khong, regex se dung giua so ("not a 81" bi cat, con ".2% win rate").
 */
function stripNegations(text: string): string {
  const protectedText = text.replace(/(\d)\.(\d)/g, "$1<DEC>$2");
  const stripped = protectedText
    .replace(/không phải[^.!?;\n]*/gi, "")
    // R5 2026-12-12 (giai thich Decision Engine): "Diem 80 khong co
    // nghia 80% thang" / "does not mean an 80% win chance" — phu
    // dinh cung dang, cat toi het cau nhu tren.
    .replace(/không có nghĩa[^.!?;\n]*/gi, "")
    .replace(/does not mean[^.!?;\n]*/gi, "")
    .replace(/not (?:a |an |the )?[^.!?;\n]*/gi, "");
  return stripped.replace(/<DEC>/g, ".");
}

function expectNoForbiddenWords(text: string, where: string): void {
  const lower = text.toLowerCase();
  for (const word of FORBIDDEN_WORDS) {
    expect(lower, `${where}: khong duoc chua tu cam "${word}"`).not.toContain(word);
  }
}

function expectNoWinProbability(text: string, where: string): void {
  const stripped = stripNegations(text).toLowerCase();
  for (const pattern of WIN_PROBABILITY_PATTERNS) {
    expect(
      stripped,
      `${where}: khong duoc trinh bay diem nhu xac suat thang ("${pattern}")`,
    ).not.toContain(pattern);
  }
}

function expectCleanDecisionText(text: string, where: string): void {
  expectNoForbiddenWords(text, where);
  expectNoWinProbability(text, where);
}

/** 4 key F4 phai ton tai, khong rong, o ca 2 ngon ngu (§10.2). */
const F4_KEYS = [
  "decision.explanationBuyPre",
  "decision.explanationBuyConfirmed",
  "decision.explanationSellPre",
  "decision.explanationSellConfirmed",
];

/**
 * 4 key dong giai thich duoi canh bao phai ton tai, khong rong, o ca 2
 * ngon ngu (R5 2026-12-06, Founder duyet huong (a)).
 */
const SETUP_EXPLAIN_KEYS = [
  "decision.explainPreUp",
  "decision.explainPreDown",
  "decision.explainConfirmedUp",
  "decision.explainConfirmedDown",
];

/**
 * Key i18n TPO phai ton tai, khong rong, o ca 2 ngon ngu (§9 TPO-11).
 */
const TPO_KEYS = [
  "planOverlay.tp3",
  "planOverlay.entryExpired",
  "planOverlay.buyMarker",
  "planOverlay.sellMarker",
  "planStats.title",
  "planStats.total",
  "planStats.resultTp1",
  "planStats.subtext",
  "planStats.sample",
  "planStats.runningCancelled",
  "planStats.notEnough",
  "planStats.empty",
  "planStats.legacyTp3",
];

/** Fixture PlanStatsView cho test render (TOTAL 10: 6 TP1 + 4 SL). */
function statsViewFixture(): PlanStatsView {
  return {
    stats: {
      sampleCount: 12,
      total: 10,
      tp1: 6,
      tp2: 2,
      tp3: 1,
      sl: 4,
      tp1Pct: 60,
      tp2Pct: 20,
      tp3Pct: 10,
      slPct: 40,
      showPct: true,
      running: 1,
      cancelled: 1,
      legacyTp3Count: 0,
      sampleFromTs: 1_700_000_000_000,
    },
    symbol: "XAUUSD",
    timeframe: "M15",
    sampleFromDate: "14/11/2023",
  };
}

describe("decision wording guard (V11-4b §10)", () => {
  it("i18n: 4 key F4 ton tai, khong rong, ca vi+en", () => {
    for (const lang of ["vi", "en"] as const) {
      for (const key of F4_KEYS) {
        const value = STRINGS[lang][key];
        expect(value, `${lang}.${key} phai ton tai`).toBeDefined();
        expect(value?.trim().length, `${lang}.${key} khong duoc rong`).toBeGreaterThan(0);
      }
    }
    // F4 tieng Viet phai dung nguyen van R5 §10.2 (khong paraphrase).
    expect(STRINGS["vi"]["decision.explanationBuyPre"]).toBe(
      "Các điều kiện mua đang đồng thuận hơn điều kiện bán. Đây là ứng viên theo quy tắc cửa sổ — chưa phải lệnh.",
    );
    expect(STRINGS["vi"]["decision.explanationBuyConfirmed"]).toBe(
      "Các điều kiện mua đang đồng thuận hơn điều kiện bán. Đây là đã xác nhận theo quy tắc cửa sổ — chưa phải lệnh.",
    );
  });

  it("i18n: 4 key dong giai thich duoi canh bao ton tai, khong rong, ca vi+en", () => {
    for (const lang of ["vi", "en"] as const) {
      for (const key of SETUP_EXPLAIN_KEYS) {
        const value = STRINGS[lang][key];
        expect(value, `${lang}.${key} phai ton tai`).toBeDefined();
        expect(value?.trim().length, `${lang}.${key} khong duoc rong`).toBeGreaterThan(0);
      }
    }
    // Tieng Viet phai dung nguyen van R5 2026-12-06 §3 (Founder duyet
    // huong (a)) — khong paraphrase.
    expect(STRINGS["vi"]["decision.explainPreUp"]).toBe(
      "Các điều kiện đang nghiêng về hướng tăng — phần lớn các điều kiện đều ủng hộ tăng. Đây mới là ứng viên: hệ thống sẽ xác nhận khi nến này đóng mà các điều kiện vẫn giữ nguyên. Bạn chưa cần làm gì, chỉ cần chờ.",
    );
    expect(STRINGS["vi"]["decision.explainPreDown"]).toBe(
      "Các điều kiện đang nghiêng về hướng giảm — phần lớn các điều kiện đều ủng hộ giảm. Đây mới là ứng viên: hệ thống sẽ xác nhận khi nến này đóng mà các điều kiện vẫn giữ nguyên. Bạn chưa cần làm gì, chỉ cần chờ.",
    );
    expect(STRINGS["vi"]["decision.explainConfirmedUp"]).toBe(
      "Thiết lập tăng này đã được xác nhận vì các điều kiện vẫn giữ nguyên tới lúc nến đóng. Mở kế hoạch giao dịch để xem điểm vào, cắt lỗ và số tiền rủi ro — rồi tự quyết định có vào lệnh hay không. GoldPulse không tự vào lệnh thay bạn.",
    );
    expect(STRINGS["vi"]["decision.explainConfirmedDown"]).toBe(
      "Thiết lập giảm này đã được xác nhận vì các điều kiện vẫn giữ nguyên tới lúc nến đóng. Mở kế hoạch giao dịch để xem điểm vào, cắt lỗ và số tiền rủi ro — rồi tự quyết định có vào lệnh hay không. GoldPulse không tự vào lệnh thay bạn.",
    );
    // Tieng Anh phai dung nguyen van R5 §3.
    expect(STRINGS["en"]["decision.explainPreUp"]).toBe(
      "Conditions are leaning up — most conditions favour up. This is only a candidate: the system will confirm it when this candle closes and the conditions still hold. You don't need to do anything yet — just wait.",
    );
    expect(STRINGS["en"]["decision.explainPreDown"]).toBe(
      "Conditions are leaning down — most conditions favour down. This is only a candidate: the system will confirm it when this candle closes and the conditions still hold. You don't need to do anything yet — just wait.",
    );
    expect(STRINGS["en"]["decision.explainConfirmedUp"]).toBe(
      "This up setup is confirmed because the conditions held until the candle closed. Open the trade plan to see the entry, stop loss and risk amount — then decide for yourself whether to enter. GoldPulse never enters a trade for you.",
    );
    expect(STRINGS["en"]["decision.explainConfirmedDown"]).toBe(
      "This down setup is confirmed because the conditions held until the candle closed. Open the trade plan to see the entry, stop loss and risk amount — then decide for yourself whether to enter. GoldPulse never enters a trade for you.",
    );
  });

  it("i18n: khong chuoi decision/risk/contract nao vi pham", () => {
    for (const lang of ["vi", "en"] as const) {
      for (const [key, value] of Object.entries(STRINGS[lang])) {
        if (
          !key.startsWith("decision.") &&
          !key.startsWith("risk.") &&
          !key.startsWith("contract.")
        ) {
          continue;
        }
        expectCleanDecisionText(value, `i18n ${lang}.${key}`);
      }
    }
  });

  it("TPO-11: key planOverlay/planStats ton tai, khong rong, ca vi+en; khong vi pham tu ngu", () => {
    for (const lang of ["vi", "en"] as const) {
      for (const key of TPO_KEYS) {
        const value = STRINGS[lang][key];
        expect(value, `${lang}.${key} phai ton tai`).toBeDefined();
        expect(value?.trim().length, `${lang}.${key} khong duoc rong`).toBeGreaterThan(0);
        expectCleanDecisionText(value as string, `i18n ${lang}.${key}`);
      }
    }
    // Tieu de bang phai dung "TỶ LỆ CHẠM MỨC" (khong "WIN RATE").
    expect(STRINGS["vi"]["planStats.title"]).toBe("TỶ LỆ CHẠM MỨC");
    // Dong phu la phu dinh ("khong phai ty le thang") — duoc phep.
    expect(STRINGS["vi"]["planStats.subtext"]).toContain("không phải tỷ lệ thắng");
    expect(STRINGS["en"]["planStats.subtext"]).toContain("not a win rate");
  });

  it("TPO-11: PlanStatsPanel render (vi+en) khong vi pham tu ngu; empty state cung sach", () => {
    for (const language of ["vi", "en"] as const) {
      const initial = useAppStore.getInitialState();
      initial.language = language;
      try {
        const html = renderToStaticMarkup(
          createElement(PlanStatsPanel, { view: statsViewFixture() }),
        );
        expect(html).toContain(language === "vi" ? "TỶ LỆ CHẠM MỨC" : "HIT-RATE BY LEVEL");
        expectCleanDecisionText(html, `plan stats render ${language}`);
        const emptyHtml = renderToStaticMarkup(createElement(PlanStatsPanel, { view: null }));
        expectCleanDecisionText(emptyHtml, `plan stats empty ${language}`);
      } finally {
        initial.language = "vi";
      }
    }
  });

  it("dispatcher: output decision PRE/CONFIRM/CANCEL khong vi pham", () => {
    const d = new NotificationDispatcher({ senders: {} });
    const rule: AlertRule = {
      id: "decision:XAUUSD|M1|BUY",
      name: "Thiết lập MUA XAUUSD (M1)",
      enabled: true,
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      stabilitySec: 3,
      logic: "AND",
      conditions: [],
      channels: ["popup"],
      cooldownBars: 0,
    };
    const f4 = STRINGS["vi"]["decision.explanationBuyPre"] as string;
    const base: AlertEvent = {
      id: "decision:XAUUSD|M1|BUY|PRE|1",
      ruleId: rule.id,
      stage: "PRE",
      kind: "decision",
      barTs: 1,
      firedAt: 1,
      price: 2648.5,
      deliveredChannels: [],
    };
    const pre: AlertEvent = {
      ...base,
      payload: {
        buyScore: 81.2,
        tradeEntry: 2648.5,
        tradeSl: 2643.5,
        tradeTp: 2658.5,
        tradeRr: 2,
        explanation: f4,
        remainingSec: 42,
      },
    };
    expectCleanDecisionText(d.formatText(pre, rule), "dispatcher PRE");
    const confirm: AlertEvent = {
      ...base,
      stage: "CONFIRM",
      payload: {
        buyScore: 81.2,
        tradeEntry: 2648.5,
        tradeSl: 2643.5,
        tradeTp: 2658.5,
        tradeRr: 2,
        explanation: STRINGS["vi"]["decision.explanationBuyConfirmed"] as string,
      },
    };
    expectCleanDecisionText(d.formatText(confirm, rule), "dispatcher CONFIRM");
    const cancel: AlertEvent = {
      ...base,
      stage: "CANCEL",
      payload: { cancelReason: "Điểm giảm" },
    };
    expectCleanDecisionText(d.formatText(cancel, rule), "dispatcher CANCEL");
  });

  it("panel render: fixture BUY 81,2 (TC-32, Volume bi loai) khong vi pham", () => {
    const view: DecisionPanelView = {
      symbol: "XAUUSD",
      entryTimeframe: "M1",
      running: true,
      price: 2648.5,
      light: "green",
      sourceLabel: "Twelve Data",
      lastWsClose: null,
      circuitBreaker: null,
      marketClosed: false,
      decision: "BUY",
      buyScore: 81.2,
      sellScore: 69.4,
      breakdownBuy: {
        trend: 80,
        momentum: 75,
        structure: 70,
        volatility: 100,
        volume: 0,
        mtf: 100,
      },
      breakdownSell: {
        trend: 20,
        momentum: 25,
        structure: 30,
        volatility: 100,
        volume: 0,
        mtf: 0,
      },
      breakdownAllowed: true,
      applicableGroups: ["trend", "momentum", "structure", "volatility", "mtf"],
      regime: { entry: "UPTREND", setup: "UPTREND", trend: "UPTREND" },
      reasons: [],
      invalidation: 2643.5,
      tradePlan: null,
      explanation: STRINGS["vi"]["decision.explanationBuyPre"] as string,
      aiExplanation: null,
      setupExplain: STRINGS["vi"]["decision.explainPreUp"] as string,
      setupState: "PRE",
      hysteresisApplied: false,
      mtfConflict: null,
      riskAccount: {
        source: "paper",
        label: STRINGS["vi"]["risk.sourcePaper"] as string,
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
      fingerprint: null,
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
      volume: null,
      credit: {
        hasKey: true,
        used: 32,
        remaining: 768,
        cap: 800,
        nearCap: false,
        exceeded: false,
        silverPoll: { lastPollAtMs: null, nextPollAtMs: null, stoppedReason: "none" },
      },
      risk: {
        riskPct: 0.005,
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
      conditionAlerts: [],
    };
    for (const language of ["vi", "en"] as const) {
      const initial = useAppStore.getInitialState();
      initial.language = language;
      initial.decisionPanels = { XAUUSD: view };
      initial.rightTab = "watchlist";
      try {
        const html = renderToStaticMarkup(createElement(DecisionPanel, { symbol: "XAUUSD" }));
        // Dong TC-32 phai hien (chung minh fixture dung) — o dang phu dinh.
        expect(html).toContain(language === "vi" ? "điểm phù hợp" : "fit score");
        expectCleanDecisionText(html, `panel render ${language}`);
      } finally {
        initial.language = "vi";
        initial.decisionPanels = {};
        initial.rightTab = "watchlist";
      }
    }
  });
});

afterEach(() => {
  const initial = useAppStore.getInitialState();
  initial.language = "vi";
  initial.decisionPanels = {};
  initial.rightTab = "watchlist";
});
