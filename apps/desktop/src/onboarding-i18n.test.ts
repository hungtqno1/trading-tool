import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { STRINGS } from "./i18n.js";

/**
 * V11-6 (R5 tu ngu release): i18n guard cho chuoi moi.
 * - Moi key onboarding/disclaimer/riskwarning/empty phai co du vi+en.
 * - disclaimer ngan §2.1 + day du §2.2 dung nguyen van R5 (khong paraphrase).
 * - Khong tu cam (ngat, ke ca dang phu dinh); khong trinh bay diem nhu
 *   xac suat thang — tru 2 key allowlist co chu thich (dap an SAI cua quiz
 *   + dong canh bao "dung chi nhin win rate" — ca 2 deu DAY ve hieu lam,
 *   khong trinh bay diem nhu xac suat).
 * - L-01: preset-io + 2 guide dung "Tang/Giam" / "Up/Down" (pin bang doc file).
 */

/** Tu cam — khong duoc xuat hien o bat ky chuoi moi nao (R5 muc 2). */
const FORBIDDEN_WORDS = [
  "chắc thắng",
  "đảm bảo lợi nhuận",
  "AI dự đoán chính xác",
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

function stripNegations(text: string): string {
  const protectedText = text.replace(/(\d)\.(\d)/g, "$1<DEC>$2");
  const stripped = protectedText
    .replace(/không phải[^.!?;\n]*/gi, "")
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

/**
 * Allowlist win-probability (2 key, co ly do):
 * - onboarding.step1.quizWrong1: dap an SAI cua quiz Buoc 1 ("Xac suat
 *   thang 81,2%") — nguoi dung phai NHAN RA va LOAI hieu lam nay.
 * - empty.paperStreak: dong canh bao "dung chi nhin win rate" — khuyen
 *   KHONG dung win rate lam thuoc do duy nhat.
 */
const WIN_PROBABILITY_ALLOWLIST = new Set(["onboarding.step1.quizWrong1", "empty.paperStreak"]);

const NEW_KEYS = [
  "onboarding.title",
  "onboarding.stepProgress",
  "onboarding.step0.title",
  "onboarding.step0.body1",
  "onboarding.step0.body2",
  "onboarding.step0.body3",
  "onboarding.step0.body4",
  "onboarding.step0.next",
  "onboarding.step1.title",
  "onboarding.step1.body1",
  "onboarding.step1.body2",
  "onboarding.step1.example",
  "onboarding.step1.quiz",
  "onboarding.step1.quizCorrect",
  "onboarding.step1.quizWrong1",
  "onboarding.step1.quizWrong2",
  "onboarding.step1b.title",
  "onboarding.step1b.body",
  "onboarding.step1b.cardCondition",
  "onboarding.step1b.cardSetup",
  "onboarding.step1b.quiz",
  "onboarding.step1b.quizCorrect",
  "onboarding.step1b.quizWrong1",
  "onboarding.step1b.quizWrong2",
  "onboarding.step2.title",
  "onboarding.step2.body1",
  "onboarding.step2.m1note",
  "onboarding.step2.body2",
  "onboarding.step2.quiz",
  "onboarding.step2.quizCorrect",
  "onboarding.step2.quizWrong1",
  "onboarding.step2.quizWrong2",
  "onboarding.step3.title",
  "onboarding.step3.body1",
  "onboarding.step3.body2",
  "onboarding.step3.note",
  "onboarding.step3.capital",
  "onboarding.step3.riskPct",
  "onboarding.step3.dailyLoss",
  "onboarding.step3.save",
  "onboarding.step3.saved",
  "onboarding.step3.saveFailed",
  "onboarding.step3.loading",
  "onboarding.step3.quiz",
  "onboarding.step3.quizCorrect",
  "onboarding.step3.quizWrong1",
  "onboarding.step3.quizWrong2",
  "onboarding.step4.title",
  "onboarding.step4.body1",
  "onboarding.step4.body2",
  "onboarding.step4.quiz",
  "onboarding.step4.quizCorrect",
  "onboarding.step4.quizWrong1",
  "onboarding.step4.quizWrong2",
  "onboarding.step5.title",
  "onboarding.step5.body1",
  "onboarding.step5.viewReport",
  "onboarding.step5.riskAccount",
  "onboarding.step5.noRiskAccount",
  "onboarding.step5.openSettings",
  "onboarding.step5.canTurnOff",
  "onboarding.step5.ack",
  "onboarding.step5.k1ack",
  "onboarding.step5.enable",
  "onboarding.step5.turnOff",
  "onboarding.next",
  "onboarding.back",
  "onboarding.wrongAnswer",
  "onboarding.correctAnswer",
  "onboarding.close",
  "onboarding.reopen",
  "onboarding.practice.title",
  "onboarding.practice.wait5",
  "onboarding.practice.paper3",
  "onboarding.practice.offPlan",
  "onboarding.practice.dailyLoss",
  "onboarding.practice.reread",
  "onboarding.practice.done",
  "onboarding.firstSetupTip",
  "onboarding.setupNudge",
  "onboarding.gateTitle",
  "onboarding.gateBody",
  "onboarding.gateButton",
  "disclaimer.short",
  "disclaimer.full",
  "disclaimer.internalTrial",
  "disclaimer.aboutTitle",
  "riskwarning.spreadHigh",
  "riskwarning.atrSpike",
  "riskwarning.correlation",
  "riskwarning.dailyLoss",
  "riskwarning.drawdown",
  "empty.noSetupToday",
  "empty.longWait",
  "empty.noTradeData",
  "empty.paperLossFollowed",
  "empty.paperLossOffPlan",
  "empty.paperLossOffPlanDetail",
  "empty.paperStreak",
];

describe("onboarding i18n (V11-6)", () => {
  it("moi key moi co du vi+en, khong rong", () => {
    for (const key of NEW_KEYS) {
      for (const lang of ["vi", "en"] as const) {
        const value = STRINGS[lang][key];
        expect(value, `${lang}.${key} phai ton tai`).toBeDefined();
        expect(value?.trim().length, `${lang}.${key} khong duoc rong`).toBeGreaterThan(0);
      }
    }
    // Khong lech tap giua 2 ngon ngu o cac namespace moi.
    for (const prefix of ["onboarding.", "disclaimer.", "riskwarning.", "empty."]) {
      const viKeys = Object.keys(STRINGS.vi)
        .filter((k) => k.startsWith(prefix))
        .sort();
      const enKeys = Object.keys(STRINGS.en)
        .filter((k) => k.startsWith(prefix))
        .sort();
      expect(enKeys, `lech tap ${prefix}`).toEqual(viKeys);
    }
  });

  it("disclaimer §2.1 + §2.2 dung nguyen van R5 (vi+en)", () => {
    expect(STRINGS["vi"]["disclaimer.short"]).toBe(
      "GoldPulse là công cụ hỗ trợ ra quyết định, không phải dịch vụ khuyến nghị đầu tư cho cá nhân. Mọi quyết định giao dịch là của bạn. Kết quả quá khứ không đảm bảo kết quả tương lai.",
    );
    expect(STRINGS["en"]["disclaimer.short"]).toBe(
      "GoldPulse is a decision-support tool, not a personal investment advisory service. Every trading decision is yours. Past results do not guarantee future results.",
    );
    expect(STRINGS["vi"]["disclaimer.full"]).toBe(
      "GoldPulse không tự đặt lệnh tiền thật. Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng. Kế hoạch giao dịch (Entry/SL/TP, khối lượng, số tiền rủi ro) chỉ là tham khảo, đã tính chi phí ước tính — spread, phí, trượt giá — và spread có thể chưa có dữ liệu thật. Dữ liệu giá có thể lỗi, trễ hoặc thiếu; khi đó hệ thống chặn tín hiệu thay vì đoán. Số liệu bạn tự nhập (vốn, lệnh thật) chỉ chính xác khi bạn ghi đủ. Thông số hợp đồng mẫu phải đối chiếu với broker trước khi dùng để tính khối lượng. Giao dịch vàng và crypto có rủi ro cao, có thể mất toàn bộ số tiền đầu tư.",
    );
    expect(STRINGS["en"]["disclaimer.full"]).toBe(
      "GoldPulse does not place real-money orders by itself. The score measures signal agreement, not win probability. The trade plan (Entry/SL/TP, size, risk amount) is only a reference, calculated with estimated costs — spread, fees, slippage — and real spread data may not be available. Price data can be broken, delayed or missing; when it is, the system blocks signals instead of guessing. Figures you enter yourself (capital, real trades) are only accurate if you record them all. Sample contract specs must be verified against your broker before use for sizing. Trading gold and crypto carries high risk, and you can lose your entire investment.",
    );
    // §2.3 nguyen van: spread, ATR spike, tuong quan, lo ngay.
    expect(STRINGS["vi"]["riskwarning.spreadHigh"]).toContain("Spread đang cao so với biến động");
    expect(STRINGS["vi"]["riskwarning.atrSpike"]).toContain("Biến động đang tăng mạnh.");
    expect(STRINGS["vi"]["riskwarning.correlation"]).toContain("Rủi ro đang cộng gộp");
    expect(STRINGS["vi"]["riskwarning.dailyLoss"]).toContain("chạm giới hạn lỗ ngày");
  });

  it("khong tu cam o bat ky chuoi moi nao; khong score-as-win-probability (tru allowlist)", () => {
    for (const key of NEW_KEYS) {
      for (const lang of ["vi", "en"] as const) {
        const value = STRINGS[lang][key] ?? "";
        expectNoForbiddenWords(value, `${lang}.${key}`);
        if (!WIN_PROBABILITY_ALLOWLIST.has(key)) {
          expectNoWinProbability(value, `${lang}.${key}`);
        }
      }
    }
  });

  it("placeholder dung cho template co tham so", () => {
    expect(STRINGS["vi"]["onboarding.step5.body1"]).toContain("{version}");
    expect(STRINGS["vi"]["onboarding.step5.k1ack"]).toContain("{version}");
    expect(STRINGS["vi"]["onboarding.practice.done"]).toContain("{done}");
    expect(STRINGS["vi"]["riskwarning.spreadHigh"]).toContain("{ratio}");
    expect(STRINGS["vi"]["riskwarning.correlation"]).toContain("{n}");
    expect(STRINGS["vi"]["riskwarning.dailyLoss"]).toContain("{limit}");
    expect(STRINGS["vi"]["riskwarning.dailyLoss"]).toContain("{reset}");
    expect(STRINGS["vi"]["riskwarning.drawdown"]).toContain("{limit}");
    expect(STRINGS["vi"]["empty.longWait"]).toContain("{reason}");
    expect(STRINGS["vi"]["empty.paperLossFollowed"]).toContain("{r}");
    expect(STRINGS["vi"]["empty.paperLossOffPlan"]).toContain("{r}");
    expect(STRINGS["vi"]["empty.paperLossOffPlan"]).toContain("{detail}");
    expect(STRINGS["vi"]["empty.paperStreak"]).toContain("{n}");
    for (const lang of ["vi", "en"] as const) {
      expect(STRINGS[lang]["onboarding.step5.body1"]).toContain("{version}");
    }
  });

  it("L-01: preset + 2 guide dung 'Tang/Giam' / 'Up/Down' (pin bang doc file)", () => {
    const presetIo = readFileSync(
      new URL("../../../packages/alerts/src/preset-io.ts", import.meta.url),
      "utf-8",
    );
    expect(presetIo).toContain("(2 quy tắc Tăng/Giảm)");
    expect(presetIo).not.toContain("2 rule BUY/SELL");
    const guideVi = readFileSync(
      new URL("../../../docs/huong-dan-su-dung.md", import.meta.url),
      "utf-8",
    );
    expect(guideVi).toContain("**Xu hướng + Động lượng — Tăng / Giảm**");
    expect(guideVi).toContain("chọn hướng Tăng/Giảm");
    expect(guideVi).toContain(
      "Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng.",
    );
    const guideEn = readFileSync(new URL("../../../docs/user-guide.md", import.meta.url), "utf-8");
    expect(guideEn).toContain("**Trend + Momentum — Up / Down**");
    expect(guideEn).toContain("The score measures signal agreement, not win probability.");
  });
});

describe("risk.policyAuditNote — dong policy muc Risk (ADM-HIDE delta, R6 quyet 10/12)", () => {
  it("vi+en du, khop nguyen van R5, khong con chu 'Admin'", () => {
    const vi = STRINGS["vi"]["risk.policyAuditNote"];
    const en = STRINGS["en"]["risk.policyAuditNote"];
    expect(vi).toBe(
      "Sửa policy cũng bị ghi log. Sửa policy KHÔNG bypass RiskGate — mọi lệnh mới vẫn phải qua RiskGate, hộp xác nhận và kill switch.",
    );
    expect(en).toBe(
      "Policy changes are also logged. Changing a policy does NOT bypass RiskGate — every new order still has to pass RiskGate, the confirmation dialog, and the kill switch.",
    );
    expect(vi).not.toContain("Admin");
    expect(en).not.toContain("Admin");
  });
});
