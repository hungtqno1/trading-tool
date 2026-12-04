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
import type { RiskAccountSource } from "@goldpulse/decision";
import { useExecutionStore } from "../engine/executionStore.js";
import { getEngine } from "../engine/engine.js";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { formatDateTime } from "./execution-format.js";

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/**
 * Khoi "Tai khoan rui ro" (V11-4b §6): chon nguon paper/manual/none
 * (MT5 khong co o UI v1.x) + nhap von tu khai cho manual. Doi nguon
 * goi engine.setRiskAccountSource (D-59: reset bo dem ngay + ghi log)
 * — khong goi truc tiep store setter.
 */
function RiskAccountBlock() {
  const t = useT();
  const source = useAppStore((s) => s.riskAccountSource);
  const [capitalInput, setCapitalInput] = useState(() => {
    const saved = getEngine().getManualCapital();
    return saved === null ? "" : String(saved);
  });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleSourceChange(next: RiskAccountSource): void {
    getEngine().setRiskAccountSource(next);
    setSaved(false);
    setError(null);
  }

  function handleSaveCapital(): void {
    const value = Number(capitalInput);
    if (!Number.isFinite(value) || value <= 0) {
      setError(tx(t, "risk.settings.invalidCapital", "Vốn tự khai phải là số > 0 (USD)."));
      setSaved(false);
      return;
    }
    try {
      getEngine().setManualCapital(value);
    } catch {
      setError(tx(t, "risk.settings.storageNotReady", "Kho lưu trữ chưa mở xong — thử lại sau."));
      setSaved(false);
      return;
    }
    setError(null);
    setSaved(true);
  }

  return (
    <div className="gp-settings-group">
      <strong>{tx(t, "risk.settings.title", "Tài khoản rủi ro")}</strong>
      <fieldset className="gp-alert-channels">
        <legend>{tx(t, "risk.settings.source", "Nguồn tài khoản rủi ro")}</legend>
        <label>
          <input
            type="radio"
            name="risk-account-source"
            checked={source === "paper"}
            onChange={() => handleSourceChange("paper")}
          />
          {tx(t, "risk.settings.sourcePaper", "Paper Trading (giả lập)")}
        </label>
        <label>
          <input
            type="radio"
            name="risk-account-source"
            checked={source === "manual"}
            onChange={() => handleSourceChange("manual")}
          />
          {tx(t, "risk.settings.sourceManual", "Tự khai (lệnh thật tự ghi)")}
        </label>
        <label>
          <input
            type="radio"
            name="risk-account-source"
            checked={source === "none"}
            onChange={() => handleSourceChange("none")}
          />
          {tx(t, "risk.settings.sourceNone", "Chưa chọn")}
        </label>
      </fieldset>
      <p className="gp-alert-note">
        {tx(t, "risk.settings.mt5Note", "MT5 chỉ có ở v2.0 — chưa chọn được ở v1.x.")}
      </p>
      {source === "manual" && (
        <>
          <p className="gp-alert-note">
            {tx(
              t,
              "risk.sourceManualTip",
              "Số liệu tự khai nghĩa là GoldPulse chỉ biết những gì bạn tự ghi vào.",
            )}
          </p>
          <label className="gp-alert-field">
            {tx(t, "risk.settings.manualCapital", "Vốn tự khai (USD, > 0)")}
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={capitalInput}
              onChange={(e) => {
                setCapitalInput(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <div className="gp-settings-row">
            <button onClick={handleSaveCapital}>{tx(t, "risk.settings.save", "Lưu")}</button>
            {saved && (
              <span className="gp-settings-result--ok">
                {tx(t, "risk.settings.saved", "Đã lưu")}
              </span>
            )}
          </div>
        </>
      )}
      {error !== null && <p className="gp-alert-error">{error}</p>}
      <p className="gp-alert-note">
        {tx(
          t,
          "risk.settings.enforcedNote",
          "Giới hạn rủi ro chỉ được cưỡng chế ở gói Pro Full; gói Free chỉ hiển thị, không chặn thiết lập.",
        )}
      </p>
    </div>
  );
}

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
  // Phi moi vong giao dich Paper (USD/vong) — V11-5 §8.1 (buoc 9).
  // Chi khoi Paper co; mac dinh 0 (truoc buoc 9 chua co truong nhap).
  const [feeInput, setFeeInput] = useState(() => String(getEngine().getPaperFeePerTrade()));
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
    let fee: number | null = null;
    if (paperEquity !== null) {
      equity = Number(equityInput);
      if (!Number.isFinite(equity) || equity <= 0) {
        setErrors(["Equity tài khoản Paper phải là số > 0 (USD)."]);
        setSaved(false);
        return;
      }
      // Phi moi vong Paper (V11-5 §8.1, buoc 9): so >= 0, mac dinh 0.
      fee = Number(feeInput);
      if (!Number.isFinite(fee) || fee < 0) {
        setErrors(["Phí mỗi vòng giao dịch Paper phải là số ≥ 0 (USD/vòng)."]);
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
    if (fee !== null) {
      getEngine().setPaperFeePerTrade(fee);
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
        <>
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
          <label className="gp-alert-field">
            Phí mỗi vòng giao dịch Paper (USD/vòng, ≥ 0 — trừ lúc đóng lệnh)
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              value={feeInput}
              onChange={(e) => {
                setFeeInput(e.target.value);
                setSaved(false);
              }}
            />
          </label>
          <p className="gp-alert-note">
            Phí Paper dùng chung mô hình chi phí với backtest (§1.2): spread (không có dữ liệu
            spread) + trượt giá 0 + phí này — trừ vào lãi/lỗ lúc đóng lệnh, nhật ký luôn ghi lãi/lỗ
            ròng sau phí.
          </p>
        </>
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
      <RiskAccountBlock />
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
