import { useEffect, useState } from "react";
import { getDef, getIndicator } from "@goldpulse/indicators";
import { useAppStore } from "../store.js";
import { INDICATOR_COLORS } from "./ChartCell.js";
import "./chart.css";

/** Nhom B — Modal cai dat chi bao (GD3, dac ta muc 6). */

type Tab = "params" | "display" | "thresholds";

/** Cac param duoc coi la nguong — chi hien thi o tab Nguong, khong them logic. */
function isThresholdKey(key: string): boolean {
  return /overbought|oversold|threshold/i.test(key);
}

export function IndicatorSettings() {
  const settingsInstanceId = useAppStore((s) => s.settingsInstanceId);
  const closeIndicatorSettings = useAppStore((s) => s.closeIndicatorSettings);
  const cells = useAppStore((s) => s.cells);
  const updateIndicatorParams = useAppStore((s) => s.updateIndicatorParams);
  const updateIndicatorColor = useAppStore((s) => s.updateIndicatorColor);
  const updateIndicatorWidth = useAppStore((s) => s.updateIndicatorWidth);

  const [tab, setTab] = useState<Tab>("params");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const found =
    settingsInstanceId === null
      ? undefined
      : cells
          .flatMap((cell) => cell.indicators.map((inst) => ({ cell, inst })))
          .find(({ inst }) => inst.instanceId === settingsInstanceId);
  const inst = found?.inst;
  const cell = found?.cell;

  // Nap draft moi khi mo 1 instance khac. Chi phu thuoc settingsInstanceId:
  // `inst` duoc tim lai moi render (flatMap) nen khong dua vao deps keo
  // reset draft trong luc nguoi dung dang go.
  useEffect(() => {
    if (inst === undefined) return;
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(inst.params)) next[k] = String(v);
    setDraft(next);
    setError(null);
    setSaved(false);
    setTab("params");
  }, [settingsInstanceId]);

  if (settingsInstanceId === null || inst === undefined || cell === undefined) return null;

  const def = getDef(inst.defId);
  const meta = getIndicator(inst.defId);
  if (def === undefined || meta === undefined) return null;

  const saveParams = (): void => {
    const parsed: Record<string, number | string> = {};
    for (const [key, raw] of Object.entries(draft)) {
      const defaultValue = meta.defaults[key];
      if (typeof defaultValue === "number") {
        const n = Number(raw);
        if (raw.trim() === "" || !Number.isFinite(n)) {
          setError(`Tham số "${key}" phải là số.`);
          setSaved(false);
          return;
        }
        parsed[key] = n;
      } else {
        parsed[key] = raw;
      }
    }
    updateIndicatorParams(cell.id, inst.instanceId, parsed);
    setError(null);
    setSaved(true);
  };

  const thresholdKeys = Object.keys(inst.params).filter(isThresholdKey);

  return (
    <div className="modal-backdrop" onClick={closeIndicatorSettings}>
      <div
        className="modal"
        role="dialog"
        aria-label={`Cài đặt ${meta.name}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{meta.name}</h2>
          <button type="button" onClick={closeIndicatorSettings}>
            Đóng
          </button>
        </div>
        <div className="modal-body">
          <div className="settings-tabs">
            <button
              type="button"
              className={tab === "params" ? "active" : ""}
              onClick={() => setTab("params")}
            >
              Tham số
            </button>
            <button
              type="button"
              className={tab === "display" ? "active" : ""}
              onClick={() => setTab("display")}
            >
              Hiển thị
            </button>
            <button
              type="button"
              className={tab === "thresholds" ? "active" : ""}
              onClick={() => setTab("thresholds")}
            >
              Ngưỡng
            </button>
          </div>

          {tab === "params" && (
            <div>
              {Object.entries(meta.defaults).map(([key, defaultValue]) => (
                <div key={key} className="settings-field">
                  <label htmlFor={`param-${key}`}>{key}</label>
                  <input
                    id={`param-${key}`}
                    type={typeof defaultValue === "number" ? "number" : "text"}
                    step="any"
                    value={draft[key] ?? String(defaultValue)}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                  />
                  <span className="threshold-note">Mặc định: {String(defaultValue)}</span>
                </div>
              ))}
              {error !== null && <div className="error">{error}</div>}
              {saved && <div className="notice">Đã lưu tham số.</div>}
              <button type="button" className="primary" onClick={saveParams}>
                Lưu tham số
              </button>
            </div>
          )}

          {tab === "display" && (
            <div>
              <div className="settings-field">
                <label>Màu đường chính</label>
                <div className="color-swatches">
                  {INDICATOR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Màu ${color}`}
                      className={`color-swatch${inst.color === color ? " selected" : ""}`}
                      style={{ background: color }}
                      onClick={() => updateIndicatorColor(cell.id, inst.instanceId, color)}
                    />
                  ))}
                </div>
              </div>
              <div className="settings-field">
                <label>Độ dày đường</label>
                <div className="width-picker">
                  {([1, 2, 3] as const).map((w) => (
                    <button
                      key={w}
                      type="button"
                      className={inst.lineWidth === w ? "active" : ""}
                      onClick={() => updateIndicatorWidth(cell.id, inst.instanceId, w)}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </div>
              <div className="threshold-note">
                Màu + độ dày lưu riêng ở chỉ báo (không nằm trong params).
              </div>
            </div>
          )}

          {tab === "thresholds" && (
            <div className="threshold-list">
              {thresholdKeys.length === 0 && (
                <div>Chỉ báo này không có ngưỡng (overbought / oversold / threshold).</div>
              )}
              {thresholdKeys.map((key) => (
                <div key={key}>
                  {key}: <strong>{String(inst.params[key])}</strong>
                </div>
              ))}
              <div className="threshold-note">
                Tab này chỉ hiển thị ngưỡng trong params — sửa ngưỡng ở tab Tham số.
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
