import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.js";
import "./styles.css";
import { createEngine } from "./engine/engine.js";

// Engine khoi dong 1 lan truoc khi render (GD3 muc 2).
createEngine();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
