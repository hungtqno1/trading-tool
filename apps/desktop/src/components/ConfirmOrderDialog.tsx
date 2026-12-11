/**
 * Hop xac nhan dat lenh Paper — GD8 S2 (R3 §6.3).
 *
 * Khong props: doc useExecutionStore().pendingConfirm. Chi render khi co
 * pendingConfirm; het 30s thi service tu xoa pendingConfirm nen dialog
 * tu dong (component KHONG tu goi expire). Esc = Huy (cancelPending).
 */
import { useEffect, useState } from "react";
import { GOLD_PULSE_MAGIC } from "@goldpulse/execution";
import { useExecutionStore } from "../engine/executionStore.js";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import {
  formatDateTime,
  formatPrice,
  formatRr,
  formatUsd,
  priceDistance,
  secondsRemaining,
  shortOrderId,
  sideLabel,
} from "./execution-format.js";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

export function ConfirmOrderDialog() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const pendingConfirm = useExecutionStore((s) => s.pendingConfirm);
  const confirmPending = useExecutionStore((s) => s.confirmPending);
  const cancelPending = useExecutionStore((s) => s.cancelPending);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [slInput, setSlInput] = useState("");
  const [tpInput, setTpInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pendingId = pendingConfirm?.intent.id ?? null;

  // Dem nguoc 30s: cap nhat moi 1s khi co pending.
  useEffect(() => {
    if (pendingConfirm === null) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pendingConfirm]);

  // Nap lai form moi khi co pending moi.
  useEffect(() => {
    setSlInput("");
    setTpInput("");
    setError(null);
    setBusy(false);
  }, [pendingId]);

  // Esc = Huy.
  useEffect(() => {
    if (pendingConfirm === null) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape") cancelPending();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingConfirm, cancelPending]);

  if (pendingConfirm === null) return null;

  const { intent } = pendingConfirm;
  // S3 PR C: dialog dung cho ca Paper lan Live — Live hien ro
  // "Lệnh THẬT" (do) + bo ghi chu "mo phong".
  const isLive = intent.mode === "LIVE";
  const needsManualSl = pendingConfirm.needsManualSl;
  const manualSl = Number(slInput);
  const manualTp = tpInput.trim() === "" ? null : Number(tpInput);
  const manualSlValid = Number.isFinite(manualSl) && manualSl > 0;
  const manualTpValid = manualTp === null || (Number.isFinite(manualTp) && manualTp > 0);
  // SL/TP hieu luc de hien thi: needsManualSl thi lay so nguoi dung nhap
  // (chua nhap xong thi hien goi y neu co), khong thi lay tu Intent.
  const effectiveSl = needsManualSl
    ? manualSlValid
      ? manualSl
      : (pendingConfirm.slSuggestion?.stopLoss ?? null)
    : intent.stopLoss;
  const effectiveTp = needsManualSl
    ? manualTpValid && manualTp !== null
      ? manualTp
      : (pendingConfirm.slSuggestion?.takeProfit ?? null)
    : intent.takeProfit;
  const rr = formatRr(intent.entryPrice, effectiveSl, effectiveTp);
  const slDistance = priceDistance(intent.entryPrice, effectiveSl);
  const tpDistance = priceDistance(intent.entryPrice, effectiveTp);
  const riskPer1Lot =
    intent.lot !== null && intent.lot > 0 && intent.riskAmount !== null
      ? intent.riskAmount / intent.lot
      : null;
  const remaining = secondsRemaining(pendingConfirm.expiresAtMs, nowMs);
  const canConfirm = !busy && (!needsManualSl || (manualSlValid && manualTpValid));

  async function handleConfirm(): Promise<void> {
    if (!canConfirm) return;
    setBusy(true);
    setError(null);
    const result = needsManualSl
      ? await confirmPending({
          stopLoss: manualSl,
          takeProfit: manualTpValid ? manualTp : null,
        })
      : await confirmPending();
    setBusy(false);
    if (!result.ok) {
      // Loi (vd. RiskGate tu choi SL tay): GIU dialog de sua lai SL.
      setError(result.reason);
    }
    // Thanh cong: service xoa pendingConfirm -> dialog tu dong.
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={isLive ? "Xác nhận lệnh Live" : "Xác nhận lệnh Paper"}
    >
      <div className="modal gp-alert-dialog">
        <h2>
          {isLive ? tx(t, "mt5.confirmTitleLive", "Xác nhận lệnh Live") : "Xác nhận lệnh Paper"}
        </h2>
        <div className="gp-alert-body">
          <p>
            {isLive ? (
              <strong className="gp-text-live">LIVE — LỆNH THẬT</strong>
            ) : (
              <strong>PAPER — GIẢ LẬP</strong>
            )}
            {/* V11-3b (D-37): gia khop tu du lieu demo — ghi nhan DEMO (spec §2.6). */}
            {pendingConfirm.demo && (
              <strong> • {tx(t, "execution.demoFill", "DEMO — dữ liệu mẫu")}</strong>
            )}{" "}
            • Còn <strong>{remaining}s</strong> để xác nhận
          </p>
          <div className="gp-alert-row">
            <span>
              Mã: <strong>{intent.symbol}</strong>
            </span>
            <span>
              Hướng: <strong>{sideLabel(intent.side, language)}</strong>
            </span>
            <span>
              Khung: <strong>{pendingConfirm.timeframe}</strong>
            </span>
          </div>
          <p className="gp-alert-note">
            Quy tắc: {pendingConfirm.ruleName} • Tài khoản: {pendingConfirm.accountLabel}
          </p>
          <div className="gp-alert-row">
            <span>
              Giá vào: <strong>{formatPrice(intent.entryPrice)}</strong>
            </span>
            <span>
              Lot: <strong>{intent.lot !== null ? intent.lot : "—"}</strong>
            </span>
          </div>
          <p className="gp-alert-note">
            {isLive
              ? tx(t, "mt5.confirmLiveNote", "Lệnh THẬT — gửi tới tài khoản MT5 demo.")
              : "Giá khớp mô phỏng có thể lệch so với giá hiển thị."}
          </p>
          <div className="gp-alert-section">Cách tính lot</div>
          <p className="gp-alert-note">
            lot = equity × riskPct / rủi ro trên 1 lot — equity {formatUsd(pendingConfirm.equity)} •
            riskPct {intent.riskPct !== null ? `${(intent.riskPct * 100).toFixed(2)}%` : "—"} • rủi
            ro trên 1 lot {riskPer1Lot !== null ? formatUsd(riskPer1Lot) : "—"}
          </p>
          <div className="gp-alert-row">
            <span>
              SL:{" "}
              <strong>
                {formatPrice(effectiveSl)}
                {slDistance !== null ? ` (${formatUsd(slDistance)})` : ""}
              </strong>
            </span>
            <span>
              TP:{" "}
              <strong>
                {formatPrice(effectiveTp)}
                {tpDistance !== null ? ` (${formatUsd(tpDistance)})` : ""}
              </strong>
            </span>
            <span>
              R:R: <strong>{rr ?? "—"}</strong>
            </span>
          </div>
          <div className="gp-alert-row">
            <span>
              Rủi ro lệnh:{" "}
              <strong>
                {formatUsd(intent.riskAmount)}
                {intent.riskPct !== null ? ` (${(intent.riskPct * 100).toFixed(2)}% equity)` : ""}
              </strong>
            </span>
            <span>
              Ký quỹ ước tính:{" "}
              <strong>
                {pendingConfirm.estimatedMargin !== null
                  ? formatUsd(pendingConfirm.estimatedMargin)
                  : "—"}
              </strong>{" "}
              {pendingConfirm.marginLeverage !== null
                ? isLive
                  ? `(đòn bẩy 1:${pendingConfirm.marginLeverage})`
                  : `(đòn bẩy 1:${pendingConfirm.marginLeverage}, mô phỏng)`
                : "(chưa ước tính được)"}
            </span>
          </div>
          <p className="gp-alert-note">
            Lỗ trong ngày: {formatUsd(pendingConfirm.dailyLossUsed)} /{" "}
            {formatUsd(pendingConfirm.dailyLossLimit)} (giới hạn)
          </p>
          {pendingConfirm.checks.length > 0 && (
            <div className="gp-alert-section">Kiểm tra RiskGate đã qua</div>
          )}
          {pendingConfirm.checks.map((check) => (
            <p key={check} className="gp-alert-note">
              ✓ {check}
            </p>
          ))}
          <p className="gp-alert-note">
            Magic: {GOLD_PULSE_MAGIC} • Mã lệnh: {shortOrderId(intent.id)} • Tạo lúc:{" "}
            {formatDateTime(intent.createdAt)}
          </p>
          {needsManualSl && (
            <>
              <p className="gp-alert-note">
                Chưa có Stop Loss (ATR chưa đủ dữ liệu để gợi ý) — nhập SL tay bắt buộc.
              </p>
              {pendingConfirm.slSuggestion !== null && (
                <p className="gp-alert-note">
                  Gợi ý: SL {formatPrice(pendingConfirm.slSuggestion.stopLoss)} • TP{" "}
                  {formatPrice(pendingConfirm.slSuggestion.takeProfit)}
                </p>
              )}
              <div className="gp-alert-row">
                <label className="gp-alert-field">
                  Stop Loss (bắt buộc, &gt; 0)
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    placeholder="Nhập giá SL"
                  />
                </label>
                <label className="gp-alert-field">
                  Take Profit (tùy chọn)
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    placeholder="Nhập giá TP (không bắt buộc)"
                  />
                </label>
              </div>
              {needsManualSl && slInput !== "" && !manualSlValid && (
                <p className="gp-alert-error">Stop Loss phải là số &gt; 0.</p>
              )}
              {tpInput !== "" && !manualTpValid && (
                <p className="gp-alert-error">Take Profit (nếu nhập) phải là số &gt; 0.</p>
              )}
            </>
          )}
          {error !== null && <p className="gp-alert-error">{error}</p>}
          <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
        </div>
        <div className="gp-alert-actions">
          <button
            className="gp-btn-confirm"
            onClick={() => void handleConfirm()}
            disabled={!canConfirm}
          >
            {busy ? "Đang gửi…" : isLive ? "Xác nhận lệnh Live" : "Xác nhận lệnh Paper"}
          </button>
          <button onClick={cancelPending} disabled={busy}>
            Hủy
          </button>
        </div>
      </div>
    </div>
  );
}
