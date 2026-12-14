import { useEffect, useState, type ReactNode } from "react";
import { volumeKindLabel } from "@goldpulse/core";
import type { WsCloseInfo } from "@goldpulse/core";
import type { AlertState } from "@goldpulse/alerts";
import {
  dayKeyInVietnam,
  isOnboardingBlocking,
  nextVietnamMidnightMs,
  selectContextualWarnings,
  selectWaitCopy,
  shouldShowDailyTip,
} from "@goldpulse/onboarding";
import type { ContextualWarning } from "@goldpulse/onboarding";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { ContractSpecForm } from "./ContractSpecForm.js";
import { FRED_ATTRIBUTION, type MacroIndicator } from "@goldpulse/market-context";
import {
  formatSpotDiff,
  formatSpotPct,
  formatSpotPrice,
  type SpotCheck,
} from "../engine/spot-check-service.js";
import {
  formatFundingPct,
  formatOpenInterest,
  FUNDING_EXTREME_THRESHOLD_PCT,
  type FundingRow,
} from "../engine/binance-funding-service.js";

/** localStorage: ngay da hien tooltip thiet lap lan dau / nhac nhe trong ngay. */
const FIRST_SETUP_TIP_KEY = "goldpulse.onboarding.firstSetupTip.v1";
const SETUP_NUDGE_KEY = "goldpulse.onboarding.setupNudge.v1";
/** localStorage: da xem 3 y onboarding lan dau mo tab Quyet dinh (R5 2026-12-12 §6). */
const DECISION_ONBOARDING_KEY = "goldpulse.onboarding.decisionTab.v1";

/**
 * Decision Panel (V11-3 §4.3) — muc tren cung cua tab "Quyet dinh".
 * CHI DOC STORE (decisionPanels do engine xay) — khong cham Hub.
 * V11-3 chi hien WAIT + du lieu that: khong diem so, khong MUA/BAN,
 * khong Trade Plan. Moi muc chua co du lieu that hien trang thai
 * trong trung thuc ("chua co", "o V11-4b"), khong mock, khong so gia.
 * Tu ngu R5 theo thiet ke §4.4 (ban nhap, Founder chua phe duyet —
 * O-V11-3-2; neu Founder sua, cap nhat o V11-4a).
 */

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/**
 * D-WARM-03: cau giai thich cho khung warm-up short (tai xong ma
 * thieu, khong loi) — 2 bien the: dang cho tu thu lai sau 5 phut
 * hay da het luot tu thu. Placeholder {tf}/{closed}/{required}
 * theo mau indicator.* (PR #55) — R5 ra chu sau (O-WARM-4).
 */
function warmupShortText(
  t: (key: string) => string,
  w: { tf: string; closedCount: number; required: number; shortRetryPending: boolean },
): string {
  const key = w.shortRetryPending ? "decision.warmupShortRetrying" : "decision.warmupShort";
  const fallback = w.shortRetryPending
    ? "Đã tải {tf} {closed}/{required} — chưa đủ {required} nến, quyết định chưa chạy. Đang thử tải lại sau 5 phút."
    : "Đã tải {tf} {closed}/{required} — chưa đủ {required} nến, quyết định chưa chạy.";
  return tx(t, key, fallback)
    .replaceAll("{tf}", w.tf)
    .replaceAll("{closed}", String(w.closedCount))
    .replaceAll("{required}", String(w.required));
}

/** Nhan trang thai may canh bao (giong alertStateLabel o RightPanel). */
function conditionStateLabel(t: (key: string) => string, st: AlertState): string {
  switch (st) {
    case "ARMED":
      return tx(t, "alert.stateArmed", "Theo dõi");
    case "PRE_ALERT":
      return tx(t, "alert.statePre", "Sớm");
    case "CONFIRMED":
      return tx(t, "alert.stateConfirmed", "Đã xác nhận");
    case "CANCELLED":
      return tx(t, "alert.stateCancelled", "Đã hủy");
    case "COOLDOWN":
      return tx(t, "alert.stateCooldown", "Nghỉ");
    default:
      return tx(t, "alert.stateIdle", "Chờ");
  }
}

function formatNumber(value: number, lang: string): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 0.01) return value.toFixed(4);
  if (abs < 100) return value.toFixed(2);
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 2,
  });
}

function formatPct(value: number, lang: string): string {
  const pct = value * 100;
  return `${pct.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 2,
  })}%`;
}

function formatTime(ms: number, lang: string): string {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

/**
 * Hotfix WS (ADR-0050 §5.2): nhan ma dong socket theo bang tra
 * §5.1 (1006 = dong bat thuong hay gap nhat voi trial WS). Tra null
 * khi ma khong co trong bang — hien "ma NNNN" tran, khong bia nhan.
 */
function wsCloseCodeLabel(code: number, t: (key: string) => string): string | null {
  const key = `decision.wsCloseCode.${code}`;
  const v = t(key);
  return v === key ? null : v;
}

/** Hotfix WS (ADR-0050 §5.2): "ma 1006 (dong bat thuong) luc 14:25:31, lan thu 3". */
function formatWsClose(close: WsCloseInfo, lang: string, t: (key: string) => string): string {
  const time = formatTime(close.atMs, lang);
  const at = tx(t, "decision.wsCloseAt", "lúc");
  const attempt = tx(t, "decision.wsCloseAttempt", "lần thử");
  const codeWord = tx(t, "decision.wsCloseCodeWord", "mã");
  if (close.code === null) {
    return `${tx(t, "decision.wsCloseUnknown", "không rõ mã đóng")} ${at} ${time}, ${attempt} ${close.attempt}`;
  }
  const label = wsCloseCodeLabel(close.code, t);
  const codePart =
    label === null ? `${codeWord} ${close.code}` : `${codeWord} ${close.code} (${label})`;
  return `${codePart} ${at} ${time}, ${attempt} ${close.attempt}`;
}

function formatDayTime(ms: number, lang: string): string {
  return new Intl.DateTimeFormat(lang === "vi" ? "vi-VN" : "en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ms));
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="gp-decision-section">
      <div className="gp-decision-section-title">{title}</div>
      {children}
    </div>
  );
}

function Row({ label, value, title }: { label: string; value: ReactNode; title?: string }) {
  return (
    <div className="gp-decision-row" title={title}>
      <span className="gp-decision-label">{label}</span>
      <span className="gp-decision-value">{value}</span>
    </div>
  );
}

function formatScore(value: number, lang: string): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    maximumFractionDigits: 1,
  });
}

/** So % dang diem phan tram (4.32 -> "4,32" vi / "4.32" en) — khac formatPct (phan so). */
function formatPctPoints(value: number, lang: string): string {
  return value.toLocaleString(lang === "vi" ? "vi-VN" : "en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

/** Ngay so lieu FRED "YYYY-MM-DD" -> "DD/MM/YYYY" (vi) / "D Mon YYYY" (en, tranh doc nham thang/ngay). */
const EN_MONTH_ABBR = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

function formatMacroDate(iso: string, lang: string): string {
  const [y, m, d] = iso.split("-");
  if (y === undefined || m === undefined || d === undefined) return iso;
  if (lang === "vi") return `${d}/${m}/${y}`;
  const month = EN_MONTH_ABBR[Number(m) - 1];
  return month === undefined ? iso : `${Number(d)} ${month} ${y}`;
}

/** Gia tri 1 chi so vi mo: "4,32% · kỳ trước 4,28% (+0,04) · số liệu ngày 10/12/2026". */
function macroValueText(t: (key: string) => string, ind: MacroIndicator, lang: string): string {
  const parts = [`${formatPctPoints(ind.value, lang)}%`];
  if (ind.previous !== null) {
    const prevWord = tx(t, "decision.macroPrevious", "kỳ trước");
    const changeUnit = tx(t, "decision.macroChangeUnit", "điểm %");
    const change =
      ind.change !== null
        ? ` (${ind.change > 0 ? "+" : ""}${formatPctPoints(ind.change, lang)} ${changeUnit})`
        : "";
    parts.push(`${prevWord} ${formatPctPoints(ind.previous, lang)}%${change}`);
  }
  const dateWord = tx(t, "decision.macroDataDate", "số liệu ngày");
  parts.push(`${dateWord} ${formatMacroDate(ind.date, lang)}`);
  return parts.join(" · ");
}

/**
 * Dong doi chieu spot (SRC-MAP lat 2, R3 §3.3): "3.788,5 — lệch
 * +0,3 (+0,01%) so với Twelve Data · 12:04:30"; crypto kem thay
 * doi 24 gio khi CoinGecko tra ve. So thuan, khong ham y huong.
 */
function spotCheckValueText(
  t: (key: string) => string,
  check: SpotCheck,
  lang: "vi" | "en",
): string {
  const diffWord = tx(t, "decision.spotDiff", "lệch");
  const vsWord = fillTemplate(tx(t, "decision.spotVsMain", "so với {source}"), {
    source: check.mainSource,
  });
  const time = new Date(check.polledAtMs).toLocaleTimeString(lang === "vi" ? "vi-VN" : "en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = [
    `${formatSpotPrice(check.spotPrice, lang)} — ${diffWord} ${formatSpotDiff(check.diff, check.mainPrice, lang)} (${formatSpotPct(check.diffPct, lang)}) ${vsWord}`,
  ];
  if (check.change24hPct !== null) {
    const changeWord = tx(t, "decision.spotChange24h", "24 giờ");
    parts.push(`${changeWord} ${formatSpotPct(check.change24hPct, lang, 1)}`);
  }
  parts.push(time);
  return parts.join(" · ");
}

/**
 * Dong funding/OI (SRC-MAP lat 5, R3 §3.7): "Funding +0,0100% ·
 * ky tiep theo 15:00 (gio VN) · Open interest 12.345,68".
 * So thuan mo ta, khong ham y huong.
 */
function fundingRowText(
  t: (key: string) => string,
  row: FundingRow,
  lang: "vi" | "en",
): string {
  const parts = [
    `${tx(t, "decision.fundingRate", "Funding")} ${formatFundingPct(row.fundingRatePct, lang)}`,
  ];
  if (row.nextFundingTimeMs !== null) {
    const time = new Date(row.nextFundingTimeMs).toLocaleTimeString(
      lang === "vi" ? "vi-VN" : "en-US",
      { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" },
    );
    parts.push(`${tx(t, "decision.fundingNext", "kỳ tiếp theo")} ${time} (${lang === "vi" ? "giờ VN" : "VN time"})`);
  }
  if (row.openInterest !== null) {
    parts.push(
      `${tx(t, "decision.fundingOi", "Open interest")} ${formatOpenInterest(row.openInterest, lang)}`,
    );
  }
  return parts.join(" · ");
}

function fillTemplate(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, value);
  }
  return out;
}

/** Tu dinh nghia / MUA-BAN theo ngon ngu (D-51: Tang/Giam). */
function sideWord(side: "BUY" | "SELL", lang: string): string {
  if (lang === "vi") return side === "BUY" ? "MUA" : "BÁN";
  return side;
}

function dirWord(dir: "up" | "down", lang: string): string {
  if (lang === "vi") return dir === "up" ? "tăng" : "giảm";
  return dir === "up" ? "rising" : "falling";
}

function regimeLabel(
  regime: "UPTREND" | "DOWNTREND" | "RANGE" | "HIGH_VOLATILITY" | "UNCERTAIN" | null,
  t: (key: string) => string,
): string {
  switch (regime) {
    case "UPTREND":
      return tx(t, "decision.regimeUptrend", "Tăng");
    case "DOWNTREND":
      return tx(t, "decision.regimeDowntrend", "Giảm");
    case "RANGE":
      return tx(t, "decision.regimeRange", "Đi ngang");
    case "HIGH_VOLATILITY":
      return tx(t, "decision.regimeHighVolatility", "Biến động mạnh");
    case "UNCERTAIN":
      return tx(t, "decision.regimeUncertain", "Không rõ");
    default:
      return "—";
  }
}

function scoreGroupLabel(
  group: "trend" | "momentum" | "volume" | "structure" | "volatility" | "mtf",
  t: (key: string) => string,
): string {
  return tx(t, `decision.scoreGroup.${group}`, group);
}

/**
 * Ma ly do (gate/service) -> chu tieng Viet/Anh hien thi. Ma chua co
 * nhan thi tra nguyen ma (trung thuc, khong bia nhan).
 */
function reasonLabel(code: string, t: (key: string) => string): string {
  switch (code) {
    case "SCORE_DROP":
      return tx(t, "decision.cancelScoreDrop", "Điểm giảm");
    case "GATE_DATA":
      return tx(t, "decision.cancelGateData", "Dữ liệu lỗi");
    case "RR_FAILED":
      return tx(t, "decision.cancelRrFailed", "R:R không đạt");
    case "MTF_CONFLICT":
      return tx(t, "decision.cancelMtfConflict", "Xung đột đa khung");
    case "RISK_DAILY_LOSS":
      return tx(t, "decision.cancelRiskDailyLoss", "Chạm giới hạn lỗ ngày");
    case "RISK_OPEN_EXPOSURE":
      return tx(t, "decision.cancelRiskOpenExposure", "Vượt tổng rủi ro mở");
    case "RISK_DRAWDOWN":
      return tx(t, "decision.cancelRiskDrawdown", "Chạm giới hạn drawdown");
    case "RISK_MAX_POSITIONS":
      return tx(t, "decision.cancelRiskMaxPositions", "Đã đủ số vị thế mở tối đa");
    case "SPREAD_TOO_WIDE":
      return tx(t, "decision.cancelSpreadTooWide", "Spread quá rộng");
    case "NO_INVALIDATION":
      return tx(t, "decision.cancelNoInvalidation", "Không có mức vô hiệu");
    default:
      return code;
  }
}

const SCORE_GROUPS = ["trend", "momentum", "volume", "structure", "volatility", "mtf"] as const;

/** Render 1 canh bao theo boi canh §2.3 (nguyen van R5, chi dien so that). */
function contextualWarningText(
  w: ContextualWarning,
  t: (key: string) => string,
  lang: string,
): string {
  switch (w.kind) {
    case "spreadHigh":
      return fillTemplate(t("riskwarning.spreadHigh"), {
        ratio: w.spreadAtrRatio === undefined ? "—" : w.spreadAtrRatio.toFixed(2),
      });
    case "atrSpike":
      return t("riskwarning.atrSpike");
    case "correlation":
      return fillTemplate(t("riskwarning.correlation"), { n: String(w.openPositions ?? 0) });
    case "dailyLoss":
      return fillTemplate(t("riskwarning.dailyLoss"), {
        limit: formatPct(w.limitPct ?? 0, lang),
        reset:
          w.resetAtMs === null || w.resetAtMs === undefined
            ? "—"
            : formatDayTime(w.resetAtMs, lang),
      });
    case "drawdown":
      return fillTemplate(t("riskwarning.drawdown"), {
        limit: formatPct(w.limitPct ?? 0, lang),
      });
  }
}

/**
 * Muc mo rong "Cach doc tab nay" (R5 ban cuoi 2026-12-12 §1-§6,
 * Founder 17:49) — mac dinh thu gon, bam tieu de de mo. Chu nguyen
 * van R5 qua i18n decision.*; chi hien thi, khong doi logic.
 */
function HowToReadSection() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const note = (key: string) => (
    <div key={key} className="gp-decision-note">
      {t(key)}
    </div>
  );
  const subTitle = (key: string) => (
    <div key={key} className="gp-decision-section-title">
      {t(key)}
    </div>
  );
  return (
    <div className="gp-decision-section">
      <button
        type="button"
        className="gp-decision-section-title"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {`${open ? "▾" : "▸"} ${tx(t, "decision.howToReadTitle", "Cách đọc tab này")}`}
      </button>
      {open && (
        <>
          {note("decision.intro")}
          {note("decision.introAi")}
          {subTitle("decision.inputsTitle")}
          {[
            "decision.input.priceHistory",
            "decision.input.indicators",
            "decision.input.supportResistance",
            "decision.input.volume",
            "decision.input.volatilitySpread",
            "decision.input.riskAccount",
            "decision.input.context",
          ].map(note)}
          {subTitle("decision.statesTitle")}
          {(
            [
              ["decision.stateLabel.warmup", "decision.stateWarmupMeaning"],
              ["decision.stateLabel.wait", "decision.stateWaitMeaning"],
              ["decision.stateLabel.pre", "decision.statePreNote"],
              ["decision.stateLabel.confirmed", "decision.stateConfirmedNote"],
              ["decision.stateLabel.cancelled", "decision.stateCancelNext"],
              ["decision.stateLabel.noTrade", "decision.stateNoTradeMeaning"],
              ["decision.stateLabel.noData", "decision.stateNoDataMeaning"],
            ] as const
          ).map(([labelKey, meaningKey]) => (
            <div key={labelKey} className="gp-decision-note">
              <strong>{t(labelKey)}</strong>
              {` — ${t(meaningKey)}`}
            </div>
          ))}
          {note("decision.stateChangeNote")}
          {note("decision.regimeExplain")}
          {note("decision.scoreHowItWorks")}
          {note("decision.tradePlanExplain")}
          {note("decision.alertsExplain")}
        </>
      )}
    </div>
  );
}

/**
 * Onboarding 3 y lan dau mo tab Quyet dinh (R5 §6) — hien mot lan,
 * bam "Da hieu" thi ghi localStorage va khong hien lai. SSR/khong
 * co localStorage: khong hien (fail-open nhu onboarding gate).
 */
function DecisionOnboardingNote() {
  const t = useT();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem(DECISION_ONBOARDING_KEY) === null) setVisible(true);
    } catch {
      /* bo qua */
    }
  }, []);
  if (!visible) return null;
  return (
    <div className="gp-decision-section">
      <div className="gp-decision-note">{t("decision.onboarding1")}</div>
      <div className="gp-decision-note">{t("decision.onboarding2")}</div>
      <div className="gp-decision-note">{t("decision.onboarding3")}</div>
      <button
        type="button"
        onClick={() => {
          try {
            localStorage.setItem(DECISION_ONBOARDING_KEY, "1");
          } catch {
            /* bo qua */
          }
          setVisible(false);
        }}
      >
        {tx(t, "decision.onboardingDismiss", "Đã hiểu")}
      </button>
    </div>
  );
}

export function DecisionPanel({ symbol }: { symbol: string }) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const view = useAppStore((s) => s.decisionPanels[symbol]);
  const onboarding = useAppStore((s) => s.onboarding);
  const openOnboarding = useAppStore((s) => s.openOnboarding);
  const storageAvailable = typeof localStorage !== "undefined";
  const [specFormOpen, setSpecFormOpen] = useState(false);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);
  const [showFirstSetupTip, setShowFirstSetupTip] = useState(false);
  const [showSetupNudge, setShowSetupNudge] = useState(false);
  /** Slice H1/D1 §10 (c) T3: nut "Tai lai lich su" dang chay (disable ngay khi bam, truoc khi view 1s cap nhat). */
  const [retryingHtf, setRetryingHtf] = useState(false);
  const [retryingM1, setRetryingM1] = useState(false);
  const setupState = view?.setupState ?? "NONE";

  // V11-6 Buoc 5: tooltip nhac lai lan dau thay thiet lap MUA/BAN trong
  // ngay (1 lan / ngay, gio VN). Chi chay o app that; SSR khong chay effect.
  useEffect(() => {
    if (setupState === "NONE" || !onboarding.decisionSupportEnabled) return;
    const today = dayKeyInVietnam(Date.now());
    let last: string | null = null;
    try {
      last = localStorage.getItem(FIRST_SETUP_TIP_KEY);
    } catch {
      /* bo qua */
    }
    if (shouldShowDailyTip(last, today)) {
      setShowFirstSetupTip(true);
      try {
        localStorage.setItem(FIRST_SETUP_TIP_KEY, today);
      } catch {
        /* bo qua */
      }
    }
  }, [setupState, onboarding.decisionSupportEnabled]);

  /** Bam vao tieu de thiet lap lan dau trong ngay -> nhac nhe doc ly do phan doi. */
  function handleSetupClick(): void {
    if (setupState === "NONE") return;
    const today = dayKeyInVietnam(Date.now());
    let last: string | null = null;
    try {
      last = localStorage.getItem(SETUP_NUDGE_KEY);
    } catch {
      /* bo qua */
    }
    if (shouldShowDailyTip(last, today)) {
      setShowSetupNudge(true);
      try {
        localStorage.setItem(SETUP_NUDGE_KEY, today);
      } catch {
        /* bo qua */
      }
    }
  }

  /**
   * Slice H1/D1 §10 (c) T3: retry thu cong cac khung HTF dang fail
   * (nut "Tai lai lich su") — vuot ngan sach tu dong. D-WARM-03:
   * nut nay cung hien khi co khung short (tai xong ma thieu) va
   * tai lai ca khung short (tai toan bo, khong seed). Disable ngay
   * khi bam (state local) + theo view.warmupRetrying (cap nhat 1s).
   * Hub chong chay trung nen bam dup cung khong tao 2 call history.
   */
  async function handleRetryHtf(): Promise<void> {
    if (retryingHtf || view === undefined) return;
    setRetryingHtf(true);
    try {
      await getEngine().retryFailedHtf(symbol);
      await getEngine().reloadShortHtf(symbol);
    } finally {
      setRetryingHtf(false);
    }
  }

  /**
   * D-WARM-04 (T3 cho M1): retry thu cong lich su M1 khi preload loi
   * (nut "Tai lai lich su M1") — vuot ngan sach tu dong. Disable
   * ngay khi bam (state local) + theo view.m1Retrying (cap nhat 1s).
   */
  async function handleRetryM1(): Promise<void> {
    if (retryingM1 || view === undefined) return;
    setRetryingM1(true);
    try {
      await getEngine().retryFailedM1(symbol);
    } finally {
      setRetryingM1(false);
    }
  }

  /**
   * Dat lenh Paper tu Trade Plan — V11-5 §8.3 (buoc 9, producer
   * decisionId). Chi khi setup da CONFIRMED (plan PRE chua xac nhan —
   * entry = gia live, khong dat lenh). Qua RiskGate + hop xac nhan
   * nhu lenh canh bao; het han -> service tra ignored.
   */
  async function handleOrderFromPlan(): Promise<void> {
    if (view === undefined || view.tradePlan === null) return;
    setOrderMsg(null);
    try {
      const outcome = await getEngine().orderFromDecisionPlan(
        view.tradePlan,
        symbol,
        view.entryTimeframe,
      );
      if (outcome.kind === "pending-confirm" || outcome.kind === "needs-sl") {
        setOrderMsg(
          tx(t, "decision.orderPending", "Đã tạo lệnh chờ xác nhận — kiểm tra hộp xác nhận lệnh."),
        );
      } else if (outcome.kind === "deferred") {
        setOrderMsg(
          tx(
            t,
            "decision.orderDeferred",
            "Lệnh bị hoãn do tin tức — sẽ tự xét lại sau khi hết tạm hoãn.",
          ),
        );
      } else if (outcome.kind === "rejected") {
        setOrderMsg(`${tx(t, "decision.orderRejected", "Không đặt được lệnh")}: ${outcome.reason}`);
      } else {
        setOrderMsg(outcome.reason);
      }
    } catch (e) {
      setOrderMsg(
        `${tx(t, "decision.orderError", "Đặt lệnh thất bại")}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // V11-6: chua xong onboarding -> panel hien loi nhac thay cho quyet dinh.
  // Fail-open khi khong co localStorage (Node/test): khong chan panel.
  if (isOnboardingBlocking(onboarding, storageAvailable)) {
    return (
      <div className="gp-decision">
        <div className="gp-decision-wait">
          <div className="gp-decision-wait-title">{t("onboarding.gateTitle")}</div>
          <div className="gp-decision-wait-explain">{t("onboarding.gateBody")}</div>
          <button type="button" onClick={openOnboarding}>
            {t("onboarding.gateButton")}
          </button>
        </div>
        <p className="gp-disclaimer">{t("disclaimer.short")}</p>
      </div>
    );
  }

  if (!view) {
    return (
      <div className="gp-decision">
        <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>
        <div className="gp-decision-note">{t("decision.stateNoDataMeaning")}</div>
        <DecisionOnboardingNote />
        <HowToReadSection />
      </div>
    );
  }

  const q = view.dataQuality;
  const vol = view.volume;
  const credit = view.credit;

  const decisionWord =
    view.decision === "BUY"
      ? tx(t, "decision.buy", "MUA")
      : view.decision === "SELL"
        ? tx(t, "decision.sell", "BÁN")
        : view.decision === "NO_TRADE"
          ? tx(t, "decision.noTrade", "KHÔNG GIAO DỊCH")
          : view.decision === "INSUFFICIENT_DATA"
            ? tx(t, "decision.insufficientData", "CHƯA ĐỦ DỮ LIỆU — chưa đủ nến để tính điểm")
            : tx(t, "decision.wait", "CHỜ — chưa có quyết định");

  const hasScores = view.buyScore !== null || view.sellScore !== null;
  const volumeExcluded = hasScores && !view.applicableGroups.includes("volume");
  const dominantSide = (view.buyScore ?? 0) >= (view.sellScore ?? 0) ? "BUY" : ("SELL" as const);
  const dominantScore = dominantSide === "BUY" ? view.buyScore : view.sellScore;
  const otherReasons = view.reasons.filter(
    (r) => r !== "REGIME_CAP" && r !== "MTF_CONFLICT" && r !== "BELOW_THRESHOLD",
  );

  // V11-6 muc 1: copy man hinh trong / CHỜ khong diem.
  const waitCopy = selectWaitCopy({ decision: view.decision, hasScores, reasons: view.reasons });
  const waitReasonText = view.reasons.map((r) => reasonLabel(r, t)).join(" · ");
  // V11-6 §2.3: canh bao theo boi canh — chi khi dieu kien that xay ra.
  // Khong co hang tin: chua co lich tin dang tin cay nao duoc tich hop.
  const contextualWarnings = selectContextualWarnings({
    spreadAtrRatio: view.dataQuality?.spreadAtrRatio ?? null,
    regimeEntry: view.regime.entry,
    sameDirectionOpenPositions: view.openPositionsSameDirection,
    dailyLossBlocked: view.reasons.includes("RISK_DAILY_LOSS"),
    dailyLossLimitPct: view.risk?.dailyLossLimitPct ?? 0.02,
    drawdownBlocked: view.reasons.includes("RISK_DRAWDOWN"),
    drawdownLimitPct: view.risk?.drawdownLimitPct ?? 0.1,
    resetAtMs: nextVietnamMidnightMs(Date.now()),
  });

  return (
    <div className="gp-decision">
      {/* 1. Dau panel: ma + khung + gia live + den nguon + nhan nguon */}
      <div className="gp-decision-head">
        <span className="gp-decision-symbol">{view.symbol}</span>
        <span className="gp-decision-tf">{view.entryTimeframe}</span>
        <span className="gp-decision-price">
          {view.price === null ? "—" : formatNumber(view.price, language)}
        </span>
        <span className={`gp-dot gp-dot--${view.light}`} title={view.sourceLabel} />
        <span className="gp-decision-source">{view.sourceLabel}</span>
        <span className="gp-decision-market">
          {view.marketClosed
            ? tx(t, "decision.marketClosed", "Thị trường đóng cửa")
            : tx(t, "decision.marketOpen", "Thị trường mở cửa")}
        </span>
      </div>

      {/* 2. Quyết định (V11-4b, ADR-0049 §10) */}
      <div className="gp-decision-wait">
        {view.setupState === "NONE" ? (
          <div className="gp-decision-wait-title">{decisionWord}</div>
        ) : (
          // V11-6 Buoc 5: bam vao tieu de thiet lap lan dau trong ngay ->
          // nhac nhe "Da doc ly do phan doi chua?".
          <button
            type="button"
            className="gp-decision-wait-title gp-decision-title-btn"
            onClick={handleSetupClick}
          >
            {decisionWord}
            {view.setupState === "PRE"
              ? " · PRE"
              : ` · ${tx(t, "decision.confirmed", "Đã xác nhận")}`}
          </button>
        )}
        {showFirstSetupTip && (
          <div className="gp-decision-note">{t("onboarding.firstSetupTip")}</div>
        )}
        {showSetupNudge && <div className="gp-decision-note">{t("onboarding.setupNudge")}</div>}
        {/* Dong giai thich duoi canh bao (R5 2026-12-06, Founder duyet huong (a)):
            ngay duoi tieu de thiet lap, tren cac dong diem so. F4 giu nguyen
            o vi tri cu (duoi diem so). Chi khi co thiet lap PRE/CONFIRMED. */}
        {view.setupExplain !== null && <div className="gp-decision-note">{view.setupExplain}</div>}
        {/* Y nghia + ban lam gi theo trang thai hien tai (R5 §3).
            PRE/CONFIRMED giu dong giai thich cu (setupExplain) + them
            ghi chu; huy thiet lap khong co be mat rieng tren panel
            (chi co trong bang trang thai o muc "Cach doc tab nay"). */}
        <div className="gp-decision-note">
          {t(
            view.setupState === "PRE"
              ? "decision.statePreNote"
              : view.setupState === "CONFIRMED"
                ? "decision.stateConfirmedNote"
                : view.decision === "INSUFFICIENT_DATA"
                  ? "decision.stateWarmupMeaning"
                  : view.decision === "NO_TRADE"
                    ? "decision.stateNoTradeMeaning"
                    : "decision.stateWaitMeaning",
          )}
        </div>
        {hasScores && (
          <>
            <Row
              label={tx(t, "decision.buyScore", "Điểm MUA")}
              title={t("decision.scoreHowItWorks")}
              value={view.buyScore === null ? "—" : `${formatScore(view.buyScore, language)}/100`}
            />
            <Row
              label={tx(t, "decision.sellScore", "Điểm BÁN")}
              title={t("decision.scoreHowItWorks")}
              value={view.sellScore === null ? "—" : `${formatScore(view.sellScore, language)}/100`}
            />
            <div className="gp-decision-note">
              {tx(
                t,
                "decision.scoreSubtext",
                "Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng. Điểm được chuẩn hóa trên các nhóm có dữ liệu — xem chi tiết điểm.",
              )}
            </div>
          </>
        )}
        {view.explanation !== null && <div className="gp-decision-note">{view.explanation}</div>}
        {view.reasons.includes("REGIME_CAP") && view.regime.entry !== null && (
          <div className="gp-decision-note">
            {fillTemplate(
              tx(
                t,
                "decision.regimeCap",
                "Điểm {side} đang bị chặn ở 60 vì khung vào lệnh đang {dir} — hệ thống không giao dịch ngược xu hướng mặc định (TC-38).",
              ),
              {
                side: sideWord(view.regime.entry === "UPTREND" ? "SELL" : "BUY", language),
                dir: dirWord(view.regime.entry === "UPTREND" ? "up" : "down", language),
              },
            )}
          </div>
        )}
        {view.mtfConflict !== null && (
          <div className="gp-decision-note">
            {fillTemplate(
              tx(
                t,
                "decision.mtfConflict",
                "Khung {tf} đang {dir} trong khi bạn xét {side} — xung đột đa khung, quyết định: CHỜ (MTF_CONFLICT).",
              ),
              {
                tf: view.mtfConflict.tfLabel,
                dir: dirWord(view.mtfConflict.dir, language),
                side: sideWord(view.mtfConflict.side, language),
              },
            )}
          </div>
        )}
        {view.hysteresisApplied && (
          <div className="gp-decision-note">
            {tx(
              t,
              "decision.hysteresis",
              "Điểm đang dao động quanh ngưỡng — thiết lập vẫn được giữ cho tới khi điểm xuống dưới 70 hoặc chênh lệch dưới 10 (TC-33).",
            )}
          </div>
        )}
        {/* V11-6 muc 1: copy CHỜ khong diem (thay decision.waitExplain cu). */}
        {waitCopy === "noSetupToday" && (
          <div className="gp-decision-wait-explain">{t("empty.noSetupToday")}</div>
        )}
        {waitCopy === "longWait" && (
          <div className="gp-decision-wait-explain">
            {fillTemplate(t("empty.longWait"), { reason: waitReasonText })}
          </div>
        )}
        {view.decision === "NO_TRADE" && view.reasons.includes("GATE_DATA") && (
          <div className="gp-decision-wait-explain">{t("empty.noTradeData")}</div>
        )}
        {otherReasons.length > 0 && (
          <div className="gp-decision-note">
            {otherReasons.map((r) => reasonLabel(r, t)).join(" · ")}
          </div>
        )}
        {(view.regime.entry !== null ||
          view.regime.setup !== null ||
          view.regime.trend !== null) && (
          <>
            <Row
              label={tx(t, "decision.regimeEntry", "Khung vào lệnh")}
              value={regimeLabel(view.regime.entry, t)}
            />
            <Row
              label={tx(t, "decision.regimeSetup", "Khung setup")}
              value={regimeLabel(view.regime.setup, t)}
            />
            <Row
              label={tx(t, "decision.regimeTrend", "Khung xu hướng")}
              value={regimeLabel(view.regime.trend, t)}
            />
          </>
        )}
      </div>

      {/* 2a. AI giải thích (AI-ADV giai đoạn A, §2.2) — chỉ diễn đạt
          quyết định bằng lời, không khuyên (D-AI-02). Kèm nhãn bắt buộc
          + dòng số đo độ chính xác (§1.3). Không gửi thông báo riêng
          cho phần giải thích. */}
      {view.aiExplanation !== null && view.aiExplanation.length > 0 && (
        <Section title={tx(t, "ai.explanationTitle", "AI giải thích")}>
          {view.aiExplanation.map((line, i) => (
            <div key={i} className="gp-decision-note">
              {line}
            </div>
          ))}
          <div className="gp-decision-note">
            {tx(t, "ai.notInvestmentAdvice", "Không phải khuyến nghị đầu tư.")}
          </div>
          <div className="gp-decision-note">
            {tx(
              t,
              "ai.accuracyNote",
              "Độ chính xác đo được: 40,7% (held-out, +2,66 điểm so với đoán lớp đa số) — chưa đạt chuẩn 80% để làm tín hiệu.",
            )}
          </div>
        </Section>
      )}

      {/* 2a2. Bối cảnh vĩ mô FRED (SRC-MAP lát 1, R3 §3.2) — số thuần
          mô tả, kèm attribution bắt buộc; không có dữ liệu (chưa có
          key/lỗi) thì ẩn hẳn thẻ (D-SRC-03). */}
      {view.macro !== null && (
        <Section title={tx(t, "decision.macroTitle", "Bối cảnh vĩ mô")}>
          <Row
            label={tx(t, "decision.macroTreasury10y", "Lợi suất trái phiếu Mỹ 10 năm")}
            value={macroValueText(t, view.macro.treasury10y, language)}
          />
          <Row
            label={tx(t, "decision.macroFedFunds", "Lãi suất Fed")}
            value={macroValueText(t, view.macro.fedFunds, language)}
          />
          <Row
            label={tx(t, "decision.macroCpi12m", "Lạm phát CPI 12 tháng")}
            value={macroValueText(t, view.macro.cpi12m, language)}
          />
          <Row
            label={tx(t, "decision.macroUnemployment", "Tỷ lệ thất nghiệp Mỹ")}
            value={macroValueText(t, view.macro.unemployment, language)}
          />
          <div className="gp-decision-note">{FRED_ATTRIBUTION}</div>
        </Section>
      )}

      {/* 2a3. Đối chiếu spot (SRC-MAP lát 2, R3 §3.3/§3.4) — giá
          nguồn phụ so với nguồn chính tại thời điểm poll, kèm mốc
          giờ; không có dữ liệu (demo/đóng/thiếu key/lỗi) thì ẩn
          hẳn (D-SRC-03). Cảnh báo lệch là chất lượng dữ liệu. */}
      {view.spotCheck !== null && (
        <Section title={tx(t, "decision.spotCheckTitle", "Đối chiếu giá")}>
          <Row
            label={
              view.spotCheck.spotSource === "CoinGecko"
                ? tx(t, "decision.spotCheckCoinGecko", "Giá đối chiếu (CoinGecko)")
                : tx(t, "decision.spotCheckGoldApi", "Spot đối chiếu (goldApi.dev)")
            }
            value={spotCheckValueText(t, view.spotCheck, language)}
          />
          {view.spotCheck.spotSource === "CoinGecko" ? (
            <div className="gp-decision-note">Data provided by CoinGecko</div>
          ) : (
            // Dieu khoan goldApi.dev Free: dung thuong mai voi dieu
            // kien hien thi LINK toi goldapi.dev gan cho hien thi gia.
            <div className="gp-decision-note">
              <a href="https://goldapi.dev" target="_blank" rel="noreferrer">
                goldapi.dev
              </a>
            </div>
          )}
        </Section>
      )}

      {/* 2a4. Funding & Open Interest Binance (SRC-MAP lát 5,
          R3 §3.7) — mô tả thuần, kèm attribution; không dữ liệu
          (demo/lỗi/429/cũ) thì ẩn hẳn (D-SRC-03). Điều khoản:
          dùng cá nhân trước; trước khi bán thương mại phải có
          giấy phép Binance hoặc gỡ/gate mục này. */}
      {view.fundingOi.length > 0 && (
        <Section title={tx(t, "decision.fundingTitle", "Funding & Open Interest (Binance)")}>
          {view.fundingOi.map((row) => (
            <Row key={row.symbol} label={row.symbol} value={fundingRowText(t, row, language)} />
          ))}
          {view.fundingOi
            .filter((row) => Math.abs(row.fundingRatePct) >= FUNDING_EXTREME_THRESHOLD_PCT)
            .map((row) => (
              <div key={`extreme-${row.symbol}`} className="gp-decision-note">
                {fillTemplate(
                  tx(
                    t,
                    "decision.fundingExtreme",
                    "{symbol}: Funding đang ở mức cực đoan ({rate}/kỳ) — vị thế đòn bẩy một phía đang đông, biến động có thể mạnh.",
                  ),
                  { symbol: row.symbol, rate: formatFundingPct(row.fundingRatePct, language) },
                )}
              </div>
            ))}
          <div className="gp-decision-note">
            {tx(
              t,
              "decision.fundingNote",
              "Số liệu hợp đồng tương lai Binance, chỉ để tham khảo bối cảnh — không đổi điểm số hay quyết định. Nguồn: Binance.",
            )}
          </div>
        </Section>
      )}

      {/* 2b. Cảnh báo theo bối cảnh (V11-6 §2.3) — chỉ khi điều kiện thật xảy ra */}
      {contextualWarnings.length > 0 && (
        <Section title={tx(t, "decision.contextualWarnings", "Cảnh báo theo bối cảnh")}>
          {contextualWarnings.map((w) => (
            <div key={w.kind} className="gp-decision-note">
              {contextualWarningText(w, t, language)}
            </div>
          ))}
        </Section>
      )}

      {/* 3. Chi tiết điểm (D-4: chi tiết từng nhóm chỉ ở gói Pro Full) */}
      {hasScores && (
        <Section title={tx(t, "decision.breakdown", "Chi tiết điểm")}>
          {!view.breakdownAllowed ? (
            <>
              <p>
                {tx(
                  t,
                  "decision.breakdownProOnly",
                  "Chi tiết từng nhóm điểm chỉ có ở gói Pro Full.",
                )}
              </p>
              <Row
                label={tx(t, "decision.applicableGroups", "Nhóm có dữ liệu")}
                value={
                  view.applicableGroups.length === 0
                    ? "—"
                    : view.applicableGroups
                        .map((g) => scoreGroupLabel(g as (typeof SCORE_GROUPS)[number], t))
                        .join(", ")
                }
              />
            </>
          ) : (
            <>
              {SCORE_GROUPS.map((g) => (
                <Row
                  key={g}
                  label={scoreGroupLabel(g, t)}
                  title={t(`decision.scoreGroupTip.${g}`)}
                  value={
                    view.applicableGroups.includes(g) &&
                    view.breakdownBuy !== null &&
                    view.breakdownSell !== null
                      ? `${tx(t, "decision.buy", "MUA")} ${formatScore(view.breakdownBuy[g], language)} · ${tx(t, "decision.sell", "BÁN")} ${formatScore(view.breakdownSell[g], language)}`
                      : "—"
                  }
                />
              ))}
            </>
          )}
          {volumeExcluded && (
            <div className="gp-decision-note">
              {tx(
                t,
                "decision.volumeUnavailable",
                "Nhóm Volume: không khả dụng — không có dữ liệu volume phù hợp, nên không tính vào điểm (xem §5).",
              )}
            </div>
          )}
          {volumeExcluded && dominantScore !== null && (
            <div className="gp-decision-note">
              {language === "vi"
                ? `${formatScore(dominantScore, language)} là điểm phù hợp của các điều kiện ${dominantSide === "BUY" ? "mua" : "bán"} — không phải ${formatScore(dominantScore, language)}% thắng. Điểm được tính trên các nhóm có dữ liệu (ở đây không có nhóm Volume), không phải trên thang 100 đầy đủ.`
                : `${formatScore(dominantScore, language)} is the fit score of the ${dominantSide === "BUY" ? "buy" : "sell"} conditions — not a ${formatScore(dominantScore, language)}% win rate. It is computed over the groups that have data (here without the Volume group), not on a full 100-point scale.`}
            </div>
          )}
        </Section>
      )}

      {/* 4. Kế hoạch giao dịch (D-63) */}
      {view.tradePlan !== null && (
        <Section title={tx(t, "decision.tradePlan", "Kế hoạch giao dịch")}>
          <Row
            label={tx(t, "decision.entry", "Vào lệnh")}
            title={t("decision.planTip.entry")}
            value={formatNumber(view.tradePlan.entry, language)}
          />
          <Row
            label={tx(t, "decision.stopLoss", "Cắt lỗ (SL)")}
            title={t("decision.planTip.stopLoss")}
            value={formatNumber(view.tradePlan.sl, language)}
          />
          <Row
            label={tx(t, "decision.takeProfit1", "Chốt lời 1 (TP1)")}
            title={t("decision.planTip.takeProfit")}
            value={formatNumber(view.tradePlan.tp1, language)}
          />
          <Row
            label={tx(t, "decision.takeProfit2", "Chốt lời 2 (TP2)")}
            title={t("decision.planTip.takeProfit")}
            value={formatNumber(view.tradePlan.tp2, language)}
          />
          <Row
            label={tx(t, "decision.rr", "R:R (sau chi phí)")}
            title={t("decision.planTip.rr")}
            value={`${view.tradePlan.rr.toLocaleString(language === "vi" ? "vi-VN" : "en-US", { maximumFractionDigits: 2 })}`}
          />
          {view.tradePlan.assumptions.method === "atr-fallback" && (
            <div className="gp-decision-note">
              {tx(
                t,
                "decision.planFallback",
                "Kế hoạch dùng mức dự phòng theo ATR (không có vùng order-block gần nhất).",
              )}
            </div>
          )}
          {view.tradePlan.size === null ? (
            <>
              <Row
                label={tx(t, "decision.size", "Khối lượng")}
                title={t("decision.planTip.sizeRisk")}
                value={tx(
                  t,
                  "contract.specMissing",
                  "Khối lượng: — (chưa có thông số hợp đồng đã xác nhận)",
                )}
              />
              <Row
                label={tx(t, "decision.riskAmount", "Số tiền rủi ro")}
                title={t("decision.planTip.sizeRisk")}
                value={tx(
                  t,
                  "contract.specMissingRisk",
                  "Số tiền rủi ro: — (chưa có thông số hợp đồng đã xác nhận)",
                )}
              />
              <div className="gp-decision-note">
                {tx(
                  t,
                  "contract.specMissingExplain",
                  "Thiếu thông số hợp đồng không chặn tín hiệu — bạn vẫn thấy kế hoạch theo giá và R. Nhập và xác nhận thông số theo broker của bạn để thấy khối lượng và số tiền rủi ro.",
                )}
              </div>
              <button
                type="button"

                onClick={() => setSpecFormOpen(true)}
              >
                {tx(t, "contract.enterSpecs", "Nhập thông số")}
              </button>
            </>
          ) : (
            <>
              <Row
                label={tx(t, "decision.size", "Khối lượng")}
                title={t("decision.planTip.sizeRisk")}
                value={formatNumber(view.tradePlan.size, language)}
              />
              <Row
                label={tx(t, "decision.riskAmount", "Số tiền rủi ro")}
                title={t("decision.planTip.sizeRisk")}
                value={
                  view.tradePlan.riskAmount === null
                    ? "—"
                    : formatNumber(view.tradePlan.riskAmount, language)
                }
              />
            </>
          )}
          <Row
            label={tx(t, "decision.expiry", "Hết hạn")}
            title={t("decision.planTip.expiry")}
            value={formatDayTime(view.tradePlan.expiryTs, language)}
          />
          {view.setupState === "CONFIRMED" && (
            <>
              <button
                type="button"
                onClick={() => void handleOrderFromPlan()}
                disabled={Date.now() > view.tradePlan.expiryTs}
              >
                {tx(t, "decision.orderFromPlan", "Đặt lệnh theo kế hoạch (Paper)")}
              </button>
              {Date.now() > view.tradePlan.expiryTs && (
                <div className="gp-decision-note">
                  {tx(t, "decision.planExpired", "Kế hoạch đã hết hạn — không đặt lệnh được nữa.")}
                </div>
              )}
              {orderMsg !== null && <div className="gp-decision-note">{orderMsg}</div>}
            </>
          )}
          {view.tradePlan.assumptions.spreadUsd === null && (
            <div className="gp-decision-note" title={t("decision.planTip.costs")}>
              {tx(t, "decision.spreadNotAdded", "không cộng spread (không có dữ liệu spread)")}
            </div>
          )}
        </Section>
      )}

      {/* 5. Tài khoản rủi ro (§6) */}
      <Section title={tx(t, "decision.riskAccount", "Tài khoản rủi ro")}>
        <p>{view.riskAccount.label}</p>
        {view.riskAccount.warning !== null && (
          <div className="gp-decision-note">{view.riskAccount.warning}</div>
        )}
        {!view.riskAccount.enforced && view.riskAccount.source !== "none" && (
          <div className="gp-decision-note">
            {tx(
              t,
              "decision.riskNotEnforced",
              "Gói Free: giới hạn rủi ro chỉ hiển thị, không chặn thiết lập.",
            )}
          </div>
        )}
        {view.riskAccount.source === "manual" && (
          <div className="gp-decision-note" title={tx(t, "risk.sourceManualTip", "")}>
            {tx(t, "risk.sourceManualTip", "")}
          </div>
        )}
      </Section>

      {specFormOpen && <ContractSpecForm symbol={symbol} onClose={() => setSpecFormOpen(false)} />}

      {/* 6. Chat luong du lieu (K-U7) */}
      <Section title={tx(t, "decision.dataQuality", "Chất lượng dữ liệu")}>
        {q === null ? (
          <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>
        ) : (
          <>
            <Row
              label={tx(t, "decision.provider", "Nguồn dữ liệu")}
              value={providerLabel(q.provider)}
            />
            <Row
              label={tx(t, "decision.dataAge", "Tuổi dữ liệu")}
              value={
                q.dataAgeSec === null
                  ? "—"
                  : `${q.dataAgeSec} s · ${q.stale ? tx(t, "decision.stale", "Dữ liệu cũ") : tx(t, "decision.fresh", "Mới")}`
              }
            />
            <Row
              label={tx(t, "decision.spread", "Spread")}
              value={
                q.spread === null
                  ? tx(t, "decision.noSpread", "không có dữ liệu spread")
                  : formatNumber(q.spread, language)
              }
            />
            <Row
              label={tx(t, "decision.candles", "Nến")}
              value={
                view.fingerprint === null
                  ? "—"
                  : `${view.fingerprint.candleCount} · ${formatDayTime(view.fingerprint.fromTs, language)} → ${formatDayTime(view.fingerprint.toTs, language)}`
              }
            />
            {q.hasUnpatchedGap && (
              <div className="gp-decision-note">
                {tx(t, "decision.gapUnpatched", "Còn gap chưa vá")}
              </div>
            )}
            {q.providerDown && (
              <div className="gp-decision-note">
                {tx(t, "decision.providerDown", "Mất kết nối nguồn")}
              </div>
            )}
            {/* Hotfix WS (ADR-0050 §5.2): dong chan doan socket + breaker. */}
            {view.lastWsClose !== null && (
              <Row
                label={tx(t, "decision.wsLastClose", "Socket đóng lần cuối")}
                value={formatWsClose(view.lastWsClose, language, t)}
              />
            )}
            {view.circuitBreaker !== null && (
              <div className="gp-decision-note">
                {tx(
                  t,
                  "decision.circuitOpen",
                  "WS tạm dừng — quá nhiều lần rớt liên tiếp, thử lại tự động",
                )}
                {` · ${view.circuitBreaker.remainingSec} s`}
              </div>
            )}
            {view.warmup.map((w) => (
              <Row
                key={w.tf}
                label={`${tx(t, "decision.warmup", "Warm-up")} ${w.tf}`}
                value={
                  w.failed
                    ? `${tx(t, "decision.warmupFailed", "chưa tải được lịch sử")} ${w.tf}`
                    : w.short
                      ? warmupShortText(t, w)
                      : `${w.closedCount}/${w.required}`
                }
              />
            ))}
            {/* Slice H1/D1 §10 (c) T3: 1 nut tai lai cho tat ca khung dang fail + ly do tu htfLastError. D-WARM-03: nut cung hien khi co khung short (tai xong ma thieu). */}
            {view.warmup.some((w) => w.failed || w.short) && (
              <>
                {view.warmup
                  .filter((w) => w.failed && w.lastError !== null)
                  .map((w) => (
                    <div key={`warmup-error-${w.tf}`} className="gp-decision-note">
                      {`${w.tf}: ${w.lastError}`}
                    </div>
                  ))}
                <button
                  type="button"
                  onClick={() => void handleRetryHtf()}
                  disabled={retryingHtf || view.warmupRetrying}
                >
                  {retryingHtf || view.warmupRetrying
                    ? tx(t, "decision.retryingHtf", "đang tải lại...")
                    : tx(t, "decision.retryHtf", "Tải lại lịch sử")}
                </button>
              </>
            )}
            {/* D-WARM-04: lich su M1 preload loi — note + nut tai lai rieng (vuot ngan sach tu dong). */}
            {view.historyFailed && (
              <>
                <div className="gp-decision-note">
                  {tx(
                    t,
                    view.m1AutoRetryPending
                      ? "decision.m1HistoryFailed"
                      : "decision.m1HistoryFailedNoRetry",
                    view.m1AutoRetryPending
                      ? "Chưa tải được lịch sử M1 — đang thử tải lại."
                      : "Chưa tải được lịch sử M1.",
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void handleRetryM1()}
                  disabled={retryingM1 || view.m1Retrying}
                >
                  {retryingM1 || view.m1Retrying
                    ? tx(t, "decision.retryingM1", "đang tải lại M1...")
                    : tx(t, "decision.retryM1", "Tải lại lịch sử M1")}
                </button>
              </>
            )}
          </>
        )}
      </Section>

      {/* 7. Volume (V11-2 + R5 §2.3) */}
      <Section title={tx(t, "decision.volume", "Volume")}>
        {vol === null ? (
          <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>
        ) : (
          <>
            <Row
              label={volumeKindLabel(vol.kind)}
              value={
                vol.kind === "tick" ? (
                  <span title={tx(t, "decision.tickVolumeTip", "")}>
                    {vol.lastVolume === null ? "—" : formatNumber(vol.lastVolume, language)}
                  </span>
                ) : vol.lastVolume === null ? (
                  "—"
                ) : (
                  formatNumber(vol.lastVolume, language)
                )
              }
            />
            <Row
              label="OBV"
              value={
                vol.obv === null
                  ? tx(
                      t,
                      "decision.obvUnavailable",
                      "OBV: Không khả dụng — không có dữ liệu volume phù hợp.",
                    )
                  : formatNumber(vol.obv, language)
              }
            />
            <Row
              label="MFI"
              value={
                vol.mfi === null
                  ? tx(
                      t,
                      "decision.mfiUnavailable",
                      "MFI: Không khả dụng — không có dữ liệu volume phù hợp.",
                    )
                  : formatNumber(vol.mfi, language)
              }
            />
            <Row
              label="CMF"
              value={tx(
                t,
                "decision.cmfUnavailable",
                "CMF: Không khả dụng — không có dữ liệu volume phù hợp.",
              )}
            />
          </>
        )}
      </Section>

      {/* 8. Credit */}
      <Section title={tx(t, "decision.credit", "Credit")}>
        {!credit.hasKey ? (
          <p>{tx(t, "decision.noKey", "Chưa có key Twelve Data — không tính credit")}</p>
        ) : (
          <>
            <Row
              label={tx(t, "decision.creditUsed", "Đã dùng")}
              value={`${credit.used} / ${credit.cap}`}
            />
            <Row
              label={tx(t, "decision.creditRemaining", "Còn lại (ước tính)")}
              value={`${credit.remaining}`}
            />
            {credit.nearCap && !credit.exceeded && (
              <div className="gp-decision-note">
                {tx(t, "decision.creditNearCap", "Sắp hết credit ngày")}
              </div>
            )}
            {credit.exceeded && (
              <div className="gp-decision-note">
                {tx(t, "decision.creditExceeded", "Đã dừng poll bạc — vượt hạn credit ngày")}
              </div>
            )}
            <Row
              label={tx(t, "decision.silverPoll", "Poll bạc")}
              value={
                credit.silverPoll.lastPollAtMs === null
                  ? tx(t, "decision.silverPollNever", "Chưa poll lần nào")
                  : `${tx(t, "decision.silverPollLast", "Lần poll cuối")}: ${formatTime(credit.silverPoll.lastPollAtMs, language)} · ${tx(t, "decision.silverPollNext", "Lần poll tới")}: ${
                      credit.silverPoll.nextPollAtMs === null
                        ? "—"
                        : formatTime(credit.silverPoll.nextPollAtMs, language)
                    }`
              }
            />
            {credit.silverPoll.stoppedReason === "key-error" && (
              <div className="gp-decision-note">
                {tx(
                  t,
                  "decision.silverKeyError",
                  "Key Twelve Data lỗi — poll bạc đã dừng, kiểm tra key ở Cài đặt",
                )}
              </div>
            )}
            {credit.silverPoll.stoppedReason === "plan-error" && (
              <div className="gp-decision-note">
                {tx(
                  t,
                  "decision.silverPlanError",
                  "Bạc không có trong gói Basic — giá bạc đứng yên, cảnh báo bạc tạm dừng",
                )}
              </div>
            )}
          </>
        )}
      </Section>

      {/* 9. Rui ro GD8 */}
      <Section title={tx(t, "decision.risk", "Rủi ro")}>
        {view.risk === null ? (
          <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>
        ) : (
          <>
            <Row
              label={tx(t, "decision.riskPerTrade", "Rủi ro/lệnh")}
              value={formatPct(view.risk.riskPct, language)}
            />
            <Row
              label={tx(t, "decision.dailyLoss", "Lỗ ngày tối đa")}
              value={formatPct(view.risk.dailyLossLimitPct, language)}
            />
            <Row
              label={tx(t, "decision.maxPositions", "Vị thế tối đa")}
              value={`${view.risk.maxOpenPositions}`}
            />
            <Row
              label={tx(t, "decision.newsPause", "Tạm hoãn quanh tin")}
              value={`${view.risk.newsPauseMin} ${tx(t, "decision.minutes", "phút")}`}
            />
            <Row
              label={tx(t, "decision.killSwitch", "Kill switch")}
              value={
                view.risk.killSwitchOn
                  ? tx(t, "decision.killSwitchOn", "BẬT")
                  : tx(t, "decision.killSwitchOff", "Tắt")
              }
            />
          </>
        )}
      </Section>

      {/* 10. Thong so hop dong */}
      <Section title={tx(t, "decision.contractSpec", "Thông số hợp đồng")}>
        {!view.contractSpec.present ? (
          <>
            <p>
              {tx(
                t,
                "decision.contractSpecMissing",
                "Chưa có thông số hợp đồng đã xác nhận — bấm “Nhập thông số” để nhập và xác nhận.",
              )}
            </p>
            <button
              type="button"

              onClick={() => setSpecFormOpen(true)}
            >
              {tx(t, "contract.enterSpecs", "Nhập thông số")}
            </button>
          </>
        ) : (
          <>
            <Row
              label={tx(t, "decision.contractSpecPresent", "Đã có thông số hợp đồng")}
              value={
                view.contractSpec.source === "preset"
                  ? tx(t, "decision.contractSpecPreset", "Mẫu — phải đối chiếu với broker")
                  : (view.contractSpec.source ?? "—")
              }
            />
            {view.contractSpec.source === "preset" && !view.contractSpec.verifiedByUser && (
              <div className="gp-decision-note">
                {tx(t, "decision.contractSpecPreset", "Mẫu — phải đối chiếu với broker")}
              </div>
            )}
          </>
        )}
      </Section>

      {/* 11. Canh bao dieu kien (v1.0) — khong dung chu MUA/BAN (R5 §1.2, S-4) */}
      <Section title={tx(t, "decision.conditionAlerts", "Cảnh báo điều kiện")}>
        <div className="gp-decision-note">
          {tx(
            t,
            "decision.conditionExplain",
            "Đây là cảnh báo theo quy tắc bạn tự dựng. Nó không phải thiết lập MUA/BÁN đạt chuẩn, không có điểm số và không có kế hoạch giao dịch kèm theo.",
          )}
        </div>
        {view.conditionAlerts.length === 0 ? (
          <p>{tx(t, "decision.noConditionAlerts", "Chưa có cảnh báo điều kiện cho mã này")}</p>
        ) : (
          view.conditionAlerts.map((a) => (
            <Row
              key={a.ruleId}
              label={a.ruleName}
              value={`${conditionStateLabel(t, a.state)}${a.enabled ? "" : ` · (${tx(t, "decision.ruleDisabled", "tắt")})`}`}
            />
          ))
        )}
      </Section>

      {/* 12. Ghi chu khung M1 (R5 §2.1) — chi khi khung vao lenh la M1 */}
      {view.entryTimeframe === "M1" && (
        <div className="gp-decision-note" title={tx(t, "decision.m1noteTip", "")}>
          {tx(t, "decision.m1note", "Khung M1 chỉ báo trước tối đa 30 giây")}
        </div>
      )}

      {/* Onboarding 3 y lan dau mo tab + muc mo rong giai thich (R5 §6/§1). */}
      <DecisionOnboardingNote />
      <HowToReadSection />

      {/* V11-6 §2.1: disclaimer ngan o chan Decision Panel + mo lai huong dan. */}
      <p className="gp-disclaimer">{t("disclaimer.short")}</p>
      <button type="button" onClick={openOnboarding}>
        {t("onboarding.reopen")}
      </button>
    </div>
  );
}

/** Nhan nguon o muc chat luong du lieu (id provider -> ten hien thi). */
function providerLabel(providerId: string): string {
  if (providerId === "twelvedata") return "Twelve Data";
  if (providerId === "binance") return "Binance";
  return providerId;
}
