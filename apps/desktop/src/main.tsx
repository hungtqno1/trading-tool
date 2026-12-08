import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.js";
import "./styles.css";
import { createEngine } from "./engine/engine.js";
import { refreshStoredLicense } from "./licensing/licenseStore.js";

// Engine khoi dong 1 lan truoc khi render (GD3 muc 2).
createEngine();

// LIC-HARD lat 1 (ADR-0058, LIC-12): verify lai license da ky dang luu
// + neo moc chong chinh dong ho ngay khi mo app (khong chan render).
void refreshStoredLicense().catch(() => undefined);

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
