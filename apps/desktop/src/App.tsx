import { TopBar } from "./components/TopBar.js";
import { LeftToolbar } from "./components/LeftToolbar.js";
import { ChartArea } from "./components/ChartArea.js";
import { RightPanel } from "./components/RightPanel.js";
import { StatusBar } from "./components/StatusBar.js";
import { FirstRunModal } from "./components/FirstRunModal.js";

export default function App() {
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
    </div>
  );
}
