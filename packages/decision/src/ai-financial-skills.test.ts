/**
 * Test AI-ADV giai doan A — ai-financial-skills S1–S4 (AI-15).
 *
 * AI-15: moi cau chu skill truy vet duoc toi field da tinh; skill
 * khong chua so vao lenh / khoi luong / don bay. "USD/lot" trong dong
 * S4 la don vi cua field chi phi (spreadUsd), khong phai khoi luong
 * goi y — test phan biet ro: dong S4 khong chua gia vao / SL / TP
 * cua plan va khong chua khoi luong `size` cua plan.
 */
import { describe, expect, it } from "vitest";
import {
  skillCostContext,
  skillMacroContext,
  skillMarketContext,
  skillRegimeContext,
  skillRiskContext,
  type EconomicEventInput,
  type RiskContextInput,
} from "./ai-financial-skills.js";
import { containsForbiddenAiWording, fmtPrice } from "./decision-explainer.js";
import type { TradePlan } from "./types.js";

const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);

function plan(overrides: Partial<TradePlan> = {}): TradePlan {
  return {
    id: "plan-dec-XAUUSD-1-BUY",
    decisionId: "dec-XAUUSD-1-BUY",
    side: "BUY",
    entry: 3774.39,
    sl: 3764.39,
    tp1: 3779.39,
    tp2: 3784.39,
    tp3: 3789.39,
    rr: 1.6,
    riskAmount: 80,
    size: 0.5,
    sizeMissingReason: null,
    invalidation: 3764.39,
    expiryTs: T0 + 9 * 60_000,
    assumptions: {
      spreadUsd: 35,
      slippageUsd: 0,
      feeUsd: 0,
      method: "zone",
      spreadNote: null,
    },
    strategyVersion: "v1.2.0",
    ...overrides,
  };
}

function riskInput(overrides: Partial<RiskContextInput> = {}): RiskContextInput {
  return {
    riskPct: 0.01,
    dailyLossLimitPct: 0.02,
    drawdownLimitPct: 0.1,
    maxOpenPositions: 3,
    dailyLossPctUsed: null,
    openRiskPct: null,
    drawdownPct: null,
    openPositionsCount: 0,
    plan: null,
    equity: null,
    lang: "vi",
    ...overrides,
  };
}

describe("skillRegimeContext — S1 boi canh regime (§2.4)", () => {
  it("S1: setup UPTREND + quyet dinh MUA — cung phia", () => {
    const lines = skillRegimeContext({
      entry: "UPTREND",
      setup: "UPTREND",
      trend: "UPTREND",
      decision: "BUY",
      lang: "vi",
    });
    expect(lines).toEqual([
      "Khung thiết lập đang trong xu hướng tăng — cùng phía với quyết định MUA.",
      "Khung xu hướng đang trong xu hướng tăng — cùng phía với quyết định MUA.",
    ]);
  });

  it("S1: setup DOWNTREND + quyet dinh MUA — nguoc phia (mo ta, khong khuyen)", () => {
    const lines = skillRegimeContext({
      entry: "UPTREND",
      setup: "DOWNTREND",
      trend: null,
      decision: "BUY",
      lang: "en",
    });
    expect(lines).toEqual([
      "The setup timeframe is in a downtrend — the opposite side to the BUY decision.",
    ]);
  });

  it("S1: quyet dinh WAIT — chi mo ta regime, khong noi cung/nguoc phia", () => {
    const lines = skillRegimeContext({
      entry: "RANGE",
      setup: "RANGE",
      trend: "HIGH_VOLATILITY",
      decision: "WAIT",
      lang: "vi",
    });
    expect(lines).toEqual([
      "Khung thiết lập đang đi ngang.",
      "Khung xu hướng đang biến động mạnh.",
    ]);
  });

  it("S1: ca hai khung null / UNCERTAIN — rong (khong bia)", () => {
    expect(
      skillRegimeContext({
        entry: null,
        setup: null,
        trend: null,
        decision: "BUY",
        lang: "vi",
      }),
    ).toEqual([]);
    expect(
      skillRegimeContext({
        entry: "UPTREND",
        setup: "UNCERTAIN",
        trend: "UNCERTAIN",
        decision: "BUY",
        lang: "vi",
      }),
    ).toEqual([]);
  });
});

describe("skillRiskContext — S2 quy tac quan ly rui ro (§2.4)", () => {
  it("S2: rui ro ke hoach 80/10000 = 0,8% trong gioi han 1%", () => {
    const lines = skillRiskContext(riskInput({ plan: plan(), equity: 10000 }));
    expect(lines).toEqual(["Kế hoạch này rủi ro 0,8% tài khoản, trong giới hạn 1% mỗi lệnh."]);
  });

  it("S2: lo ngay — da dung 80% gioi han: lo 1,6%, con 0,4%", () => {
    const lines = skillRiskContext(riskInput({ dailyLossPctUsed: 0.8 }));
    expect(lines).toEqual(["Đã lỗ 1,6% hôm nay, còn 0,4% trước giới hạn ngày 2%."]);
  });

  it("S2: lo ngay cham gioi han — noi ro da cham, khong neu so con lai am", () => {
    const lines = skillRiskContext(riskInput({ dailyLossPctUsed: 1.2 }));
    expect(lines).toEqual(["Đã lỗ 2,4% hôm nay — đã chạm giới hạn ngày 2%."]);
  });

  it("S2: tong rui ro mo + drawdown + so vi the — moi dong mot field", () => {
    const lines = skillRiskContext(
      riskInput({ openRiskPct: 0.015, drawdownPct: 0.05, openPositionsCount: 2 }),
    );
    expect(lines).toEqual([
      "Tổng rủi ro đang mở: 1,5% tài khoản.",
      "Drawdown từ đỉnh vốn: 5% (giới hạn 10%).",
      "Đang mở 2/3 vị thế.",
    ]);
  });

  it("S2: khong co so lieu — rong; plan thieu riskAmount — khong dong rui ro ke hoach", () => {
    expect(skillRiskContext(riskInput())).toEqual([]);
    expect(
      skillRiskContext(riskInput({ plan: plan({ riskAmount: null }), equity: 10000 })),
    ).toEqual([]);
  });

  it("AI-15: dong S2 khong chua so vao lenh / khoi luong / don bay", () => {
    const p = plan();
    const lines = skillRiskContext(
      riskInput({ plan: p, equity: 10000, dailyLossPctUsed: 0.8, openRiskPct: 0.015 }),
    );
    const text = lines.join(" ");
    // Gia vao / SL / TP1 cua plan khong duoc xuat hien trong dong S2.
    expect(text).not.toContain(fmtPrice(p.entry, "vi"));
    expect(text).not.toContain(fmtPrice(p.sl, "vi"));
    expect(text).not.toContain(fmtPrice(p.tp1, "vi"));
    expect(text).not.toContain("đòn bẩy");
    expect(text).not.toContain("leverage");
  });
});

describe("skillMarketContext — S3 boi canh thi truong (§2.4, O-AI-7)", () => {
  // 2026-12-07 la Thu Hai; 2026-12-05 Thu Bay; 2026-12-06 Chu Nhat.
  const MON = Date.UTC(2026, 11, 7);
  const SAT = Date.UTC(2026, 11, 5, 10, 0, 0);
  const SUN = Date.UTC(2026, 11, 6, 10, 0, 0);
  const FRI_LATE = Date.UTC(2026, 11, 4, 22, 0, 0);

  it("S3: phien theo gio UTC — A / London / overlap / New York / nghi / dong cuoi tuan", () => {
    const cases: [number, string][] = [
      [MON + 2 * 3_600_000, "Đang trong phiên Á (22:00–07:00 giờ UTC)."],
      [MON + 9 * 3_600_000, "Đang trong phiên London (07:00–12:00 giờ UTC)."],
      [MON + 14 * 3_600_000, "Đang trong phiên London và New York cùng mở (12:00–16:00 giờ UTC)."],
      [MON + 18 * 3_600_000, "Đang trong phiên New York (16:00–21:00 giờ UTC)."],
      [MON + 21.5 * 3_600_000, "Đang trong giờ nghỉ giữa phiên (21:00–22:00 giờ UTC)."],
      [SAT, "Thị trường đang đóng cửa cuối tuần."],
      [SUN, "Thị trường đang đóng cửa cuối tuần."],
      [FRI_LATE, "Thị trường đang đóng cửa cuối tuần."],
    ];
    for (const [nowMs, expected] of cases) {
      expect(skillMarketContext({ nowMs, events: [], lang: "vi" })).toEqual([expected]);
    }
  });

  it("S3: tin high-impact trong 24h — dong canh bao co ten + gio; qua 24h / medium / da qua thi khong", () => {
    const nowMs = MON + 9 * 3_600_000; // Thu Hai 09:00 UTC.
    const cpi: EconomicEventInput = {
      name: "CPI Mỹ",
      eventTs: nowMs + 10 * 3_600_000, // 19:00 UTC.
      impact: "high",
      source: "marketaux",
    };
    const lines = skillMarketContext({ nowMs, events: [cpi], lang: "vi" });
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Tin CPI Mỹ lúc");
    expect(lines[1]).toContain("biến động có thể tăng quanh giờ tin.");
    // Gio hien thi theo Asia/Ho_Chi_Minh: 19:00 UTC = 02:00 ngay sau (+07).
    expect(lines[1]).toContain("02:00");

    const far: EconomicEventInput = { ...cpi, eventTs: nowMs + 30 * 3_600_000 };
    const medium: EconomicEventInput = { ...cpi, impact: "medium" };
    const past: EconomicEventInput = { ...cpi, eventTs: nowMs - 3_600_000 };
    expect(skillMarketContext({ nowMs, events: [far], lang: "vi" })).toHaveLength(1);
    expect(skillMarketContext({ nowMs, events: [medium], lang: "vi" })).toHaveLength(1);
    expect(skillMarketContext({ nowMs, events: [past], lang: "vi" })).toHaveLength(1);
  });

  it("S3: nhieu su kien — toi da 3, xep theo gio", () => {
    const nowMs = MON + 9 * 3_600_000;
    const mk = (name: string, hoursAhead: number): EconomicEventInput => ({
      name,
      eventTs: nowMs + hoursAhead * 3_600_000,
      impact: "high",
      source: "marketaux",
    });
    const lines = skillMarketContext({
      nowMs,
      events: [mk("Tin D", 20), mk("Tin A", 2), mk("Tin C", 12), mk("Tin B", 5)],
      lang: "vi",
    });
    expect(lines).toHaveLength(4); // 1 dong phien + 3 dong tin.
    expect(lines[1]).toContain("Tin A");
    expect(lines[2]).toContain("Tin B");
    expect(lines[3]).toContain("Tin C");
  });

  it("S3: khong co su kien da xac minh — chi dong phien, khong bia lich", () => {
    const lines = skillMarketContext({ nowMs: MON + 9 * 3_600_000, events: [], lang: "vi" });
    expect(lines).toEqual(["Đang trong phiên London (07:00–12:00 giờ UTC)."]);
  });
});

describe("skillCostContext — S4 chi phi giao dich (§2.4)", () => {
  it("S4: co spread — R:R sau chi phi, da tru spread", () => {
    const lines = skillCostContext({ plan: plan(), lang: "vi" });
    expect(lines).toEqual(["R:R 1,6 là sau chi phí — đã trừ spread 35,00 USD/lot."]);
  });

  it("S4: khong co spread — noi ro chua tru spread", () => {
    const p = plan({ assumptions: { ...plan().assumptions, spreadUsd: null } });
    const lines = skillCostContext({ plan: p, lang: "vi" });
    expect(lines).toEqual([
      "R:R 1,6 là sau chi phí ước lượng — chưa trừ spread vì không có dữ liệu spread.",
    ]);
  });

  it("S4: khong co plan — rong", () => {
    expect(skillCostContext({ plan: null, lang: "vi" })).toEqual([]);
    expect(skillCostContext({ plan: null, lang: "en" })).toEqual([]);
  });

  it("AI-15: dong S4 khong chua gia vao / SL / TP / khoi luong goi y / don bay", () => {
    const p = plan();
    const lines = skillCostContext({ plan: p, lang: "vi" });
    const text = lines.join(" ");
    expect(text).not.toContain(fmtPrice(p.entry, "vi"));
    expect(text).not.toContain(fmtPrice(p.sl, "vi"));
    expect(text).not.toContain(fmtPrice(p.tp1, "vi"));
    // size cua plan (0,5 lot) khong xuat hien; "USD/lot" la don vi
    // cua field chi phi spreadUsd, khong phai khoi luong goi y.
    expect(text).not.toContain("0,50");
    expect(text).not.toContain("đòn bẩy");
    expect(text).not.toContain("leverage");
    expect(text).not.toContain("nên mua");
  });
});

describe("skill — guard tu ngu AI-03 tren moi dong skill (vi/en)", () => {
  it("AI-03: khong dong skill nao chua tu cam", () => {
    const all: string[] = [];
    for (const lang of ["vi", "en"] as const) {
      all.push(
        ...skillRegimeContext({
          entry: "UPTREND",
          setup: "DOWNTREND",
          trend: "RANGE",
          decision: "BUY",
          lang,
        }),
        ...skillRiskContext(
          riskInput({
            plan: plan(),
            equity: 10000,
            dailyLossPctUsed: 0.8,
            openRiskPct: 0.015,
            drawdownPct: 0.05,
            openPositionsCount: 2,
            lang,
          }),
        ),
        ...skillMarketContext({
          nowMs: Date.UTC(2026, 11, 7, 9, 0, 0),
          events: [
            {
              name: "CPI Mỹ",
              eventTs: Date.UTC(2026, 11, 7, 19, 0, 0),
              impact: "high",
              source: "marketaux",
            },
          ],
          lang,
        }),
        ...skillCostContext({ plan: plan(), lang }),
        ...skillCostContext({
          plan: plan({ assumptions: { ...plan().assumptions, spreadUsd: null } }),
          lang,
        }),
      );
    }
    expect(all.length).toBeGreaterThan(0);
    expect(containsForbiddenAiWording(all)).toBe(false);
  });
});

describe("skillMacroContext — S6 boi canh vi mo FRED (SRC-MAP lat 1, R3 §3.2)", () => {
  it("S6 vi: mot dong so thuan kem ky truoc, dung mau thiet ke", () => {
    expect(
      skillMacroContext({
        treasury10y: { value: 4.32, previous: 4.28 },
        cpi12m: { value: 2.7, previous: 2.9 },
        lang: "vi",
      }),
    ).toEqual([
      "Lợi suất trái phiếu Mỹ 10 năm: 4,32% (kỳ trước 4,28%). Lạm phát CPI 12 tháng: 2,7% (kỳ trước 2,9%).",
    ]);
  });

  it("S6 en: mot dong so thuan kem ky truoc", () => {
    expect(
      skillMacroContext({
        treasury10y: { value: 4.32, previous: 4.28 },
        cpi12m: { value: 2.7, previous: null },
        lang: "en",
      }),
    ).toEqual([
      "US 10-year Treasury yield: 4.32% (previous 4.28%). CPI inflation (12-month): 2.7%.",
    ]);
  });

  it("S6: khong co du lieu -> khong dong; thieu mot so -> chi noi so con lai", () => {
    expect(skillMacroContext({ treasury10y: null, cpi12m: null, lang: "vi" })).toEqual([]);
    expect(
      skillMacroContext({ treasury10y: null, cpi12m: { value: 2.7, previous: 2.9 }, lang: "vi" }),
    ).toEqual(["Lạm phát CPI 12 tháng: 2,7% (kỳ trước 2,9%)."]);
  });

  it("AI-15 mo rong: dong S6 khong khuyen nghi / khoi luong / don bay / gia vao ra / hua ket qua", () => {
    for (const lang of ["vi", "en"] as const) {
      const lines = skillMacroContext({
        treasury10y: { value: 4.32, previous: 4.28 },
        cpi12m: { value: 2.7, previous: 2.9 },
        lang,
      });
      expect(containsForbiddenAiWording(lines)).toBe(false);
      const text = lines.join(" ").toLowerCase();
      for (const banned of [
        "mua",
        "bán",
        "buy",
        "sell",
        "đòn bẩy",
        "leverage",
        "lot",
        "lời",
        "lãi chắc",
      ]) {
        expect(text).not.toContain(banned);
      }
    }
  });
});
