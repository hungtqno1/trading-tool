/**
 * Test AI-ADV giai doan A — decision-explainer (TC-29 + AI-01/02/03).
 *
 * TC-29: moi so trong cau chu deu la field tu snapshot/plan, khong
 * so la. Kiem bang "audit so": tach cac token so khoi dong giai
 * thich (da bo thang co dinh "/100") va doi chieu voi tap cac so
 * field da dinh dang. "TP1" khong tinh la so (so dung sau chu cai
 * bi loai bang lookbehind).
 */
import { describe, expect, it } from "vitest";
import {
  AI_FORBIDDEN_WORDING_EN,
  AI_FORBIDDEN_WORDING_VI,
  containsForbiddenAiWording,
  explainDecision,
  fmtInt,
  fmtPrice,
  fmtRr,
  fmtScore,
  invalidationCondition,
  type AiExplanationLanguage,
} from "./decision-explainer.js";
import type { DecisionSnapshot, TradePlan } from "./types.js";

const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);

function snapshot(overrides: Partial<DecisionSnapshot> = {}): DecisionSnapshot {
  return {
    id: "XAUUSD|M9|1700000000000|PANEL",
    symbol: "XAUUSD",
    timeframe: "M9",
    ts: T0,
    decision: "BUY",
    buyScore: 81.2,
    sellScore: 34.5,
    breakdownBuy: {
      trend: 80,
      momentum: 75,
      volume: 0,
      structure: 90,
      volatility: 60,
      mtf: 70,
    },
    breakdownSell: {
      trend: 20,
      momentum: 25,
      volume: 0,
      structure: 10,
      volatility: 60,
      mtf: 30,
    },
    regime: "UPTREND",
    regimeConfidence: 90,
    reasonsFor: [],
    reasonsAgainst: [],
    // DecisionSnapshot.invalidation la CHUOI dieu kien (types.ts),
    // khong phai gia — engine chuyen muc gia thanh chuoi nay bang
    // invalidationCondition (BUY dan dau -> "gia xuong duoi ...").
    invalidation: "giá xuống dưới 3.764,39",
    strategyVersion: "v1.2.0",
    dataSnapshotId: "XAUUSD|M9|1700000000000",
    quality: {
      dataAgeMs: 3000,
      stale: false,
      hasUnpatchedGap: false,
      providerDown: false,
      spread: 0.35,
      spreadAbnormal: false,
      volumeKind: "tick",
      volumeUnusable: false,
    },
    ...overrides,
  };
}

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
    size: 0.1,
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

/** Tach token so (loai so dung sau chu cai nhu "1" trong "TP1"). */
function numericTokens(lines: readonly string[]): string[] {
  const text = lines.join(" ").replaceAll("/100", "");
  return text.match(/(?<![A-Za-z])\d+(?:[.,]\d+)*/g) ?? [];
}

/** Tap cac so field da dinh dang (moi so duoc phep xuat hien). */
function expectedNumbers(
  snap: DecisionSnapshot,
  p: TradePlan | null,
  lang: AiExplanationLanguage,
): Set<string> {
  const nums = new Set<string>();
  nums.add(fmtScore(snap.buyScore, lang));
  nums.add(fmtScore(snap.sellScore, lang));
  for (const v of Object.values(snap.breakdownBuy)) nums.add(fmtScore(v, lang));
  for (const v of Object.values(snap.breakdownSell)) nums.add(fmtScore(v, lang));
  if (snap.regimeConfidence !== null) nums.add(fmtInt(snap.regimeConfidence, lang));
  // invalidation la chuoi dieu kien — cac so trong chuoi (muc gia da
  // dinh dang) cung duoc phep xuat hien.
  if (snap.invalidation !== null) {
    for (const t of numericTokens([snap.invalidation])) nums.add(t);
  }
  if (p !== null) {
    nums.add(fmtPrice(p.entry, lang));
    nums.add(fmtPrice(p.sl, lang));
    nums.add(fmtPrice(p.tp1, lang));
    nums.add(fmtRr(p.rr, lang));
  }
  return nums;
}

describe("explainDecision — AI-ADV giai doan A, thiet ke §2.2 (TC-29)", () => {
  it("AI-01: BUY 81,2 + breakdown + plan (vi) — dong day du, dung field", () => {
    const snap = snapshot();
    const p = plan();
    expect(explainDecision(snap, p, "vi")).toEqual([
      "Quyết định là MUA — điểm MUA 81,2 cao hơn điểm BÁN 34,5.",
      "Nhóm cao nhất phía MUA: Cấu trúc 90,0/100, Xu hướng 80,0/100.",
      "Regime khung vào lệnh: xu hướng tăng (độ tin cậy 90/100).",
      "Mức vô hiệu: giá xuống dưới 3.764,39.",
      "Kế hoạch: vào 3.774,39 · SL 3.764,39 · TP1 3.779,39 · R:R 1,6 (sau chi phí).",
    ]);
  });

  it("AI-01: BUY 81,2 + breakdown + plan (en) — dong day du, dung field", () => {
    const snap = snapshot({ invalidation: "price below 3,764.39" });
    const p = plan();
    expect(explainDecision(snap, p, "en")).toEqual([
      "The decision is BUY — the BUY score 81.2 is higher than the SELL score 34.5.",
      "Highest groups for BUY: Structure 90.0/100, Trend 80.0/100.",
      "Entry-timeframe regime: uptrend (confidence 90/100).",
      "Invalidation: price below 3,764.39.",
      "Plan: entry 3,774.39 · SL 3,764.39 · TP1 3,779.39 · R:R 1.6 (after costs).",
    ]);
  });

  it("AI-01: SELL — dong quyet dinh + nhom theo breakdownSell", () => {
    const snap = snapshot({
      decision: "SELL",
      buyScore: 30.1,
      sellScore: 78.4,
      reasonsAgainst: [],
      invalidation: "giá lên trên 3.764,39",
    });
    const lines = explainDecision(snap, plan({ side: "SELL" }), "vi");
    expect(lines[0]).toBe("Quyết định là BÁN — điểm BÁN 78,4 cao hơn điểm MUA 30,1.");
    // breakdownSell cao nhat: volatility 60, mtf 30 (volume 0 = khong tinh, khong xep hang).
    expect(lines[1]).toBe("Nhóm cao nhất phía BÁN: Biến động 60,0/100, Đa khung (MTF) 30,0/100.");
    expect(lines.some((l) => l.includes("Volume"))).toBe(false);
  });

  it("AI-01: WAIT — dong quyet dinh CHỜ, van co dong nhom", () => {
    const snap = snapshot({
      decision: "WAIT",
      buyScore: 55.5,
      sellScore: 52.0,
      reasonsAgainst: ["BELOW_THRESHOLD"],
    });
    const lines = explainDecision(snap, null, "vi");
    expect(lines[0]).toBe(
      "Quyết định là CHỜ — điểm MUA 55,5 và điểm BÁN 52,0 chưa chọn được một phía.",
    );
    expect(lines).toContain("Điểm chưa đạt ngưỡng tối thiểu để chọn một phía.");
    expect(lines.some((l) => l.includes("Kế hoạch:"))).toBe(false);
  });

  it("AI-02: INSUFFICIENT_DATA (WARMUP) — dung cong chan, khong neu diem tho", () => {
    const snap = snapshot({
      decision: "INSUFFICIENT_DATA",
      buyScore: 81.2,
      sellScore: 34.5,
      reasonsAgainst: ["WARMUP"],
    });
    const lines = explainDecision(snap, null, "vi");
    expect(lines[0]).toBe("Chưa đủ dữ liệu — chưa tính được điểm, chưa có quyết định.");
    expect(lines).toContain("Đang warm-up — chưa đủ nến để tính điểm.");
    // Diem tho (khi Gate chan) khong duoc neu — dong giai thich khong
    // chua "81,2" / "34,5".
    expect(lines.join(" ")).not.toContain("81,2");
    expect(lines.join(" ")).not.toContain("34,5");
  });

  it("AI-02: NO_TRADE (GATE_DATA) — dung cong chan, khong neu diem", () => {
    const snap = snapshot({ decision: "NO_TRADE", reasonsAgainst: ["GATE_DATA"] });
    const lines = explainDecision(snap, null, "en");
    expect(lines[0]).toBe("The decision is NO TRADE — the system blocked the signal.");
    expect(lines).toContain(
      "Data is bad, missing, or stale — the system blocks the signal instead of guessing.",
    );
    expect(lines.join(" ")).not.toContain("81.2");
  });

  it("AI-02: WAIT + plan cu — khong neu ke hoach (ke hoach thuoc quyet dinh BUY/SELL)", () => {
    const snap = snapshot({ decision: "WAIT", reasonsAgainst: ["MTF_CONFLICT"] });
    const lines = explainDecision(snap, plan(), "vi");
    expect(lines).toContain(
      "Xung đột đa khung — khung lớn hơn đi ngược phía đang xét, nên quyết định là CHỜ.",
    );
    expect(lines.some((l) => l.includes("Kế hoạch:"))).toBe(false);
  });

  it("TC-29: audit so — moi so trong dong chu deu la field snapshot/plan (ma tran quyet dinh x vi/en)", () => {
    const decisions = [
      { decision: "BUY" as const, reasonsAgainst: [] as string[] },
      { decision: "SELL" as const, reasonsAgainst: ["REGIME_CAP"] as string[] },
      {
        decision: "WAIT" as const,
        reasonsAgainst: ["BELOW_THRESHOLD", "MTF_CONFLICT"] as string[],
      },
      {
        decision: "NO_TRADE" as const,
        reasonsAgainst: ["GATE_DATA", "RISK_DAILY_LOSS"] as string[],
      },
      { decision: "INSUFFICIENT_DATA" as const, reasonsAgainst: ["WARMUP"] as string[] },
    ];
    for (const d of decisions) {
      for (const lang of ["vi", "en"] as const) {
        for (const withPlan of [true, false]) {
          const snap = snapshot({ decision: d.decision, reasonsAgainst: d.reasonsAgainst });
          const p = withPlan ? plan() : null;
          const lines = explainDecision(snap, p, lang);
          const allowed = expectedNumbers(snap, p, lang);
          for (const token of numericTokens(lines)) {
            expect(
              allowed.has(token),
              `${d.decision}/${lang}/plan=${withPlan}: so la "${token}" trong "${lines.join(" | ")}"`,
            ).toBe(true);
          }
        }
      }
    }
  });

  it("TC-29: ma ly do chua biet — tra nguyen ma, khong bia nhan", () => {
    const snap = snapshot({ reasonsAgainst: ["SOMETHING_NEW"] });
    expect(explainDecision(snap, null, "vi")).toContain("Mã SOMETHING_NEW.");
    expect(explainDecision(snap, null, "en")).toContain("Code SOMETHING_NEW.");
  });

  it("TC-29: invalidationCondition — muc gia thanh chuoi dieu kien theo phia (D-63)", () => {
    expect(invalidationCondition(3764.39, "BUY", "vi")).toBe("giá xuống dưới 3.764,39");
    expect(invalidationCondition(3764.39, "SELL", "vi")).toBe("giá lên trên 3.764,39");
    expect(invalidationCondition(3764.39, "BUY", "en")).toBe("price below 3,764.39");
    expect(invalidationCondition(3764.39, "SELL", "en")).toBe("price above 3,764.39");
    // Khong co phia thi chi neu muc gia, khong tuyen bo huong.
    expect(invalidationCondition(3764.39, "WAIT", "vi")).toBe("3.764,39");
    expect(invalidationCondition(3764.39, "NO_TRADE", "en")).toBe("3,764.39");
  });

  it("TC-29: co chat luong — stale / gap chua va co dong rieng; khong co thi khong dong", () => {
    const stale = snapshot({ quality: { ...snapshot().quality, stale: true } });
    expect(explainDecision(stale, null, "vi")).toContain("Dữ liệu đang cũ.");
    const gap = snapshot({ quality: { ...snapshot().quality, hasUnpatchedGap: true } });
    expect(explainDecision(gap, null, "vi")).toContain("Còn gap chưa vá trong dữ liệu.");
    expect(explainDecision(snapshot(), null, "vi")).not.toContain("Dữ liệu đang cũ.");
  });

  it("TC-29: xac dinh — cung input cho cung output; doi 1 field thi dong doi theo", () => {
    const snap = snapshot();
    const p = plan();
    expect(explainDecision(snap, p, "vi")).toEqual(explainDecision(snap, p, "vi"));
    const changed = explainDecision(snapshot({ buyScore: 82.2 }), p, "vi");
    expect(changed[0]).toContain("82,2");
  });

  it("AI-03: guard tu ngu — khong dong nao chua tu cam (ma tran quyet dinh x vi/en)", () => {
    const decisions = [
      { decision: "BUY" as const, reasonsAgainst: [] as string[] },
      { decision: "SELL" as const, reasonsAgainst: ["REGIME_CAP"] as string[] },
      {
        decision: "WAIT" as const,
        reasonsAgainst: ["BELOW_THRESHOLD", "MTF_CONFLICT"] as string[],
      },
      {
        decision: "NO_TRADE" as const,
        reasonsAgainst: ["GATE_DATA", "RISK_DAILY_LOSS"] as string[],
      },
      { decision: "INSUFFICIENT_DATA" as const, reasonsAgainst: ["WARMUP"] as string[] },
    ];
    for (const d of decisions) {
      for (const lang of ["vi", "en"] as const) {
        const lines = explainDecision(
          snapshot({ decision: d.decision, reasonsAgainst: d.reasonsAgainst }),
          plan(),
          lang,
        );
        expect(
          containsForbiddenAiWording(lines),
          `${d.decision}/${lang}: "${lines.join(" | ")}"`,
        ).toBe(false);
      }
    }
    // Danh sach cam co mat du tu thiet ke (§8 AI-03) + ranh gioi khuyen (§2.3).
    expect(AI_FORBIDDEN_WORDING_VI).toContain("chắc thắng");
    expect(AI_FORBIDDEN_WORDING_VI).toContain("xác suất thắng");
    expect(AI_FORBIDDEN_WORDING_VI).toContain("nên mua");
    expect(AI_FORBIDDEN_WORDING_EN).toContain("win rate");
    expect(AI_FORBIDDEN_WORDING_EN).toContain("should sell");
  });
});
