import { useEffect } from "react";
import { countRunningAlerts, useAppStore } from "./store.js";
import { useShortcuts } from "./shortcuts.js";
import { TopBar } from "./components/TopBar.js";
import { LeftToolbar } from "./components/LeftToolbar.js";
import { ChartArea } from "./components/ChartArea.js";
import { RightPanel } from "./components/RightPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { FirstRunModal } from "./components/FirstRunModal.js";
import { OnboardingModal } from "./components/OnboardingModal.js";
import { SettingsModal } from "./components/SettingsModal.js";
import { ConfirmOrderDialog } from "./components/ConfirmOrderDialog.js";
import { useExecutionStore } from "./engine/executionStore.js";
import { syncTrayAlertCount } from "./tray.js";
import { checkForUpdate } from "./updater/updater.js";
import { useUpdateStore } from "./updater/updateStore.js";

export default function App() {
  useShortcuts();
  const notice = useAppStore((s) => s.notice);
  const noticeKind = useAppStore((s) => s.noticeKind);
  const setNotice = useAppStore((s) => s.setNotice);
  // GD8: banner do toan app khi kill switch bat.
  const killSwitchOn = useExecutionStore((s) => s.killSwitchOn);
  // So canh bao dang chay (ADR-0015) — dong bo len menu tray moi khi doi (GD5, nhom D).
  const runningAlerts = useAppStore((s) =>
    countRunningAlerts({ rules: s.rules, alertStates: s.alertStates }),
  );

  // Toast tu xoa sau 4 giay.
  useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice, setNotice]);

  // Cap nhat so canh bao tren menu tray theo thoi gian thuc (GD5, nhom D).
  // Tren web artifact thi syncTrayAlertCount la no-op; goi loi thi bo qua.
  // Doi ngon ngu cung dong bo lai de menu tray doi theo (Bug 2).
  const language = useAppStore((s) => s.language);
  useEffect(() => {
    void syncTrayAlertCount(runningAlerts, language);
  }, [runningAlerts, language]);

  // Tu kiem tra cap nhat mot lan khi mo app (FR-21, GĐ6 nhom B).
  // Lang, chi hien khi co ban moi (StatusBar + man Cai dat); khong
  // tu tai/cai. Tren web artifact thi checkForUpdate la no-op.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await checkForUpdate();
      if (cancelled) return;
      useUpdateStore.getState().setLastCheckedAt(Date.now());
      if (result.status === "available") {
        useUpdateStore.getState().setAvailableUpdate(result.update);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app">
      <TopBar />
      {killSwitchOn && (
        <div className="gp-killswitch-banner" role="alert">
          ⛔ DỪNG KHẨN ĐANG BẬT — đã chặn lệnh mới và tạm dừng cảnh báo. Vị thế đang mở KHÔNG tự
          đóng. Tắt bằng nút “Tiếp tục giao dịch” trong Cài đặt → Rủi ro (cần tick “Tôi đã kiểm tra
          trạng thái tài khoản”).
        </div>
      )}
      <div className="main">
        <LeftToolbar />
        <ChartArea />
        <RightPanel />
      </div>
      <StatusBar />
      <FirstRunModal />
      <OnboardingModal />
      <SettingsModal />
      <ConfirmOrderDialog />
      {notice && (
        <div
          className={
            noticeKind === "decision"
              ? "gp-toast gp-notif--decision"
              : noticeKind === "condition"
                ? "gp-toast gp-notif--condition"
                : "gp-toast"
          }
          role="status"
        >
          {notice}
        </div>
      )}
    </div>
  );
}
