/**
 * AI-ADV giai doan A — AI giai thich quyet dinh (D-AI-01, thiet ke §2.2).
 *
 * Ham thuan `explainDecision(snapshot, plan?, lang?)`: dien dat lai
 * quyet dinh cua Decision Engine bang loi, CHI tu bang chung da co
 * (DecisionSnapshot + TradePlan neu co). Khong tu tao gia / chi bao /
 * khuyen nghi ngoai du lieu — moi dong truy vet duoc toi 1 field
 * (TC-29). Khong `Date.now`, khong `Math.random`, khong doc Hub/store.
 *
 * Ran gioi (D-AI-02, §2.3): moi cau deu la DIEN DAT ("quyet dinh la
 * MUA vi..."), KHONG BAO GIO la khuyen ("nen mua"). Cau chu mau o
 * day la mau ky thuat — R5 chot cau chu cuoi truoc khi merge (O-AI-3).
 *
 * Ngon ngu: mau cau song ngu vi/en trong module (tham so `lang`,
 * mac dinh "vi"). Khong dung i18n.ts cua desktop o day vi day la
 * package thuan (Node-testable, khong import React/Tauri).
 *
 * Le ch so voi vi du thiet ke §2.2 (ghi ADR-0057):
 * - Vi du viet "nhom Xu huong dong gop 20/25" — con so dong gop can
 *   trong so nhom (weights), ma DecisionSnapshot KHONG co. Giai doan A
 *   chi noi diem tho cua nhom (field that, thang 0-100) va xep hang
 *   nhom cao nhat — khong tuyen bo dong gop theo trong so.
 * - Vi du viet TP1 "(khang cu gan nhat)" — TradePlan KHONG ghi nguon
 *   goc cua TP1 (zone hay ATR fallback) nen khong tuyen bo; chi neu
 *   so TP1.
 * - Dong quyet dinh khong noi PRE/CONFIRM: DecisionSnapshot khong co
 *   trang thai may — trang thai thiet lap do panel hien o muc rieng.
 * - Diem nhom = 0 co the nghia la "khong tinh" (nhom bi loai) chu
 *   khong phai "yeu" — explainer CHI xep hang nhom co diem > 0, khong
 *   bao gio dien giai nhom 0 la yeu nhat.
 */

import type { Regime } from "@goldpulse/regime";
import type { DecisionSnapshot, ScoreBreakdown, TradePlan } from "./types.js";

export type AiExplanationLanguage = "vi" | "en";

/**
 * Guard tu ngu (AI-03, thiet ke §8): khong bao gio xuat hien trong
 * bat ky dong AI nao (giai doan A + B). Danh sach tieng Viet theo
 * dung thiet ke; tieng Anh la ban dich tuong duong. Them "nen mua /
 * nen ban" (va "should buy / should sell"): ranh gioi giai thich /
 * khuyen (§2.3) — mau cau giai thich khong duoc vuot sang khuyen.
 */
export const AI_FORBIDDEN_WORDING_VI: readonly string[] = [
  "chắc thắng",
  "đảm bảo lợi nhuận",
  "xác suất thắng",
  "tỷ lệ thắng",
  "dự báo chính xác",
  "tín hiệu VIP",
  "nên mua",
  "nên bán",
];

export const AI_FORBIDDEN_WORDING_EN: readonly string[] = [
  "guaranteed win",
  "guaranteed profit",
  "win probability",
  "win rate",
  "accurate forecast",
  "VIP signal",
  "should buy",
  "should sell",
];

/** true khi bat ky dong nao chua tu ngu cam (AI-03) — dung trong test. */
export function containsForbiddenAiWording(lines: readonly string[]): boolean {
  const all = [...AI_FORBIDDEN_WORDING_VI, ...AI_FORBIDDEN_WORDING_EN].map((w) => w.toLowerCase());
  return lines.some((line) => {
    const lower = line.toLowerCase();
    return all.some((w) => lower.includes(w));
  });
}

// --- Dinh dang so (giong DecisionPanel: diem 1 chu so thap phan,
// gia 2 chu so — dung Intl nhu cac module khac trong repo) ---

/** Diem 0-100: 1 chu so thap phan (vd. 81,2 / 81.2). */
export function fmtScore(value: number, lang: AiExplanationLanguage): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** Gia: < 0,01 thi 4 chu so thap phan, con lai 2 chu so, co phan nhom. */
export function fmtPrice(value: number, lang: AiExplanationLanguage): string {
  const locale = lang === "vi" ? "vi-VN" : "en-US";
  if (Math.abs(value) !== 0 && Math.abs(value) < 0.01) {
    return value.toLocaleString(locale, {
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    });
  }
  return value.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** R:R: toi da 2 chu so thap phan (vd. 1,6). */
export function fmtRr(value: number, lang: AiExplanationLanguage): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** Phan tram (gia tri 0-100): toi da 2 chu so thap phan (vd. 0,8%). */
export function fmtPct(value: number, lang: AiExplanationLanguage): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** So nguyen hien thi (vd. do tin cay regime 90/100). */
export function fmtInt(value: number, lang: AiExplanationLanguage): string {
  return Math.round(value).toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 0,
  });
}

// --- Nhan (khop nhan i18n decision.scoreGroup.* / decision.regime* ---

const GROUP_LABELS: Record<keyof ScoreBreakdown, { vi: string; en: string }> = {
  trend: { vi: "Xu hướng", en: "Trend" },
  momentum: { vi: "Động lượng", en: "Momentum" },
  volume: { vi: "Volume", en: "Volume" },
  structure: { vi: "Cấu trúc", en: "Structure" },
  volatility: { vi: "Biến động", en: "Volatility" },
  mtf: { vi: "Đa khung (MTF)", en: "Multi-timeframe (MTF)" },
};

const SCORE_GROUPS: readonly (keyof ScoreBreakdown)[] = [
  "trend",
  "momentum",
  "volume",
  "structure",
  "volatility",
  "mtf",
];

function regimeLabel(regime: Regime, lang: AiExplanationLanguage): string {
  switch (regime) {
    case "UPTREND":
      return lang === "vi" ? "xu hướng tăng" : "uptrend";
    case "DOWNTREND":
      return lang === "vi" ? "xu hướng giảm" : "downtrend";
    case "RANGE":
      return lang === "vi" ? "đi ngang" : "ranging";
    case "HIGH_VOLATILITY":
      return lang === "vi" ? "biến động mạnh" : "high volatility";
    case "UNCERTAIN":
      return lang === "vi" ? "không rõ" : "uncertain";
  }
}

/**
 * Ma ly do cua Gate -> cau giai thich (mo ta, khong khuyen). Ma chua
 * co trong bang thi tra nguyen ma (trung thuc, khong bia nhan) — giong
 * reasonLabel o DecisionPanel. Khong chua so trong cau (de TC-29
 * kiem duoc: moi so trong dong giai thich deu la field snapshot/plan;
 * rieng "60" cua REGIME_CAP la hang so cong, khong phai field, nen
 * cau nay khong neu so).
 */
function reasonClause(code: string, lang: AiExplanationLanguage): string {
  const vi = lang === "vi";
  switch (code) {
    case "GATE_MARKET_CLOSED":
      return vi ? "Thị trường đang đóng cửa." : "The market is closed.";
    case "GATE_PROVIDER_DOWN":
      return vi ? "Mất kết nối nguồn dữ liệu." : "The data provider is down.";
    case "GATE_TIME_SYNC":
      return vi
        ? "Đồng hồ chưa đồng bộ — chưa tính được quyết định."
        : "The clock is not synced — the decision cannot be computed.";
    case "GATE_DATA":
      return vi
        ? "Dữ liệu lỗi, thiếu hoặc cũ — hệ thống chặn tín hiệu thay vì đoán."
        : "Data is bad, missing, or stale — the system blocks the signal instead of guessing.";
    case "WARMUP":
      return vi
        ? "Đang warm-up — chưa đủ nến để tính điểm."
        : "Warming up — not enough candles to compute scores yet.";
    case "INSUFFICIENT_GROUPS":
      return vi
        ? "Chưa đủ nhóm có dữ liệu để tính điểm."
        : "Not enough groups have data to compute scores.";
    case "REGIME_CAP":
      return vi
        ? "Điểm đang bị chặn vì khung vào lệnh đi ngược phía đang xét — hệ thống không giao dịch ngược xu hướng mặc định."
        : "Scores are capped because the entry timeframe trends against the side under review — the system does not trade against the trend by default.";
    case "BELOW_THRESHOLD":
      return vi
        ? "Điểm chưa đạt ngưỡng tối thiểu để chọn một phía."
        : "Scores have not reached the minimum threshold to select a side.";
    case "REGIME_HIGH_VOL":
      return vi
        ? "Biến động đang mạnh — hệ thống thận trọng, chưa chọn phía."
        : "Volatility is high — the system is cautious and has not selected a side.";
    case "REGIME_UNCERTAIN":
      return vi
        ? "Regime chưa xác định rõ — chưa đủ cơ sở để chọn phía."
        : "The regime is not clearly identified — there is not enough basis to select a side.";
    case "REGIME_RANGE":
      return vi
        ? "Thị trường đang đi ngang — không có xu hướng rõ ràng để chọn phía."
        : "The market is ranging — there is no clear trend to select a side.";
    case "MTF_CONFLICT":
      return vi
        ? "Xung đột đa khung — khung lớn hơn đi ngược phía đang xét, nên quyết định là CHỜ."
        : "Multi-timeframe conflict — a higher timeframe moves against the side under review, so the decision is WAIT.";
    case "RISK_DAILY_LOSS":
      return vi
        ? "Đã chạm giới hạn lỗ ngày — không mở thiết lập mới."
        : "The daily loss limit is reached — no new setup is opened.";
    case "RISK_OPEN_EXPOSURE":
      return vi
        ? "Tổng rủi ro đang mở đã vượt giới hạn."
        : "Total open risk has exceeded the limit.";
    case "RISK_DRAWDOWN":
      return vi ? "Đã chạm giới hạn drawdown." : "The drawdown limit is reached.";
    case "RISK_MAX_POSITIONS":
      return vi ? "Đã đủ số vị thế mở tối đa." : "The maximum number of open positions is reached.";
    case "SPREAD_TOO_WIDE":
      return vi
        ? "Spread quá rộng so với ATR — chưa vào lệnh được."
        : "Spread is too wide relative to ATR — no entry yet.";
    case "NO_INVALIDATION":
      return vi
        ? "Không xác định được mức vô hiệu — chưa lập được kế hoạch."
        : "No invalidation level could be identified — no plan was built.";
    case "SCORE_DROP":
      return vi
        ? "Điểm đã giảm dưới ngưỡng giữ thiết lập."
        : "Scores have dropped below the level that keeps the setup.";
    default:
      return vi ? `Mã ${code}.` : `Code ${code}.`;
  }
}

/**
 * Chuyen muc gia vo hieu (number, vd. DecisionResult.invalidation)
 * thanh chuoi dieu kien cho DecisionSnapshot.invalidation (string —
 * "Dieu kien lam setup mat hieu luc", types.ts).
 *
 * Huong vuot muc theo D-63: SL dat vuot muc vo hieu ve phia bat loi
 * (BUY: SL = invalidation − 0,5×ATR; SELL: SL = invalidation +
 * 0,5×ATR) — nen gia vuot muc theo huong do thi thiet lap mat hieu
 * luc. Quyet dinh khong co phia (WAIT/NO_TRADE/INSUFFICIENT_DATA)
 * thi chi neu muc gia, khong tuyen bo huong (khong biet phia dan dau
 * tu decision).
 */
export function invalidationCondition(
  price: number,
  decision: "BUY" | "SELL" | "WAIT" | "NO_TRADE" | "INSUFFICIENT_DATA",
  lang: AiExplanationLanguage,
): string {
  const vi = lang === "vi";
  const p = fmtPrice(price, lang);
  if (decision === "BUY") {
    return vi ? `giá xuống dưới ${p}` : `price below ${p}`;
  }
  if (decision === "SELL") {
    return vi ? `giá lên trên ${p}` : `price above ${p}`;
  }
  return p;
}

/**
 * Giai thich quyet dinh bang loi (AI-ADV giai doan A, thiet ke §2.2).
 *
 * - Chi dung field cua `snapshot` (+ `plan` neu co). Moi so trong
 *   dong chu deu la field: diem, diem nhom, do tin cay regime, muc
 *   vo hieu, gia / R:R cua plan. Thang "/100" la thang co dinh cua
 *   diem, khong phai du lieu.
 * - Chi in dong diem / nhom khi quyet dinh co diem (BUY/SELL/WAIT).
 *   NO_TRADE / INSUFFICIENT_DATA chi in dong quyet dinh + ly do cong
 *   chan (AI-02) — khong neu diem tho (diem tho khi Gate chan khong
 *   phai diem quyet dinh).
 * - Dong ke hoach chi khi quyet dinh la BUY/SELL (ke hoach thuoc ve
 *   quyet dinh hien tai; WAIT/NO_TRADE co the van giu ke hoach cu da
 *   xac nhan — muc Ke hoach cua panel hien rieng).
 */
export function explainDecision(
  snapshot: DecisionSnapshot,
  plan: TradePlan | null = null,
  lang: AiExplanationLanguage = "vi",
): string[] {
  const lines: string[] = [];
  const vi = lang === "vi";
  const scored =
    snapshot.decision === "BUY" || snapshot.decision === "SELL" || snapshot.decision === "WAIT";

  // 1. Dong quyet dinh (+ diem khi co diem).
  if (snapshot.decision === "BUY") {
    lines.push(
      vi
        ? `Quyết định là MUA — điểm MUA ${fmtScore(snapshot.buyScore, lang)} cao hơn điểm BÁN ${fmtScore(snapshot.sellScore, lang)}.`
        : `The decision is BUY — the BUY score ${fmtScore(snapshot.buyScore, lang)} is higher than the SELL score ${fmtScore(snapshot.sellScore, lang)}.`,
    );
  } else if (snapshot.decision === "SELL") {
    lines.push(
      vi
        ? `Quyết định là BÁN — điểm BÁN ${fmtScore(snapshot.sellScore, lang)} cao hơn điểm MUA ${fmtScore(snapshot.buyScore, lang)}.`
        : `The decision is SELL — the SELL score ${fmtScore(snapshot.sellScore, lang)} is higher than the BUY score ${fmtScore(snapshot.buyScore, lang)}.`,
    );
  } else if (snapshot.decision === "WAIT") {
    lines.push(
      vi
        ? `Quyết định là CHỜ — điểm MUA ${fmtScore(snapshot.buyScore, lang)} và điểm BÁN ${fmtScore(snapshot.sellScore, lang)} chưa chọn được một phía.`
        : `The decision is WAIT — the BUY score ${fmtScore(snapshot.buyScore, lang)} and SELL score ${fmtScore(snapshot.sellScore, lang)} do not select a side.`,
    );
  } else if (snapshot.decision === "NO_TRADE") {
    lines.push(
      vi
        ? "Quyết định là KHÔNG GIAO DỊCH — hệ thống đã chặn tín hiệu."
        : "The decision is NO TRADE — the system blocked the signal.",
    );
  } else {
    lines.push(
      vi
        ? "Chưa đủ dữ liệu — chưa tính được điểm, chưa có quyết định."
        : "Not enough data — scores cannot be computed yet, so there is no decision.",
    );
  }

  // 2. Nhom diem cao nhat cua phia dan dau (chi khi co diem).
  // Chi xep hang nhom co diem > 0: diem 0 co the la "khong tinh"
  // (nhom bi loai) chu khong phai "yeu" (xem ghi chu dau file).
  if (scored) {
    const dominantSide: "BUY" | "SELL" = snapshot.buyScore >= snapshot.sellScore ? "BUY" : "SELL";
    const breakdown = dominantSide === "BUY" ? snapshot.breakdownBuy : snapshot.breakdownSell;
    const ranked = SCORE_GROUPS.filter((g) => breakdown[g] > 0).sort(
      (a, b) => breakdown[b] - breakdown[a],
    );
    const top = ranked.slice(0, 2);
    if (top.length > 0) {
      const parts = top.map((g) => `${GROUP_LABELS[g][lang]} ${fmtScore(breakdown[g], lang)}/100`);
      const sideWord = dominantSide === "BUY" ? (vi ? "MUA" : "BUY") : vi ? "BÁN" : "SELL";
      lines.push(
        vi
          ? `Nhóm cao nhất phía ${sideWord}: ${parts.join(", ")}.`
          : `Highest groups for ${sideWord}: ${parts.join(", ")}.`,
      );
    }
  }

  // 3. Regime khung vao lenh (field snapshot.regime).
  lines.push(
    vi
      ? `Regime khung vào lệnh: ${regimeLabel(snapshot.regime, lang)}${snapshot.regimeConfidence === null ? "" : ` (độ tin cậy ${fmtInt(snapshot.regimeConfidence, lang)}/100)`}.`
      : `Entry-timeframe regime: ${regimeLabel(snapshot.regime, lang)}${snapshot.regimeConfidence === null ? "" : ` (confidence ${fmtInt(snapshot.regimeConfidence, lang)}/100)`}.`,
  );

  // 4. Ly do cong chan (reasonsAgainst = ma Gate).
  for (const code of snapshot.reasonsAgainst) {
    lines.push(reasonClause(code, lang));
  }

  // 5. Dieu kien vo hieu (field snapshot.invalidation — CHUOI dieu
  // kien, khong phai gia; engine chuyen muc gia thanh chuoi dieu kien
  // bang invalidationCondition). In nguyen van, khong dinh dang lai.
  if (snapshot.invalidation !== null) {
    lines.push(
      vi ? `Mức vô hiệu: ${snapshot.invalidation}.` : `Invalidation: ${snapshot.invalidation}.`,
    );
  }

  // 6. Ke hoach (chi khi quyet dinh la BUY/SELL — xem ghi chu ham).
  if (plan !== null && (snapshot.decision === "BUY" || snapshot.decision === "SELL")) {
    lines.push(
      vi
        ? `Kế hoạch: vào ${fmtPrice(plan.entry, lang)} · SL ${fmtPrice(plan.sl, lang)} · TP1 ${fmtPrice(plan.tp1, lang)} · R:R ${fmtRr(plan.rr, lang)} (sau chi phí).`
        : `Plan: entry ${fmtPrice(plan.entry, lang)} · SL ${fmtPrice(plan.sl, lang)} · TP1 ${fmtPrice(plan.tp1, lang)} · R:R ${fmtRr(plan.rr, lang)} (after costs).`,
    );
  }

  // 7. Co chat luong du lieu (field snapshot.quality).
  if (snapshot.quality.stale) {
    lines.push(vi ? "Dữ liệu đang cũ." : "Data is stale.");
  }
  if (snapshot.quality.hasUnpatchedGap) {
    lines.push(vi ? "Còn gap chưa vá trong dữ liệu." : "There is an unpatched gap in the data.");
  }

  return lines;
}
