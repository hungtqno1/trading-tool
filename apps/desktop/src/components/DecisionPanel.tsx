import { useState, type ReactNode } from "react";
import { volumeKindLabel } from "@goldpulse/core";
import type { WsCloseInfo } from "@goldpulse/core";
import type { AlertState } from "@goldpulse/alerts";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { ContractSpecForm } from "./ContractSpecForm.js";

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

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="gp-decision-row">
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

export function DecisionPanel({ symbol }: { symbol: string }) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const view = useAppStore((s) => s.decisionPanels[symbol]);
  const [specFormOpen, setSpecFormOpen] = useState(false);
  const [orderMsg, setOrderMsg] = useState<string | null>(null);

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

  if (!view) {
    return <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>;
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
        <div className="gp-decision-wait-title">
          {decisionWord}
          {view.setupState === "PRE"
            ? " · PRE"
            : view.setupState === "CONFIRMED"
              ? ` · ${tx(t, "decision.confirmed", "Đã xác nhận")}`
              : ""}
        </div>
        {hasScores && (
          <>
            <Row
              label={tx(t, "decision.buyScore", "Điểm MUA")}
              value={view.buyScore === null ? "—" : `${formatScore(view.buyScore, language)}/100`}
            />
            <Row
              label={tx(t, "decision.sellScore", "Điểm BÁN")}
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
        {view.decision === "WAIT" && !hasScores && (
          <div className="gp-decision-wait-explain">
            {tx(
              t,
              "decision.waitExplain",
              "Chưa đủ điều kiện để có thiết lập — điểm chưa đạt ngưỡng, đang chờ thêm dữ liệu, hoặc thiết lập đã bị chặn bởi một cổng kiểm tra.",
            )}
          </div>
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
            value={formatNumber(view.tradePlan.entry, language)}
          />
          <Row
            label={tx(t, "decision.stopLoss", "Cắt lỗ (SL)")}
            value={formatNumber(view.tradePlan.sl, language)}
          />
          <Row
            label={tx(t, "decision.takeProfit1", "Chốt lời 1 (TP1)")}
            value={formatNumber(view.tradePlan.tp1, language)}
          />
          <Row
            label={tx(t, "decision.takeProfit2", "Chốt lời 2 (TP2)")}
            value={formatNumber(view.tradePlan.tp2, language)}
          />
          <Row
            label={tx(t, "decision.rr", "R:R (sau chi phí)")}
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
                value={tx(
                  t,
                  "contract.specMissing",
                  "Khối lượng: — (chưa có thông số hợp đồng đã xác nhận)",
                )}
              />
              <Row
                label={tx(t, "decision.riskAmount", "Số tiền rủi ro")}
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
                value={formatNumber(view.tradePlan.size, language)}
              />
              <Row
                label={tx(t, "decision.riskAmount", "Số tiền rủi ro")}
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
            <div className="gp-decision-note">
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
                    : `${w.closedCount}/${w.required}`
                }
              />
            ))}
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
    </div>
  );
}

/** Nhan nguon o muc chat luong du lieu (id provider -> ten hien thi). */
function providerLabel(providerId: string): string {
  if (providerId === "twelvedata") return "Twelve Data";
  if (providerId === "binance") return "Binance";
  return providerId;
}
