import { useEffect } from "react";
import { useAppStore } from "./store.js";
import { useShortcuts } from "./shortcuts.js";
import { TopBar } from "./components/TopBar.js";
import { LeftToolbar } from "./components/LeftToolbar.js";
import { ChartArea } from "./components/ChartArea.js";
import { RightPanel } from "./components/RightPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { FirstRunModal } from "./components/FirstRunModal.js";

export default function App() {
  useShortcuts();
  const notice = useAppStore((s) => s.notice);
  const setNotice = useAppStore((s) => s.setNotice);

  // Toast tu xoa sau 4 giay.
  useEffect(() => {
    if (!notice) return undefined;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice, setNotice]);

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
      {notice && (
        <div className="gp-toast" role="status">
          {notice}
        </div>
      )}
    </div>
  );
}
