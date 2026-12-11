import { useEffect, useState } from "react";
import { getDef, getIndicator } from "@goldpulse/indicators";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { INDICATOR_COLORS } from "./ChartCell.js";
import "./chart.css";

/** Nhom B — Modal cai dat chi bao (GD3, dac ta muc 6). */

type Tab = "params" | "display" | "thresholds";

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/**
 * Cac param chi co 1 gia tri hop le (hoac khong dung trong tinh toan) —
 * AN khoi tab Tham so (R5 §2: dropdown 1 lua chon gay hieu lam; o go tay
 * ma nhap khac thi throw/hong la cai bay). Khong xoa khoi params.
 */
export const HIDDEN_PARAM_KEYS: readonly string[] = [
  "modelVersion",
  "type",
  "timeframe",
  "session",
];

export function isHiddenParamKey(key: string): boolean {
  return HIDDEN_PARAM_KEYS.includes(key);
}

/** Key i18n cua nhan tham so (R5 §1). */
export function paramLabelKey(key: string): string {
  return `indicator.param.${key}`;
}

export interface ParsedIndicatorParams {
  ok: true;
  params: Record<string, number | string>;
}

export interface IndicatorParamsError {
  ok: false;
  /** Key tham so so loi (dung de lay nhan dich cho bao loi, R5 §3). */
  key: string;
  /** Ly do loi de chon cau bao loi (mac dinh "number"). */
  reason?: "number" | "integer" | "positive" | "nonNegative" | "range" | "thresholdOrder";
  /** Can duoi cho reason "integer"/"range" (hien trong cau bao loi). */
  min?: number;
  /** Can tren cho reason "range". */
  max?: number;
}

/**
 * Rang buoc gia tri theo key tham so, khop validateParams cua tung def
 * trong packages/indicators (phong thu man hinh den: period 0/am/thap
 * phan luu duoc se lam createIndicatorEngine nem khi ve). Key so khong
 * co trong bang chi can huu han (vd. threshold ADX).
 */
const INTEGER_PARAM_MIN: Readonly<Record<string, number>> = {
  period: 1,
  atrPeriod: 1,
  kPeriod: 1,
  dPeriod: 1,
  smooth: 1,
  fast: 1,
  slow: 1,
  signal: 1,
  signalMa: 1,
  fractal: 3,
};
const POSITIVE_PARAM_KEYS: ReadonlySet<string> = new Set([
  "multiplier",
  "displacementAtr",
  "step",
  "max",
]);
const NON_NEGATIVE_PARAM_KEYS: ReadonlySet<string> = new Set(["af", "stdDev"]);
const THRESHOLD_PARAM_KEYS: ReadonlySet<string> = new Set(["overbought", "oversold"]);

function validateNumericParam(key: string, n: number): IndicatorParamsError | null {
  const intMin = INTEGER_PARAM_MIN[key];
  if (intMin !== undefined && (!Number.isInteger(n) || n < intMin)) {
    return { ok: false, key, reason: "integer", min: intMin };
  }
  if (POSITIVE_PARAM_KEYS.has(key) && n <= 0) {
    return { ok: false, key, reason: "positive" };
  }
  if (NON_NEGATIVE_PARAM_KEYS.has(key) && n < 0) {
    return { ok: false, key, reason: "nonNegative" };
  }
  if (THRESHOLD_PARAM_KEYS.has(key) && (n < 0 || n > 100)) {
    return { ok: false, key, reason: "range", min: 0, max: 100 };
  }
  return null;
}

/**
 * Parse draft tham so thanh params de luu (thuan, test duoc trong Node).
 * - Chi cac key hien (khong an) duoc parse tu draft; so sai -> {ok: false, key}.
 * - Cac key an (R5 §2) khong co o hien thi — giu nguyen gia tri hien tai
 *   tu currentParams, khong bao gio lam mat khi luu (round-trip).
 */
export function parseIndicatorParams(
  defaults: Record<string, number | string>,
  draft: Record<string, string>,
  currentParams: Record<string, number | string>,
): ParsedIndicatorParams | IndicatorParamsError {
  const parsed: Record<string, number | string> = {};
  for (const [key, raw] of Object.entries(draft)) {
    if (isHiddenParamKey(key)) continue;
    const defaultValue = defaults[key];
    if (typeof defaultValue === "number") {
      const n = Number(raw);
      if (raw.trim() === "" || !Number.isFinite(n)) return { ok: false, key, reason: "number" };
      const invalid = validateNumericParam(key, n);
      if (invalid !== null) return invalid;
      parsed[key] = n;
    } else {
      parsed[key] = raw;
    }
  }
  // RSI/Stochastic: can 0 <= oversold < overbought <= 100 (validateParams
  // cua def) — kiem cheo sau khi tung key da qua kiem rieng.
  const overbought = parsed["overbought"];
  const oversold = parsed["oversold"];
  if (typeof overbought === "number" && typeof oversold === "number" && overbought <= oversold) {
    return { ok: false, key: "overbought", reason: "thresholdOrder" };
  }
  for (const key of HIDDEN_PARAM_KEYS) {
    const kept = currentParams[key];
    if (kept !== undefined) parsed[key] = kept;
  }
  return { ok: true, params: parsed };
}

/** Cac param duoc coi la nguong — chi hien thi o tab Nguong, khong them logic. */
function isThresholdKey(key: string): boolean {
  return /overbought|oversold|threshold/i.test(key);
}

export interface IndicatorSettingsProps {
  /** Tab mo dau (mac dinh "params"); chi test truyen de render tab Nguong qua SSR. */
  initialTab?: Tab;
}

export function IndicatorSettings({ initialTab = "params" }: IndicatorSettingsProps) {
  const settingsInstanceId = useAppStore((s) => s.settingsInstanceId);
  const closeIndicatorSettings = useAppStore((s) => s.closeIndicatorSettings);
  const cells = useAppStore((s) => s.cells);
  const updateIndicatorParams = useAppStore((s) => s.updateIndicatorParams);
  const updateIndicatorColor = useAppStore((s) => s.updateIndicatorColor);
  const updateIndicatorWidth = useAppStore((s) => s.updateIndicatorWidth);
  const t = useT();

  const [tab, setTab] = useState<Tab>(initialTab);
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
    const result = parseIndicatorParams(meta.defaults, draft, inst.params);
    if (!result.ok) {
      const label = tx(t, paramLabelKey(result.key), result.key);
      const template =
        result.reason === "integer"
          ? tx(t, "indicator.errorMustBeInteger", 'Tham số "{label}" phải là số nguyên ≥ {min}.')
          : result.reason === "positive"
            ? tx(t, "indicator.errorMustBePositive", 'Tham số "{label}" phải lớn hơn 0.')
            : result.reason === "nonNegative"
              ? tx(t, "indicator.errorMustBeNonNegative", 'Tham số "{label}" phải ≥ 0.')
              : result.reason === "range"
                ? tx(
                    t,
                    "indicator.errorOutOfRange",
                    'Tham số "{label}" phải nằm trong khoảng {min}–{max}.',
                  )
                : result.reason === "thresholdOrder"
                  ? tx(
                      t,
                      "indicator.errorThresholdOrder",
                      'Tham số "{label}" phải lớn hơn ngưỡng Quá bán và không quá 100.',
                    )
                  : tx(t, "indicator.errorMustBeNumber", 'Tham số "{label}" phải là số.');
      setError(
        template
          .replace("{label}", label)
          .replace("{min}", String(result.min ?? ""))
          .replace("{max}", String(result.max ?? "")),
      );
      setSaved(false);
      return;
    }
    updateIndicatorParams(cell.id, inst.instanceId, result.params);
    setError(null);
    setSaved(true);
  };

  const thresholdKeys = Object.keys(inst.params).filter(isThresholdKey);
  // Chi cac param hien duoc (R5 §2: 4 key an khong render, khong cho sua).
  const visibleEntries = Object.entries(meta.defaults).filter(([key]) => !isHiddenParamKey(key));

  return (
    <div className="modal-backdrop" onClick={closeIndicatorSettings}>
      <div
        className="modal"
        role="dialog"
        aria-label={tx(t, "indicator.settingsTitle", "Cài đặt {name}").replace("{name}", meta.name)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2>{meta.name}</h2>
          <button type="button" onClick={closeIndicatorSettings}>
            {tx(t, "settings.close", "Đóng")}
          </button>
        </div>
        <div className="modal-body">
          <div className="settings-tabs">
            <button
              type="button"
              className={tab === "params" ? "active" : ""}
              onClick={() => setTab("params")}
            >
              {tx(t, "settings.params", "Tham số")}
            </button>
            <button
              type="button"
              className={tab === "display" ? "active" : ""}
              onClick={() => setTab("display")}
            >
              {tx(t, "settings.display", "Hiển thị")}
            </button>
            <button
              type="button"
              className={tab === "thresholds" ? "active" : ""}
              onClick={() => setTab("thresholds")}
            >
              {tx(t, "settings.thresholds", "Ngưỡng")}
            </button>
          </div>

          {tab === "params" && (
            <div>
              {visibleEntries.length === 0 && (
                <div>
                  {tx(t, "indicator.noEditableParams", "Chỉ báo này không có tham số chỉnh được.")}
                </div>
              )}
              {visibleEntries.map(([key, defaultValue]) => (
                <div key={key} className="settings-field">
                  <label htmlFor={`param-${key}`}>{tx(t, paramLabelKey(key), key)}</label>
                  <input
                    id={`param-${key}`}
                    type={typeof defaultValue === "number" ? "number" : "text"}
                    step="any"
                    value={draft[key] ?? String(defaultValue)}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                  />
                  <span className="threshold-note">
                    {tx(t, "indicator.defaultValue", "Mặc định: {value}").replace(
                      "{value}",
                      String(defaultValue),
                    )}
                  </span>
                </div>
              ))}
              {error !== null && <div className="error">{error}</div>}
              {saved && (
                <div className="notice">{tx(t, "indicator.paramsSaved", "Đã lưu tham số.")}</div>
              )}
              <button type="button" className="primary" onClick={saveParams}>
                {tx(t, "indicator.saveParams", "Lưu tham số")}
              </button>
            </div>
          )}

          {tab === "display" && (
            <div>
              <div className="settings-field">
                <label>{tx(t, "indicator.mainLineColor", "Màu đường chính")}</label>
                <div className="color-swatches">
                  {INDICATOR_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={tx(t, "indicator.colorSwatch", "Màu {color}").replace(
                        "{color}",
                        color,
                      )}
                      className={`color-swatch${inst.color === color ? " selected" : ""}`}
                      style={{ background: color }}
                      onClick={() => updateIndicatorColor(cell.id, inst.instanceId, color)}
                    />
                  ))}
                </div>
              </div>
              <div className="settings-field">
                <label>{tx(t, "indicator.lineWidth", "Độ dày đường")}</label>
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
                {tx(
                  t,
                  "indicator.colorWidthNote",
                  "Màu + độ dày lưu riêng ở chỉ báo (không nằm trong params).",
                )}
              </div>
            </div>
          )}

          {tab === "thresholds" && (
            <div className="threshold-list">
              {thresholdKeys.length === 0 && (
                <div>
                  {tx(
                    t,
                    "indicator.noThresholds",
                    "Chỉ báo này không có ngưỡng (Quá mua / Quá bán / Ngưỡng ADX).",
                  )}
                </div>
              )}
              {thresholdKeys.map((key) => (
                <div key={key}>
                  {tx(t, paramLabelKey(key), key)}: <strong>{String(inst.params[key])}</strong>
                </div>
              ))}
              <div className="threshold-note">
                {tx(
                  t,
                  "indicator.thresholdsNote",
                  "Tab này chỉ hiển thị ngưỡng trong params — sửa ngưỡng ở tab Tham số.",
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
