/**
 * Muc Cai dat Rui ro — GD8 S2 (Paper Execution + RiskGate + Journal).
 * Dung trong SettingsModal (parent wire sau). Khong props.
 *
 * - 2 khoi Paper / Live, luu rieng qua savePolicy(policy, "user").
 * - Moi lan Luu can tick checkbox xac nhan (chua tick thi nut Luu disabled).
 * - Admin sua cung bi ghi log (service ghi POLICY_CHANGE); sua policy
 *   KHONG bypass RiskGate.
 * - maxPendingIntents = 1 co dinh, chi hien text, khong cho sua.
 * - Kill switch: "DUNG KHAN" 1 click; tat lai can checkbox kiem tra tai khoan.
 */
import { useState } from "react";
import { DEFAULT_ALLOWED_SYMBOLS, type RiskPolicy } from "@goldpulse/risk";
import { useExecutionStore } from "../engine/executionStore.js";
import { formatDateTime } from "./execution-format.js";

/** 1 khoi chinh sach cho 1 mode. State nhap giu cuc bo; chi luu khi bam Luu. */
function PolicyBlock({
  policy,
  paperEquity,
}: {
  policy: RiskPolicy;
  /** Chi khoi Paper co: equity tai khoan Paper (USD). Live truyen null. */
  paperEquity: number | null;
}) {
  const savePolicy = useExecutionStore((s) => s.savePolicy);
  const setPaperAccount = useExecutionStore((s) => s.setPaperAccount);
  const modeLabel = policy.mode === "PAPER" ? "Paper (giả lập)" : "Live (tiền thật)";

  const [riskPctInput, setRiskPctInput] = useState(() => String(policy.riskPct * 100));
  const [dailyLossInput, setDailyLossInput] = useState(() =>
    String(policy.dailyLossLimitPct * 100),
  );
  const [maxOpenInput, setMaxOpenInput] = useState(() => String(policy.maxOpenPositions));
  const [newsPauseInput, setNewsPauseInput] = useState(() => String(policy.newsPauseMin));
  const [maxLotInput, setMaxLotInput] = useState(() =>
    policy.maxLot === null ? "" : String(policy.maxLot),
  );
  const [allowedSymbols, setAllowedSymbols] = useState<string[]>(() => [...policy.allowedSymbols]);
  const [equityInput, setEquityInput] = useState(() =>
    paperEquity === null ? "" : String(paperEquity),
  );
  const [ackChecked, setAckChecked] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);

  function toggleSymbol(symbol: string, checked: boolean): void {
    setAllowedSymbols((prev) => (checked ? [...prev, symbol] : prev.filter((s) => s !== symbol)));
    setSaved(false);
  }

  function handleSave(): void {
    const next: RiskPolicy = {
      mode: policy.mode,
      riskPct: Number(riskPctInput) / 100,
      dailyLossLimitPct: Number(dailyLossInput) / 100,
      maxOpenPositions: Number(maxOpenInput),
      // Co dinh 1 o lat cat 1 (R3 §3.3) — khong cho sua.
      maxPendingIntents: 1,
      maxLot: maxLotInput.trim() === "" ? null : Number(maxLotInput),
      newsPauseMin: Number(newsPauseInput),
      allowedSymbols: [...allowedSymbols],
    };
    // Khoi Paper: equity phai > 0 — kiem tra truoc khi luu policy.
    let equity: number | null = null;
    if (paperEquity !== null) {
      equity = Number(equityInput);
      if (!Number.isFinite(equity) || equity <= 0) {
        setErrors(["Equity tài khoản Paper phải là số > 0 (USD)."]);
        setSaved(false);
        return;
      }
    }
    const result = savePolicy(next, "user");
    if (!result.ok) {
      setErrors(result.errors);
      setSaved(false);
      return;
    }
    if (equity !== null) {
      const acc = setPaperAccount(equity);
      if (!acc.ok) {
        setErrors([acc.reason ?? "Không lưu được equity tài khoản Paper."]);
        setSaved(false);
        return;
      }
    }
    setErrors([]);
    setSaved(true);
    // Lan Luu sau phai tick lai checkbox xac nhan.
    setAckChecked(false);
  }

  return (
    <div className="gp-settings-group">
      <strong>{modeLabel}</strong>
      <div className="gp-alert-row">
        <label className="gp-alert-field">
          Rủi ro mỗi lệnh (% equity)
          <input
            type="number"
            inputMode="decimal"
            min={0.1}
            max={5}
            step="0.1"
            value={riskPctInput}
            onChange={(e) => {
              setRiskPctInput(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label className="gp-alert-field">
          Giới hạn lỗ ngày (% equity)
          <input
            type="number"
            inputMode="decimal"
            min={0.5}
            max={10}
            step="0.1"
            value={dailyLossInput}
            onChange={(e) => {
              setDailyLossInput(e.target.value);
              setSaved(false);
            }}
          />
        </label>
      </div>
      <div className="gp-alert-row">
        <label className="gp-alert-field">
          Số vị thế mở tối đa
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={10}
            step={1}
            value={maxOpenInput}
            onChange={(e) => {
              setMaxOpenInput(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label className="gp-alert-field">
          Tạm hoãn quanh tin (phút, 0 = tắt)
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={60}
            step={1}
            value={newsPauseInput}
            onChange={(e) => {
              setNewsPauseInput(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <label className="gp-alert-field">
          Lot tối đa mỗi lệnh (trống = theo broker)
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={maxLotInput}
            onChange={(e) => {
              setMaxLotInput(e.target.value);
              setSaved(false);
            }}
            placeholder="Theo broker"
          />
        </label>
      </div>
      <p className="gp-alert-note">
        Số Intent chờ xác nhận: <strong>1 (cố định, không sửa được)</strong>
      </p>
      {policy.pendingIncrease !== undefined && policy.pendingIncrease !== null && (
        <p className="gp-alert-note">
          Giới hạn nới lỏng đang chờ duyệt — có hiệu lực từ ngày{" "}
          <strong>{policy.pendingIncrease.effectiveDay}</strong>, không áp dụng trong ngày hôm nay:
          {policy.pendingIncrease.dailyLossLimitPct !== undefined &&
            ` giới hạn lỗ ngày ${(policy.pendingIncrease.dailyLossLimitPct * 100).toFixed(1)}%`}
          {policy.pendingIncrease.maxOpenPositions !== undefined &&
            ` • tối đa ${policy.pendingIncrease.maxOpenPositions} vị thế`}
          {policy.pendingIncrease.maxLot !== undefined &&
            ` • lot tối đa ${policy.pendingIncrease.maxLot === null ? "theo broker" : policy.pendingIncrease.maxLot}`}
        </p>
      )}
      <fieldset className="gp-alert-channels">
        <legend>Symbol được phép giao dịch</legend>
        {DEFAULT_ALLOWED_SYMBOLS.map((symbol) => (
          <label key={symbol}>
            <input
              type="checkbox"
              checked={allowedSymbols.includes(symbol)}
              onChange={(e) => toggleSymbol(symbol, e.target.checked)}
            />
            {symbol}
          </label>
        ))}
      </fieldset>
      {paperEquity !== null && (
        <label className="gp-alert-field">
          Equity tài khoản Paper (USD, &gt; 0)
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={equityInput}
            onChange={(e) => {
              setEquityInput(e.target.value);
              setSaved(false);
            }}
          />
        </label>
      )}
      <label className="gp-check-row">
        <input
          type="checkbox"
          checked={ackChecked}
          onChange={(e) => setAckChecked(e.target.checked)}
        />
        Tôi hiểu thay đổi này ảnh hưởng tới mọi lệnh mới và được ghi log
      </label>
      <div className="gp-settings-row">
        <button onClick={handleSave} disabled={!ackChecked}>
          Lưu {modeLabel}
        </button>
        {saved && <span className="gp-settings-result--ok">Đã lưu</span>}
      </div>
      {errors.map((err) => (
        <p key={err} className="gp-alert-error">
          {err}
        </p>
      ))}
    </div>
  );
}

export function RiskSettingsSection() {
  const policies = useExecutionStore((s) => s.policies);
  const paperAccount = useExecutionStore((s) => s.paperAccount);
  const killSwitchOn = useExecutionStore((s) => s.killSwitchOn);
  const killSwitch = useExecutionStore((s) => s.killSwitch);
  const enableKillSwitch = useExecutionStore((s) => s.enableKillSwitch);
  const disableKillSwitch = useExecutionStore((s) => s.disableKillSwitch);
  const [resumeChecked, setResumeChecked] = useState(false);
  const [resumeError, setResumeError] = useState<string | null>(null);

  if (policies === null) {
    return (
      <div className="gp-modal-section">
        <strong>Rủi ro &amp; Lệnh Paper</strong>
        <p>Đang tải…</p>
      </div>
    );
  }

  function handleResume(): void {
    const result = disableKillSwitch(resumeChecked);
    if (!result.ok) {
      setResumeError(result.reason ?? "Không tắt được DỪNG KHẨN.");
      return;
    }
    setResumeError(null);
    setResumeChecked(false);
  }

  return (
    <div className="gp-modal-section">
      <strong>Rủi ro &amp; Lệnh Paper</strong>
      <p className="gp-modal-note">
        Admin sửa policy cũng bị ghi log. Sửa policy KHÔNG bypass RiskGate — mọi lệnh mới vẫn phải
        qua RiskGate, hộp xác nhận và kill switch.
      </p>
      <PolicyBlock policy={policies.PAPER} paperEquity={paperAccount.equity} />
      <PolicyBlock policy={policies.LIVE} paperEquity={null} />

      <div className="gp-settings-group">
        <strong>Dừng khẩn (Kill switch)</strong>
        <p>
          Trạng thái:{" "}
          <strong>
            {killSwitchOn ? "BẬT — đang chặn lệnh mới" : "TẮT — giao dịch bình thường"}
          </strong>
        </p>
        {killSwitch !== null && killSwitch.enabled && (
          <p className="gp-alert-note">
            Bật lúc {formatDateTime(killSwitch.enabledAtMs)} bởi {killSwitch.enabledBy}
            {killSwitch.reason !== null ? ` — lý do: ${killSwitch.reason}` : ""}
          </p>
        )}
        <p className="gp-alert-note">
          Bật DỪNG KHẨN không đóng vị thế đang mở — chỉ chặn lệnh mới và tạm dừng cảnh báo.
        </p>
        <div className="gp-settings-row">
          <button onClick={enableKillSwitch} disabled={killSwitchOn}>
            DỪNG KHẨN
          </button>
        </div>
        {killSwitchOn && (
          <>
            <label className="gp-check-row">
              <input
                type="checkbox"
                checked={resumeChecked}
                onChange={(e) => setResumeChecked(e.target.checked)}
              />
              Tôi đã kiểm tra trạng thái tài khoản
            </label>
            <div className="gp-settings-row">
              <button onClick={handleResume} disabled={!resumeChecked}>
                Tiếp tục giao dịch
              </button>
            </div>
            {resumeError !== null && <p className="gp-alert-error">{resumeError}</p>}
          </>
        )}
      </div>
    </div>
  );
}
