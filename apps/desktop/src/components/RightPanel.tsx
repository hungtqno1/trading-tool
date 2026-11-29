import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore, countRunningAlerts } from "../store.js";
import type { ChartCellState } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { createIndicatorEngine, getDef, getIndicator } from "@goldpulse/indicators";
import type { IndicatorEngine } from "@goldpulse/indicators";
import type { IndicatorDef } from "@goldpulse/core";
import type { AlertState } from "@goldpulse/alerts";

/**
 * Nhan qua useT(); key chua co trong dictionary cua nhom A thi dung
 * tieng Viet truc tiep (fallback) — danh sach key xem bao cao nhom D.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

const WATCHLIST_SYMBOLS = ["XAUUSD", "BTCUSDT", "ETHUSDT", "XAGUSD"];

/** "M<n>" | "H1" | "H4" | "D1" -> so phut; khong nhan dang duoc thi mac dinh 1. */
function timeframeToMinutes(tf: string): number {
  if (tf === "H1") return 60;
  if (tf === "H4") return 240;
  if (tf === "D1") return 1440;
  const m = /^M(\d+)$/.exec(tf);
  const raw = m?.[1];
  if (raw !== undefined) {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 1 && n <= 1440) return n;
  }
  return 1;
}

function formatPrice(price: number): string {
  return price.toLocaleString("vi-VN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatValue(v: number): string {
  if (!Number.isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs !== 0 && abs < 0.01) return v.toFixed(4);
  if (abs < 100) return v.toFixed(2);
  return v.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
}

interface SignalRow {
  name: string;
  isAi: boolean;
  values: { key: string; value: number }[];
}

type SignalsError = "none" | "no-candles" | "unavailable";

interface SignalsResult {
  rows: SignalRow[];
  error: SignalsError;
}

/**
 * Bang gia tri hien tai cua cac chi bao tren cell dang active.
 * Dung IndicatorEngine tang dan (nhom tich hop GD3): moi chi bao giu 1 engine,
 * advance() moi tick chi tinh diem moi (~2 ms / 10 chi bao) thay vi tinh lai
 * toan bo chuoi (~72 ms). Tinh lai khi engine bao nen doi (gioi han 1 lan/giay)
 * va khi cell/chi bao doi. Chi bao AI hien kem disclaimer.
 */
function SignalsTable({ cell }: { cell: ChartCellState }) {
  const t = useT();
  const [tick, setTick] = useState(0);
  const lastComputeRef = useRef(0);
  const enginesRef = useRef(
    new Map<string, { engine: IndicatorEngine; paramsKey: string; defId: string }>(),
  );

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = getEngine().onCandlesChanged(() => {
        const now = Date.now();
        if (now - lastComputeRef.current >= 1000) {
          lastComputeRef.current = now;
          setTick((v) => v + 1);
        }
      });
    } catch {
      // Engine chua duoc tao (nhom A khoi tao o main.tsx) — cho den khi co nen.
      unsubscribe = undefined;
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const result: SignalsResult = useMemo(() => {
    // Doc tick de useMemo tinh lai khi co tin hieu nen moi (gioi han 1 lan/giay).
    void tick;
    if (cell.indicators.length === 0) return { rows: [], error: "none" };
    try {
      const engine = getEngine();
      const candles = engine.candles(cell.symbol, timeframeToMinutes(cell.timeframe));
      if (candles.length === 0) return { rows: [], error: "no-candles" };
      const rows: SignalRow[] = [];
      const liveIds = new Set<string>();
      for (const ind of cell.indicators) {
        const meta = getIndicator(ind.defId);
        const def = getDef(ind.defId);
        if (!meta || !def) continue;
        // getDef tra IndicatorDef<unknown>; 17 def deu dung params Record
        // nen ep kieu ve dung chu ky createIndicatorEngine (dac ta muc 4).
        const typedDef = def as unknown as IndicatorDef<Record<string, number | string>>;
        const paramsKey = JSON.stringify(ind.params);
        const held = enginesRef.current.get(ind.instanceId);
        let engine: IndicatorEngine;
        if (held && held.defId === ind.defId && held.paramsKey === paramsKey) {
          engine = held.engine;
        } else {
          engine = createIndicatorEngine(typedDef, ind.params);
          enginesRef.current.set(ind.instanceId, { engine, paramsKey, defId: ind.defId });
        }
        liveIds.add(ind.instanceId);
        const { points } = engine.advance(candles);
        const last = points[points.length - 1];
        if (!last) continue;
        const values: { key: string; value: number }[] = [];
        for (const [key, value] of Object.entries(last.values)) {
          if (value !== null) values.push({ key, value });
        }
        rows.push({ name: meta.name, isAi: meta.group === "AI", values });
      }
      // Don engine cua chi bao da bi xoa.
      for (const id of [...enginesRef.current.keys()]) {
        if (!liveIds.has(id)) enginesRef.current.delete(id);
      }
      return { rows, error: "none" };
    } catch {
      return { rows: [], error: "unavailable" };
    }
  }, [tick, cell]);

  if (cell.indicators.length === 0) {
    return <p>{tx(t, "chrome.noIndicators", "Chưa thêm chỉ báo")}</p>;
  }
  if (result.error === "no-candles") {
    return <p>{tx(t, "chrome.noCandles", "Chưa có dữ liệu nến")}</p>;
  }
  if (result.error === "unavailable") {
    return <p>{tx(t, "chrome.signalsUnavailable", "Chưa tính được tín hiệu")}</p>;
  }
  return (
    <div className="gp-signals">
      {result.rows.map((row) => (
        <div key={row.name} className="gp-signal-row">
          <div className="gp-signal-name">
            {row.name}
            {row.isAi && <span className="gp-signal-ai">AI</span>}
          </div>
          <div className="gp-signal-values">
            {row.values.length === 0 && <span>—</span>}
            {row.values.map((v) => (
              <span key={v.key} className="gp-signal-value">
                {v.key}: {formatValue(v.value)}
              </span>
            ))}
          </div>
          {row.isAi && (
            <div className="gp-disclaimer">
              {tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const ALERT_TIME = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

function alertStateLabel(t: (key: string) => string, st: AlertState | undefined): string {
  switch (st) {
    case "ARMED":
      return tx(t, "alert.stateArmed", "Theo dõi");
    case "PRE_ALERT":
      return tx(t, "alert.statePre", "Sớm");
    case "CONFIRMED":
      return tx(t, "alert.stateConfirmed", "Đã xác nhận");
    case "CANCELLED":
      return tx(t, "alert.stateCancelled", "Đã hủy");
    case "COOLDOWN":
      return tx(t, "alert.stateCooldown", "Nghỉ");
    default:
      return tx(t, "alert.stateIdle", "Chờ");
  }
}

/**
 * Tab canh bao GD4 (nhom D): danh sach rule dang chay that (tu store +
 * may trang thai do engine cap nhat) + nhat ky kich hoat. Telegram hien
 * trang thai tat vi chua co cau hinh (GD5).
 */
function AlertsTab() {
  const t = useT();
  const {
    rules,
    alertStates,
    activeAlerts,
    alertLog,
    setAlertRuleEnabled,
    removeAlertRule,
    soundEnabled,
    setSoundEnabled,
  } = useAppStore();
  const running = countRunningAlerts({ rules, alertStates });

  return (
    <div className="gp-alerts">
      <div className="gp-alert-head">
        <strong>
          {running} {tx(t, "alert.running", "Đang chạy")}
        </strong>
        <label className="gp-alert-sound">
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(e) => setSoundEnabled(e.target.checked)}
          />
          {soundEnabled
            ? tx(t, "alert.soundOn", "Bật âm thanh")
            : tx(t, "alert.soundOff", "Tắt âm thanh")}
        </label>
      </div>

      <div className="gp-alert-section">{tx(t, "alert.allRules", "Tất cả cảnh báo")}</div>
      {rules.length === 0 && (
        <p>{tx(t, "alert.emptyRules", "Chưa có cảnh báo nào — bấm chuông để tạo.")}</p>
      )}
      {rules.map((rule) => {
        const enabled = rule.enabled;
        const st = alertStates[rule.id];
        const active = activeAlerts.find((a) => a.ruleId === rule.id);
        return (
          <div key={rule.id} className="gp-alert-row-card">
            <div className="gp-alert-rule-line">
              <span
                className={`gp-dot gp-dot--${st === "ARMED" || st === "PRE_ALERT" ? "green" : "grey"}`}
              />
              <strong>
                {rule.symbol} {rule.side}
              </strong>
              <span>{rule.timeframe}</span>
              <span className="gp-alert-state">{alertStateLabel(t, st)}</span>
            </div>
            <div className="gp-alert-cond">
              {rule.conditions
                .map((c) => `${c.left} ${c.op} ${String(c.right)}`)
                .join(` ${rule.logic} `)}
            </div>
            {active && (
              <div className="gp-alert-active">
                {active.stage === "PRE"
                  ? tx(t, "alert.stagePre", "Sớm")
                  : tx(t, "alert.stageConfirm", "Xác nhận")}{" "}
                @ {formatPrice(active.price)} — {ALERT_TIME.format(new Date(active.firedAt))}
                {active.deliveredChannels.length > 0 && ` (${active.deliveredChannels.join(", ")})`}
              </div>
            )}
            <div className="gp-alert-rule-actions">
              <label>
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setAlertRuleEnabled(rule.id, e.target.checked)}
                />
                {enabled ? tx(t, "alert.stateArmed", "Theo dõi") : tx(t, "alert.stateIdle", "Chờ")}
              </label>
              <button onClick={() => removeAlertRule(rule.id)}>
                {tx(t, "alert.deleteRule", "Xóa cảnh báo")}
              </button>
            </div>
          </div>
        );
      })}

      <div className="gp-alert-section">{tx(t, "alert.log", "Nhật ký cảnh báo")}</div>
      {alertLog.length === 0 && (
        <p>{tx(t, "alert.emptyLog", "Chưa có cảnh báo nào được kích hoạt.")}</p>
      )}
      {alertLog.slice(0, 50).map((entry) => {
        // Ma/huong doc truc tiep tu entry (denormalize luc engine ghi log,
        // tich hop GD4); entry cu chua co 2 truong nay thi tra rule theo ruleId.
        const rule =
          entry.symbol === undefined ? rules.find((r) => r.id === entry.ruleId) : undefined;
        return (
          <div key={entry.id} className="gp-alert-log-row">
            <span>{ALERT_TIME.format(new Date(entry.firedAt))}</span>
            <span>
              {entry.symbol ?? rule?.symbol ?? ""} {entry.side ?? rule?.side ?? ""}
            </span>
            <span>@ {formatPrice(entry.price)}</span>
            <span>
              {entry.stage === "PRE"
                ? tx(t, "alert.stagePre", "Sớm")
                : entry.stage === "CONFIRM"
                  ? tx(t, "alert.stageConfirm", "Xác nhận")
                  : tx(t, "alert.stageCancel", "Hủy")}
            </span>
            <span>
              {entry.deliveredChannels.length > 0 ? entry.deliveredChannels.join(", ") : "—"}
            </span>
          </div>
        );
      })}
      <p className="gp-alert-note">
        {tx(t, "alert.telegramOff", "Chưa cấu hình Telegram — nhập ở Cài đặt (GĐ5)")}
      </p>
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}

export function RightPanel() {
  const t = useT();
  const {
    rightOpen,
    setRightOpen,
    rightTab,
    setRightTab,
    cells,
    activeCellId,
    watchlist,
    sourceStates,
  } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];

  if (!rightOpen) {
    return (
      <aside className="right-panel collapsed">
        <button title="Mở panel phải" onClick={() => setRightOpen(true)}>
          ◀
        </button>
      </aside>
    );
  }
  return (
    <aside className="right-panel">
      <div className="rp-tabs">
        <button
          className={rightTab === "watchlist" ? "active" : ""}
          onClick={() => setRightTab("watchlist")}
        >
          {tx(t, "panel.watchlist", "Theo dõi")}
        </button>
        <button
          className={rightTab === "signals" ? "active" : ""}
          onClick={() => setRightTab("signals")}
        >
          {tx(t, "panel.signals", "Luồng tín hiệu")}
        </button>
        <button
          className={rightTab === "alerts" ? "active" : ""}
          onClick={() => setRightTab("alerts")}
        >
          {tx(t, "panel.alerts", "Cảnh báo")}
        </button>
        <button title="Thu gọn panel" onClick={() => setRightOpen(false)}>
          ▶
        </button>
      </div>
      <div className="rp-body">
        {rightTab === "watchlist" && (
          <div className="gp-watchlist">
            {WATCHLIST_SYMBOLS.map((sym) => {
              const tick = watchlist[sym];
              const state = sourceStates[sym];
              return (
                <div key={sym} className="gp-watch-row" title={state?.note ?? ""}>
                  <span className={`gp-dot gp-dot--${state?.light ?? "grey"}`} />
                  <span className="gp-watch-symbol">{sym}</span>
                  <span className="gp-watch-price">{tick ? formatPrice(tick.price) : "—"}</span>
                </div>
              );
            })}
          </div>
        )}
        {rightTab === "signals" &&
          (activeCell ? (
            <SignalsTable cell={activeCell} />
          ) : (
            <p>{tx(t, "chrome.noIndicators", "Chưa thêm chỉ báo")}</p>
          ))}
        {rightTab === "alerts" && <AlertsTab />}
      </div>
    </aside>
  );
}
