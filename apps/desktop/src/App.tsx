import { useEffect } from "react";
import { countRunningAlerts, useAppStore } from "./store.js";
import { useShortcuts } from "./shortcuts.js";
import { TopBar } from "./components/TopBar.js";
import { LeftToolbar } from "./components/LeftToolbar.js";
import { ChartArea } from "./components/ChartArea.js";
import { RightPanel } from "./components/RightPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { FirstRunModal } from "./components/FirstRunModal.js";
import { SettingsModal } from "./components/SettingsModal.js";
import { syncTrayAlertCount } from "./tray.js";
import { checkForUpdate } from "./updater/updater.js";
import { useUpdateStore } from "./updater/updateStore.js";

export default function App() {
  useShortcuts();
  const notice = useAppStore((s) => s.notice);
  const setNotice = useAppStore((s) => s.setNotice);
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
  useEffect(() => {
    void syncTrayAlertCount(runningAlerts);
  }, [runningAlerts]);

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
      <div className="main">
        <LeftToolbar />
        <ChartArea />
        <RightPanel />
      </div>
      <StatusBar />
      <FirstRunModal />
      <SettingsModal />
      {notice && (
        <div className="gp-toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
