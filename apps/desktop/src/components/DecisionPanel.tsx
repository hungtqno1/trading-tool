import type { ReactNode } from "react";
import { volumeKindLabel } from "@goldpulse/core";
import type { WsCloseInfo } from "@goldpulse/core";
import type { AlertState } from "@goldpulse/alerts";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";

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

export function DecisionPanel({ symbol }: { symbol: string }) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const view = useAppStore((s) => s.decisionPanels[symbol]);

  if (!view) {
    return <p>{tx(t, "decision.noData", "Chưa có dữ liệu cho mã này")}</p>;
  }

  const q = view.dataQuality;
  const vol = view.volume;
  const credit = view.credit;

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

      {/* 2. Trang thai quyet dinh: V11-3 chi co WAIT */}
      <div className="gp-decision-wait">
        <div className="gp-decision-wait-title">
          {tx(t, "decision.wait", "CHỜ — chưa có quyết định")}
        </div>
        <div className="gp-decision-wait-explain">
          {tx(
            t,
            "decision.waitExplain",
            "Decision Engine ở V11-4b. Panel hiện chỉ hiển thị dữ liệu — chưa có điểm số, chưa có thiết lập MUA/BÁN, chưa có kế hoạch giao dịch.",
          )}
        </div>
      </div>

      {/* 3. Chat luong du lieu (K-U7) */}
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

      {/* 4. Volume (V11-2 + R5 §2.3) */}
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

      {/* 5. Credit */}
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

      {/* 6. Rui ro GD8 */}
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

      {/* 7. Thong so hop dong */}
      <Section title={tx(t, "decision.contractSpec", "Thông số hợp đồng")}>
        {!view.contractSpec.present ? (
          <p>
            {tx(
              t,
              "decision.contractSpecMissing",
              "Chưa có thông số hợp đồng đã xác nhận — nhập và xác nhận ở V11-4b.",
            )}
          </p>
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

      {/* 8. Canh bao dieu kien (v1.0) — khong dung chu MUA/BAN (R5 §1.2, S-4) */}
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

      {/* 9. Ghi chu khung M1 (R5 §2.1) — chi khi khung vao lenh la M1 */}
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
