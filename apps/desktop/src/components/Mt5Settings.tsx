/**
 * MT5 Settings — S3 PR C (buoc 6, ADR-0052 §5.3).
 *
 * Section trong SettingsModal: trang thai server/EA, checklist §5.3,
 * map symbol (GET_SYMBOLS + GET_SYMBOL_SPEC), wizard mo khoa live
 * 5 buoc (tuyen bo rui ro NGUYEN VAN R5, version "1.0"), mode switch
 * Paper/Live. KHONG co nut "Dong bo vi the" (buoc 7, ngoai pham vi PR C).
 */
import { useEffect, useState } from "react";
import { useT } from "../i18n.js";
import { useMt5LiveStore, getMt5LiveService } from "../engine/mt5LiveStore.js";
import { MT5_MAPPABLE_SYMBOLS } from "../engine/mt5-symbol-map.js";
import { mt5AccountId } from "../engine/mt5-store.js";
import { mt5AccountTypeKey } from "@goldpulse/providers/src/mt5/trade-mode.js";

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

const CHECKLIST_LABEL_KEYS: Record<string, string> = {
  terminal: "mt5.checklistTerminal",
  "ea-connected": "mt5.checklistEa",
  "symbol-map": "mt5.checklistSymbolMap",
  "live-unlock": "mt5.checklistUnlock",
  "risk-saved": "mt5.checklistRiskSaved",
  "tcp-port": "mt5.checklistServer",
};

/** Khoa i18n cho loai tai khoan (delta is_demo, R3 07/12 — §5.1). */
const ACCOUNT_TYPE_KEYS: Record<string, string> = {
  demo: "mt5.accountTypeDemo",
  contest: "mt5.accountTypeContest",
  real: "mt5.accountTypeReal",
  unknown: "mt5.accountTypeUnknown",
};

export function Mt5SettingsSection() {
  const t = useT();
  const status = useMt5LiveStore((s) => s.status);
  const unlock = useMt5LiveStore((s) => s.unlock);
  const checklist = useMt5LiveStore((s) => s.checklist);
  const setMode = useMt5LiveStore((s) => s.setMode);
  const setLiveToggle = useMt5LiveStore((s) => s.setLiveToggle);
  const acceptDisclaimer = useMt5LiveStore((s) => s.acceptDisclaimer);
  const startServer = useMt5LiveStore((s) => s.startServer);
  const stopServer = useMt5LiveStore((s) => s.stopServer);
  const exportEa = useMt5LiveStore((s) => s.exportEa);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [brokerSymbols, setBrokerSymbols] = useState<string[] | null>(null);
  const [goldpulseSymbol, setGoldpulseSymbol] = useState<string>("XAUUSD");
  const [brokerSymbol, setBrokerSymbol] = useState<string>("");
  const [disclaimerChecked, setDisclaimerChecked] = useState(false);
  const [confirmRealMoney, setConfirmRealMoney] = useState(false);
  const [showModeConfirm, setShowModeConfirm] = useState(false);

  const account = status.liveAccount;
  const accountId = account === null ? null : mt5AccountId(account.login, account.server);
  const maps = accountId === null ? [] : (getMt5LiveService()?.getMaps(accountId) ?? []);

  // Nap danh sach symbol broker khi EA noi (de user chon map).
  useEffect(() => {
    if (!status.eaConnected) {
      setBrokerSymbols(null);
      return;
    }
    let cancelled = false;
    void getMt5LiveService()
      ?.listBrokerSymbols()
      .then((list) => {
        if (!cancelled) setBrokerSymbols(list);
      })
      .catch(() => {
        if (!cancelled) setBrokerSymbols([]);
      });
    return () => {
      cancelled = true;
    };
  }, [status.eaConnected]);

  async function run(fn: () => Promise<unknown>, okMsg?: string): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (okMsg !== undefined) setNotice(okMsg);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleMapSymbol(): Promise<void> {
    if (brokerSymbol === "") {
      setError(tx(t, "mt5.pickBrokerSymbol", "Chọn symbol broker trước."));
      return;
    }
    await run(
      async () => {
        const service = getMt5LiveService();
        if (service === null) throw new Error("MT5 chưa khởi động");
        await service.mapSymbol(goldpulseSymbol, brokerSymbol);
      },
      tx(t, "mt5.mappedOk", "Đã lưu map + spec broker."),
    );
  }

  function handleToggle(on: boolean): void {
    if (accountId === null) return;
    setError(null);
    setNotice(null);
    const res = setLiveToggle(accountId, on);
    if (!res.ok) setError(res.reason ?? "Không mở được khóa live.");
  }

  async function handleModeSwitch(): Promise<void> {
    if (status.mode === "LIVE") {
      await run(async () => {
        await setMode("PAPER");
      });
      return;
    }
    if (!showModeConfirm) {
      setShowModeConfirm(true);
      return;
    }
    await run(async () => {
      const res = await setMode("LIVE", confirmRealMoney);
      if (!res.ok) throw new Error(res.reason);
      setShowModeConfirm(false);
      setConfirmRealMoney(false);
    });
  }

  return (
    <div className="gp-modal-section">
      <strong>{tx(t, "mt5.settingsTitle", "MT5 Live (S3)")}</strong>
      <p className="gp-modal-note">
        {status.serverStarted
          ? tx(t, "mt5.serverStarted", "Máy chủ TCP đang chạy")
          : tx(t, "mt5.serverStopped", "Máy chủ TCP chưa chạy")}{" "}
        •{" "}
        {status.eaConnected
          ? tx(t, "mt5.eaConnected", "EA đã kết nối")
          : tx(t, "mt5.eaDisconnected", "EA chưa kết nối")}
        {account !== null && (
          <>
            {" "}
            • {account.login} ({account.server}) •{" "}
            {tx(
              t,
              ACCOUNT_TYPE_KEYS[mt5AccountTypeKey(account.tradeMode)] ?? "mt5.accountTypeUnknown",
              "Chưa xác định",
            )}
            {status.lastStatus?.eaVersion !== null &&
              status.lastStatus?.eaVersion !== undefined && (
                <>
                  {" "}
                  • {tx(t, "mt5.eaVersion", "Phiên bản EA")} {status.lastStatus.eaVersion}
                </>
              )}
          </>
        )}
      </p>
      <div className="gp-mt5-actions">
        <button
          className="gp-btn"
          disabled={busy || status.serverStarted}
          onClick={() => void run(() => startServer())}
        >
          {tx(t, "mt5.startServer", "Khởi động máy chủ")}
        </button>
        <button
          className="gp-btn"
          disabled={busy || !status.serverStarted}
          onClick={() => void run(() => stopServer())}
        >
          {tx(t, "mt5.stopServer", "Dừng máy chủ")}
        </button>
        <button
          className="gp-btn"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const path = await exportEa();
              if (path !== null)
                setNotice(tx(t, "mt5.exportEaDone", "Đã xuất EA: {path}").replace("{path}", path));
            })
          }
        >
          {tx(t, "mt5.exportEa", "Xuất EA (.mq5)")}
        </button>
      </div>

      {/* Checklist §5.3 */}
      <div className="gp-alert-section">
        {tx(t, "mt5.checklistTitle", "Kiểm tra trước khi đặt lệnh live")}
      </div>
      {account === null ? (
        <p className="gp-modal-note">
          {tx(
            t,
            "mt5.noAccount",
            "Chưa có tài khoản MT5 nào kết nối — gắn EA lên chart demo trong MT5.",
          )}
        </p>
      ) : (
        <ul className="gp-mt5-checklist">
          {checklist.map((item) => (
            <li key={item.id}>
              <span>{item.ok ? "✅" : "❌"}</span>{" "}
              {tx(t, CHECKLIST_LABEL_KEYS[item.id] ?? item.id, item.id)}
              {!item.ok && (
                <>
                  {" "}
                  <span className="gp-settings-hint">
                    ({tx(t, item.actionKey, item.actionKey)})
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Map symbol (§3) */}
      {account !== null && (
        <>
          <div className="gp-alert-section">{tx(t, "mt5.symbolMapTitle", "Map symbol")}</div>
          {maps.length > 0 && (
            <p className="gp-modal-note">
              {maps.map((m) => `${m.goldpulseSymbol} → ${m.brokerSymbol}`).join(" • ")}
            </p>
          )}
          <div className="gp-mt5-actions">
            <select
              aria-label="GoldPulse symbol"
              value={goldpulseSymbol}
              onChange={(e) => setGoldpulseSymbol(e.target.value)}
              disabled={busy}
            >
              {MT5_MAPPABLE_SYMBOLS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label={tx(t, "mt5.brokerSymbols", "Symbol trên broker (Market Watch)")}
              value={brokerSymbol}
              onChange={(e) => setBrokerSymbol(e.target.value)}
              disabled={busy || brokerSymbols === null}
            >
              <option value="">
                {brokerSymbols === null
                  ? "…"
                  : tx(t, "mt5.brokerSymbols", "Symbol trên broker (Market Watch)")}
              </option>
              {(brokerSymbols ?? []).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <button className="gp-btn" disabled={busy} onClick={() => void handleMapSymbol()}>
              {tx(t, "mt5.fetchSpec", "Lấy spec + lưu map")}
            </button>
          </div>
        </>
      )}

      {/* Wizard mo khoa 5 buoc (§5.1) */}
      {account !== null && accountId !== null && unlock !== null && (
        <>
          <div className="gp-alert-section">
            {tx(t, "mt5.unlockTitle", "Mở khóa giao dịch live")}
          </div>
          <ul className="gp-mt5-checklist">
            <li>
              {unlock.paperFilled >= unlock.paperFilledRequired ? "✅" : "❌"}{" "}
              {tx(t, "mt5.unlockStep1", "Lệnh Paper FILLED")} ({unlock.paperFilled}/
              {unlock.paperFilledRequired})
            </li>
            <li>
              {unlock.eaConnected && unlock.hasMappedSpec ? "✅" : "❌"}{" "}
              {tx(t, "mt5.unlockStep2", "EA kết nối + spec")}
            </li>
            <li>
              {unlock.disclaimerAccepted ? "✅" : "❌"}{" "}
              {tx(t, "mt5.unlockStep3", "Đọc tuyên bố rủi ro")}
            </li>
            <li>
              {unlock.liveToggle ? "✅" : "❌"}{" "}
              {tx(t, "mt5.unlockStep4", "Bật cho phép giao dịch live")}
            </li>
            <li>
              {unlock.isDemo ? "✅" : "❌"} {tx(t, "mt5.unlockStep5", "Tài khoản demo")}:{" "}
              {tx(
                t,
                ACCOUNT_TYPE_KEYS[mt5AccountTypeKey(unlock.tradeMode)] ?? "mt5.accountTypeUnknown",
                "Chưa xác định",
              )}{" "}
              ({tx(t, "mt5.demoOnly", "S3 chỉ hỗ trợ tài khoản demo")})
            </li>
          </ul>
          <div className="gp-mt5-disclaimer">
            <strong>
              {tx(t, "mt5.unlockDisclaimerTitle", "Tuyên bố rủi ro — Mở khóa giao dịch live")}
            </strong>
            {tx(t, "mt5.unlockDisclaimerBody", "")
              .split("\n\n")
              .map((para, i) => (
                <p key={i} className="gp-modal-note">
                  {para}
                </p>
              ))}
            <label className="gp-mt5-checkbox">
              <input
                type="checkbox"
                checked={disclaimerChecked || unlock.disclaimerAccepted}
                disabled={unlock.disclaimerAccepted}
                onChange={(e) => setDisclaimerChecked(e.target.checked)}
              />{" "}
              {tx(
                t,
                "mt5.unlockDisclaimerAck",
                "Tôi hiểu giao dịch đòn bẩy có thể mất toàn bộ vốn",
              )}
            </label>
            {!unlock.disclaimerAccepted && (
              <button
                className="gp-btn"
                disabled={busy || !disclaimerChecked}
                onClick={() => {
                  acceptDisclaimer(accountId);
                  setNotice(null);
                }}
              >
                {tx(t, "mt5.unlockStep3", "Đọc tuyên bố rủi ro")}
              </button>
            )}
          </div>
          <label className="gp-mt5-checkbox">
            <input
              type="checkbox"
              checked={unlock.liveToggle}
              disabled={busy || !unlock.disclaimerAccepted}
              onChange={(e) => handleToggle(e.target.checked)}
            />{" "}
            {tx(t, "mt5.unlockToggle", "Cho phép giao dịch live")}
          </label>
        </>
      )}

      {/* Mode switch (§5.2) */}
      <div className="gp-alert-section">{tx(t, "mt5.modeTitle", "Chế độ giao dịch")}</div>
      <p className="gp-modal-note">
        {status.mode === "LIVE"
          ? tx(t, "mt5.modeLive", "Live — MT5")
          : tx(t, "mt5.modePaper", "Paper — giả lập")}
      </p>
      {showModeConfirm && status.mode === "PAPER" && (
        <div className="gp-mt5-disclaimer">
          <strong>{tx(t, "mt5.modeConfirmTitle", "Chuyển sang chế độ Live?")}</strong>
          <p className="gp-modal-note">
            {tx(
              t,
              "mt5.modeConfirmBody",
              "Mọi lệnh sau đó sẽ gửi THẬT tới tài khoản MT5 demo đã mở khóa. Mỗi lệnh vẫn cần bạn xác nhận riêng.",
            )}
          </p>
          <label className="gp-mt5-checkbox">
            <input
              type="checkbox"
              checked={confirmRealMoney}
              onChange={(e) => setConfirmRealMoney(e.target.checked)}
            />{" "}
            {tx(t, "mt5.confirmRealMoney", "Tôi hiểu đây là tiền thật")}
          </label>
        </div>
      )}
      <div className="gp-mt5-actions">
        <button
          className="gp-btn"
          disabled={busy || (status.mode === "PAPER" && (unlock === null || !unlock.unlocked))}
          onClick={() => void handleModeSwitch()}
        >
          {status.mode === "LIVE"
            ? tx(t, "mt5.switchToPaper", "Về Paper")
            : tx(t, "mt5.switchToLive", "Chuyển sang Live")}
        </button>
      </div>

      {error !== null && <p className="gp-alert-error">{error}</p>}
      {notice !== null && <p className="gp-modal-note">{notice}</p>}
    </div>
  );
}
