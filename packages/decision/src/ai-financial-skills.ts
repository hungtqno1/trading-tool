/**
 * AI-ADV giai doan A — Skill tai chinh cho AI (D-AI-01/D-AI-02,
 * thiet ke §2.4, bo sung theo huong Founder 08/12 ~15:01).
 *
 * "Skill tai chinh" o day la module luat xac dinh (deterministic
 * rule module) — doc field da tinh san trong app, dien dat bang loi
 * hoac dua ra canh bao co ly do truy vet duoc. KHONG phai LLM, khong
 * phai mo hinh hoc may moi, khong co phan doan rieng.
 *
 * Skill giai doan A: S1–S4 (chi mo ta + canh bao). S5 (che do bien
 * dong) thuoc Track 2 — KHONG lam o giai doan A (D-AI-04).
 *
 * Ran gioi cung (D-AI-02): skill khong bao gio goi y khoi luong /
 * don bay / gia vao ra (con so vao lenh chi tu Trade Plan + RiskGate);
 * khong khuyen "nen mua/ban"; khong ghi de Gate. Neu mot skill khong
 * truy vet duoc toi field da tinh -> khong dua vao (AI-15).
 *
 * Moi skill nhan input ro rang (field da tinh san) + `lang`, tra
 * string[] (rong khi khong co gi de noi — khong bia cau). Khong
 * `Date.now`, khong `Math.random`, khong doc Hub/store: moc thoi
 * gian (`nowMs`) do driver truyen vao.
 */

import type { Regime } from "@goldpulse/regime";
import type { Decision, TradePlan } from "./types.js";
import {
  fmtInt,
  fmtPct,
  fmtPrice,
  fmtRr,
  type AiExplanationLanguage,
} from "./decision-explainer.js";

// --- S1: Boi canh regime (§2.4) ---

/** Dau vao S1: regime 3 khung (V11-4b) + quyet dinh hien tai. */
export interface RegimeContextInput {
  /** Regime khung vao lenh — explainer da noi o dong rieng, S1 khong lap lai. */
  entry: Regime | null;
  /** Regime khung thiet lap (H1 doi voi M1/M9...). */
  setup: Regime | null;
  /** Regime khung xu huong (H4/D1...). */
  trend: Regime | null;
  decision: Decision;
  lang: AiExplanationLanguage;
}

function regimeFitClause(
  frame: "setup" | "trend",
  regime: Regime,
  decision: Decision,
  lang: AiExplanationLanguage,
): string | null {
  const vi = lang === "vi";
  const frameWord =
    frame === "setup"
      ? vi
        ? "Khung thiết lập"
        : "The setup timeframe"
      : vi
        ? "Khung xu hướng"
        : "The trend timeframe";
  const side = decision === "BUY" ? "BUY" : decision === "SELL" ? "SELL" : null;
  // Chi noi "cung phia / nguoc phia" khi quyet dinh co phia (BUY/SELL)
  // va regime co huong (UPTREND/DOWNTREND). Con lai chi mo ta regime.
  if (side !== null && (regime === "UPTREND" || regime === "DOWNTREND")) {
    const sideWord = side === "BUY" ? (vi ? "MUA" : "BUY") : vi ? "BÁN" : "SELL";
    const sameSide =
      (side === "BUY" && regime === "UPTREND") || (side === "SELL" && regime === "DOWNTREND");
    const dirWord =
      regime === "UPTREND"
        ? vi
          ? "xu hướng tăng"
          : "uptrend"
        : vi
          ? "xu hướng giảm"
          : "downtrend";
    return vi
      ? `${frameWord} đang trong ${dirWord} — ${sameSide ? "cùng phía" : "ngược phía"} với quyết định ${sideWord}.`
      : `${frameWord} is in a ${dirWord} — ${sameSide ? "the same side as" : "the opposite side to"} the ${sideWord} decision.`;
  }
  switch (regime) {
    case "UPTREND":
      return vi ? `${frameWord} đang trong xu hướng tăng.` : `${frameWord} is in an uptrend.`;
    case "DOWNTREND":
      return vi ? `${frameWord} đang trong xu hướng giảm.` : `${frameWord} is in a downtrend.`;
    case "RANGE":
      return vi ? `${frameWord} đang đi ngang.` : `${frameWord} is ranging.`;
    case "HIGH_VOLATILITY":
      return vi ? `${frameWord} đang biến động mạnh.` : `${frameWord} has high volatility.`;
    case "UNCERTAIN":
      return null;
  }
}

/**
 * S1 — Boi canh regime: mo ta regime khung thiet lap + khung xu
 * huong, va quan he cung phia / nguoc phia voi quyet dinh (khi co
 * phia). Khong lap lai regime khung vao lenh (explainer da noi).
 * Tra [] khi ca hai khung deu null hoac UNCERTAIN.
 */
export function skillRegimeContext(input: RegimeContextInput): string[] {
  const lines: string[] = [];
  if (input.setup !== null) {
    const line = regimeFitClause("setup", input.setup, input.decision, input.lang);
    if (line !== null) lines.push(line);
  }
  if (input.trend !== null) {
    const line = regimeFitClause("trend", input.trend, input.decision, input.lang);
    if (line !== null) lines.push(line);
  }
  return lines;
}

// --- S2: Quy tac quan ly rui ro (§2.4) ---

/** Dau vao S2: RiskPolicy + trang thai tai khoan rui ro (da tinh san) + plan. */
export interface RiskContextInput {
  /** % von rui ro moi lenh, dang thap phan (0,01 = 1%). */
  riskPct: number;
  /** Gioi han lo ngay, dang thap phan (0,02 = 2%). */
  dailyLossLimitPct: number;
  /** Gioi han drawdown tu dinh von, dang thap phan (0,1 = 10%). */
  drawdownLimitPct: number;
  /** So vi the mo toi da. */
  maxOpenPositions: number;
  /** Phan gioi han ngay da dung (0-1, co the > 1); null khi khong co so lieu. */
  dailyLossPctUsed: number | null;
  /** Tong rui ro mo / equity (0-1); null khi khong co so lieu. */
  openRiskPct: number | null;
  /** Drawdown tu dinh von (0-1); null khi khong co so lieu. */
  drawdownPct: number | null;
  /** So vi the dang mo (tat ca phia). */
  openPositionsCount: number;
  plan: TradePlan | null;
  /** Von hien tai (equity) cua tai khoan rui ro; null khi khong co so lieu. */
  equity: number | null;
  lang: AiExplanationLanguage;
}

/**
 * S2 — Quy tac quan ly rui ro: chi mo ta so lieu rui ro da tinh
 * (rui ro ke hoach, lo ngay, tong rui ro mo, drawdown, so vi the).
 * Khong goi y khoi luong / don bay / gia vao ra; khong neu so tien
 * rui ro khi plan khong co riskAmount (thieu spec).
 */
export function skillRiskContext(input: RiskContextInput): string[] {
  const lines: string[] = [];
  const vi = input.lang === "vi";

  // Rui ro cua ke hoach so voi gioi han moi lenh (riskAmount = von x
  // riskPct luc lap ke hoach; von hien tai co the da doi).
  if (
    input.plan !== null &&
    input.plan.riskAmount !== null &&
    input.equity !== null &&
    input.equity > 0
  ) {
    const planRiskPct = (input.plan.riskAmount / input.equity) * 100;
    lines.push(
      vi
        ? `Kế hoạch này rủi ro ${fmtPct(planRiskPct, input.lang)}% tài khoản, trong giới hạn ${fmtPct(input.riskPct * 100, input.lang)}% mỗi lệnh.`
        : `This plan risks ${fmtPct(planRiskPct, input.lang)}% of the account, within the ${fmtPct(input.riskPct * 100, input.lang)}% per-trade limit.`,
    );
  }

  // Lo ngay da dung / con lai truoc gioi han ngay.
  if (input.dailyLossPctUsed !== null && input.dailyLossPctUsed > 0) {
    const limitPct = input.dailyLossLimitPct * 100;
    const usedPct = input.dailyLossPctUsed * limitPct;
    if (input.dailyLossPctUsed >= 1) {
      lines.push(
        vi
          ? `Đã lỗ ${fmtPct(usedPct, input.lang)}% hôm nay — đã chạm giới hạn ngày ${fmtPct(limitPct, input.lang)}%.`
          : `Already down ${fmtPct(usedPct, input.lang)}% today — the daily limit of ${fmtPct(limitPct, input.lang)}% is reached.`,
      );
    } else {
      const remainingPct = (1 - input.dailyLossPctUsed) * limitPct;
      lines.push(
        vi
          ? `Đã lỗ ${fmtPct(usedPct, input.lang)}% hôm nay, còn ${fmtPct(remainingPct, input.lang)}% trước giới hạn ngày ${fmtPct(limitPct, input.lang)}%.`
          : `Already down ${fmtPct(usedPct, input.lang)}% today, with ${fmtPct(remainingPct, input.lang)}% left before the daily limit of ${fmtPct(limitPct, input.lang)}%.`,
      );
    }
  }

  // Tong rui ro mo.
  if (input.openRiskPct !== null && input.openRiskPct > 0) {
    lines.push(
      vi
        ? `Tổng rủi ro đang mở: ${fmtPct(input.openRiskPct * 100, input.lang)}% tài khoản.`
        : `Total open risk: ${fmtPct(input.openRiskPct * 100, input.lang)}% of the account.`,
    );
  }

  // Drawdown tu dinh von.
  if (input.drawdownPct !== null && input.drawdownPct > 0) {
    lines.push(
      vi
        ? `Drawdown từ đỉnh vốn: ${fmtPct(input.drawdownPct * 100, input.lang)}% (giới hạn ${fmtPct(input.drawdownLimitPct * 100, input.lang)}%).`
        : `Drawdown from peak equity: ${fmtPct(input.drawdownPct * 100, input.lang)}% (limit ${fmtPct(input.drawdownLimitPct * 100, input.lang)}%).`,
    );
  }

  // So vi the dang mo.
  if (input.openPositionsCount > 0) {
    lines.push(
      vi
        ? `Đang mở ${fmtInt(input.openPositionsCount, input.lang)}/${fmtInt(input.maxOpenPositions, input.lang)} vị thế.`
        : `${fmtInt(input.openPositionsCount, input.lang)}/${fmtInt(input.maxOpenPositions, input.lang)} positions open.`,
    );
  }

  return lines;
}

// --- S3: Boi canh thi truong (§2.4, O-AI-7) ---

/**
 * Su kien kinh te DA XAC MINH (ten + gio + muc anh huong). Chi su
 * kien da xac minh moi duoc dua vao — khong suy doan lich tu tin
 * tuc, khong dung cam xuc tin tuc (D-AI-09 / §1.2 muc 7).
 *
 * O-AI-7 (R4 chon khi code giai doan A, ghi ADR-0057): nguon lich
 * la MarketAux (khong phai FRED) — vi FRED chi co du lieu DA cong
 * bo (lich su), khong co lich su kien sap toi (ghi ro o dau
 * packages/market-context/src/fred.ts); MarketAux la tin tuc, noi
 * dung ve su kien sap toi co the kiem chung qua bai viet, va app da
 * co san luong tin MarketAux (subscribeNews). GIAI DOAN A CHUA CO
 * luong dua su kien da xac minh vao engine — engine truyen events
 * rong nen dong lich chua hien; viec map tin MarketAux -> su kien
 * da xac minh la lat rieng sau giai doan A (khong phinh lat nay).
 */
export interface EconomicEventInput {
  /** Ten su kien (vd. "CPI Mỹ"). */
  name: string;
  /** Moc gio su kien (epoch ms). */
  eventTs: number;
  /** Muc anh huong; chi "high" moi hien dong canh bao. */
  impact: "high" | "medium" | "low";
  /** Nguon da xac minh su kien. */
  source: "marketaux" | "fred";
}

/** Dau vao S3: moc thoi gian (driver truyen) + su kien da xac minh. */
export interface MarketContextInput {
  nowMs: number;
  events: readonly EconomicEventInput[];
  lang: AiExplanationLanguage;
}

/**
 * Phien giao dich theo gio UTC (cua so chuan cho XAUUSD, khong phai
 * gio cua broker cu the — ghi ro "gio UTC" trong cau). Vang giao
 * dich Chu Nhat 22:00 UTC — Thu Sau 21:00 UTC, nghi giua phien
 * 21:00–22:00 UTC moi ngay.
 */
function sessionOf(
  nowMs: number,
): "asian" | "london" | "overlap" | "new-york" | "break" | "closed" {
  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 Chu Nhat .. 6 Thu Bay
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (day === 6) return "closed";
  if (day === 0 && mins < 22 * 60) return "closed";
  if (day === 5 && mins >= 21 * 60) return "closed";
  if (mins >= 21 * 60 && mins < 22 * 60) return "break";
  if (mins >= 22 * 60 || mins < 7 * 60) return "asian";
  if (mins < 12 * 60) return "london";
  if (mins < 16 * 60) return "overlap";
  return "new-york";
}

function sessionLine(session: ReturnType<typeof sessionOf>, lang: AiExplanationLanguage): string {
  const vi = lang === "vi";
  switch (session) {
    case "asian":
      return vi
        ? "Đang trong phiên Á (22:00–07:00 giờ UTC)."
        : "In the Asian session (22:00–07:00 UTC).";
    case "london":
      return vi
        ? "Đang trong phiên London (07:00–12:00 giờ UTC)."
        : "In the London session (07:00–12:00 UTC).";
    case "overlap":
      return vi
        ? "Đang trong phiên London và New York cùng mở (12:00–16:00 giờ UTC)."
        : "London and New York sessions overlap (12:00–16:00 UTC).";
    case "new-york":
      return vi
        ? "Đang trong phiên New York (16:00–21:00 giờ UTC)."
        : "In the New York session (16:00–21:00 UTC).";
    case "break":
      return vi
        ? "Đang trong giờ nghỉ giữa phiên (21:00–22:00 giờ UTC)."
        : "In the daily break between sessions (21:00–22:00 UTC).";
    case "closed":
      return vi ? "Thị trường đang đóng cửa cuối tuần." : "The market is closed for the weekend.";
  }
}

function formatEventTime(eventTs: number, lang: AiExplanationLanguage): string {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(eventTs));
}

/**
 * S3 — Boi canh thi truong: phien giao dich hien tai + su kien kinh
 * te anh huong manh sap dien ra (trong 24h toi, toi da 3 su kien
 * gan nhat). Khong co su kien da xac minh thi chi co dong phien —
 * khong bia lich.
 */
export function skillMarketContext(input: MarketContextInput): string[] {
  const lines: string[] = [sessionLine(sessionOf(input.nowMs), input.lang)];
  const vi = input.lang === "vi";
  const upcoming = input.events
    .filter((e) => e.impact === "high" && e.eventTs > input.nowMs)
    .filter((e) => e.eventTs - input.nowMs <= 24 * 60 * 60 * 1000)
    .sort((a, b) => a.eventTs - b.eventTs)
    .slice(0, 3);
  for (const e of upcoming) {
    lines.push(
      vi
        ? `Tin ${e.name} lúc ${formatEventTime(e.eventTs, input.lang)} — biến động có thể tăng quanh giờ tin.`
        : `${e.name} at ${formatEventTime(e.eventTs, input.lang)} — volatility may rise around the release.`,
    );
  }
  return lines;
}

// --- S4: Chi phi giao dich (§2.4) ---

/** Dau vao S4: Trade Plan (spread / truot gia / phi / R:R sau chi phi). */
export interface CostContextInput {
  plan: TradePlan | null;
  lang: AiExplanationLanguage;
}

/**
 * S4 — Chi phi giao dich: R:R sau chi phi cua ke hoach + spread da
 * tru hay chua. Khong co plan thi []. Spread null thi noi ro "chua
 * tru spread vi khong co du lieu spread" (giong spreadNote cua plan)
 * — khong tuyen bo da tru khi chua tru.
 */
export function skillCostContext(input: CostContextInput): string[] {
  if (input.plan === null) return [];
  const vi = input.lang === "vi";
  const plan = input.plan;
  const rr = fmtRr(plan.rr, input.lang);
  const parts: string[] = [];
  if (plan.assumptions.spreadUsd !== null) {
    parts.push(
      vi
        ? `spread ${fmtPrice(plan.assumptions.spreadUsd, input.lang)} USD/lot`
        : `spread ${fmtPrice(plan.assumptions.spreadUsd, input.lang)} USD/lot`,
    );
  }
  if (plan.assumptions.slippageUsd > 0) {
    parts.push(
      vi
        ? `trượt giá ${fmtPrice(plan.assumptions.slippageUsd, input.lang)} USD/lot`
        : `slippage ${fmtPrice(plan.assumptions.slippageUsd, input.lang)} USD/lot`,
    );
  }
  if (plan.assumptions.feeUsd > 0) {
    parts.push(
      vi
        ? `phí ${fmtPrice(plan.assumptions.feeUsd, input.lang)} USD/lot`
        : `fees ${fmtPrice(plan.assumptions.feeUsd, input.lang)} USD/lot`,
    );
  }
  if (plan.assumptions.spreadUsd === null) {
    return [
      vi
        ? `R:R ${rr} là sau chi phí ước lượng — chưa trừ spread vì không có dữ liệu spread.`
        : `R:R ${rr} is after estimated costs — spread not subtracted because there is no spread data.`,
    ];
  }
  return [
    vi
      ? `R:R ${rr} là sau chi phí — đã trừ ${parts.join(", ")}.`
      : `R:R ${rr} is after costs — ${parts.join(", ")} already subtracted.`,
  ];
}

// --- S6: Boi canh vi mo FRED (SRC-MAP lat 1, thiet ke R3 §3.2) ---

/**
 * Dau vao S6: so lieu vi mo da tinh san (don vi %, vd. 4.32 = 4,32%).
 * Driver (desktop engine) map tu MacroSnapshot cua market-context —
 * decision khong import market-context de tranh lien ket package.
 * null = khong co du lieu (chua co key / loi fetch) -> khong dong.
 */
export interface MacroContextInput {
  /** Loi suat trai phieu My 10 nam (DGS10) + ky truoc. */
  treasury10y: { value: number; previous: number | null } | null;
  /** Lam phat CPI 12 thang + ky truoc. */
  cpi12m: { value: number; previous: number | null } | null;
  lang: AiExplanationLanguage;
}

/**
 * S6 — Boi canh vi mo: MOT dong so thuan (loi suat 10 nam + CPI 12
 * thang, kem ky truoc khi co), KHONG ham y huong gia, khong khuyen
 * nghi (D-AI-02 / D-SRC-01: mo ta, khong lam dac trung mo hinh).
 * Thieu ca hai so -> []; thieu mot so -> chi noi so con lai.
 */
export function skillMacroContext(input: MacroContextInput): string[] {
  const vi = input.lang === "vi";
  const parts: string[] = [];
  const t10 = input.treasury10y;
  if (t10 !== null && Number.isFinite(t10.value)) {
    const prev =
      t10.previous !== null && Number.isFinite(t10.previous)
        ? vi
          ? ` (kỳ trước ${fmtPct(t10.previous, input.lang)}%)`
          : ` (previous ${fmtPct(t10.previous, input.lang)}%)`
        : "";
    parts.push(
      vi
        ? `Lợi suất trái phiếu Mỹ 10 năm: ${fmtPct(t10.value, input.lang)}%${prev}.`
        : `US 10-year Treasury yield: ${fmtPct(t10.value, input.lang)}%${prev}.`,
    );
  }
  const cpi = input.cpi12m;
  if (cpi !== null && Number.isFinite(cpi.value)) {
    const prev =
      cpi.previous !== null && Number.isFinite(cpi.previous)
        ? vi
          ? ` (kỳ trước ${fmtPct(cpi.previous, input.lang)}%)`
          : ` (previous ${fmtPct(cpi.previous, input.lang)}%)`
        : "";
    parts.push(
      vi
        ? `Lạm phát CPI 12 tháng: ${fmtPct(cpi.value, input.lang)}%${prev}.`
        : `CPI inflation (12-month): ${fmtPct(cpi.value, input.lang)}%${prev}.`,
    );
  }
  return parts.length === 0 ? [] : [parts.join(" ")];
}
