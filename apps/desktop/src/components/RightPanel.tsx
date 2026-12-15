import { useEffect, useMemo, useRef, useState } from "react";
import { useAppStore, countRunningAlerts, nextAlertRuleId } from "../store.js";
import type { ChartCellState } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import { BacktestPanel } from "./BacktestPanel.js";
import { OrdersTab } from "./OrdersTab.js";
import { JournalTab } from "./JournalTab.js";
import { DecisionPanel } from "./DecisionPanel.js";
import { ScannerPanel } from "./ScannerPanel.js";
import { createIndicatorEngine, getDef, getIndicator } from "@goldpulse/indicators";
import type { IndicatorEngine } from "@goldpulse/indicators";
import type { IndicatorDef } from "@goldpulse/core";
import type { AlertLogEntry, AlertRule, AlertState } from "@goldpulse/alerts";
import {
  createDefaultRulePreset,
  rulePresetFileName,
  serializeRulePreset,
  tryParseRulePreset,
  type RulePreset,
} from "@goldpulse/alerts";
import { pickJsonFile, saveJsonFile } from "../json-file.js";
import { deleteRulePreset, loadRulePresets, saveRulePreset } from "../rule-presets.js";
import {
  computeAlertStats,
  UNKNOWN_GROUP,
  draftRuleEdit,
  planPresetApply,
} from "@goldpulse/alerts";
import { checkTelegramConfigured } from "./AlertDialog.js";
import { directionLabel } from "./alert-direction.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";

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

/**
 * Hotfix #4 (01/12/2026) — key i18n cho ghi chu Telegram o tab Canh bao
 * theo trang thai cau hinh that (doc tu CredentialStore qua
 * checkTelegramConfigured, nhu AlertDialog): da cau hinh thi hien
 * "Telegram: da cau hinh", chua thi hien cau nhac nhap. Ham thuan de
 * test duoc (vitest chay node, khong render React).
 */
export function telegramNoteKey(configured: boolean): string {
  return configured ? "alert.telegramOn" : "alert.telegramOff";
}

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
 * may trang thai do engine cap nhat) + nhat ky kich hoat. Ghi chu Telegram
 * o cuoi tab theo trang thai cau hinh that (hotfix #4): doc
 * CredentialStore moi lan mo tab, da cau hinh thi bao "da cau hinh".
 */
function AlertsTab() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const {
    rules,
    alertStates,
    activeAlerts,
    alertLog,
    setAlertRuleEnabled,
    removeAlertRule,
    soundEnabled,
    setSoundEnabled,
    cells,
    activeCellId,
    addAlertRule,
    openAlertDialog,
    setNotice,
  } = useAppStore();
  const running = countRunningAlerts({ rules, alertStates });
  const [presets, setPresets] = useState<RulePreset[]>(() => loadRulePresets());
  const [presetName, setPresetName] = useState("");
  // Hotfix #4: trang thai Telegram that (bot token + chatId trong store).
  // AlertsTab unmount khi doi tab nen effect chay lai moi lan mo tab.
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void checkTelegramConfigured(getCredentialStore()).then((ok) => {
      if (!cancelled) setTelegramConfigured(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];
  // Preset mẫu mặc định theo mã/khung của cell đang active (FR-11).
  const defaultPreset = createDefaultRulePreset(
    activeCell?.symbol ?? "XAUUSD",
    activeCell?.timeframe ?? "M9",
  );

  /**
   * Ap dung preset: chi them rule moi that su. Rule trung noi dung voi
   * rule da co thi bo qua (hotfix #4 — ap preset 2 lan khong tao the
   * trung); rule trung id nhung khac noi dung thi cap id moi.
   */
  function handleApplyPreset(preset: RulePreset): void {
    const plan = planPresetApply(rules, preset.rules, nextAlertRuleId);
    for (const rule of plan.toAdd) addAlertRule(rule);
    const details: string[] = [];
    if (plan.renamed > 0) {
      details.push(`${plan.renamed} ${tx(t, "preset.renamed", "đổi id tránh trùng")}`);
    }
    if (plan.skipped > 0) {
      details.push(`${plan.skipped} ${tx(t, "preset.skipped", "trùng nội dung đã bỏ qua")}`);
    }
    setNotice(
      `${tx(t, "preset.applied", "Đã áp dụng preset")} "${preset.name}" — ${plan.toAdd.length} ${tx(t, "preset.rules", "quy tắc")}${details.length > 0 ? ` (${details.join(", ")})` : ""}`,
    );
  }

  /** Lưu toàn bộ rule đang có thành preset mới (đặt tên qua ô nhập). */
  function handleSaveCurrentPreset(): void {
    const name = presetName.trim();
    if (!name) {
      setNotice(tx(t, "preset.nameRequired", "Nhập tên preset trước khi lưu"));
      return;
    }
    if (rules.length === 0) {
      setNotice(tx(t, "preset.emptyRules", "Chưa có cảnh báo nào để lưu thành preset"));
      return;
    }
    const ok = saveRulePreset({ name, createdAt: new Date().toISOString(), rules });
    if (!ok) {
      setNotice(
        tx(t, "preset.saveFailed", "Không lưu được preset — bộ nhớ trình duyệt không ghi được"),
      );
      return;
    }
    setPresets(loadRulePresets());
    setPresetName("");
    setNotice(`${tx(t, "preset.saved", "Đã lưu preset")} "${name}"`);
  }

  async function handleExportPreset(preset: RulePreset): Promise<void> {
    try {
      const path = await saveJsonFile(rulePresetFileName(preset), serializeRulePreset(preset));
      setNotice(`${tx(t, "preset.exported", "Đã xuất preset")}: ${path}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleImportPreset(): Promise<void> {
    let text: string | null;
    try {
      text = await pickJsonFile();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
      return;
    }
    if (text === null) return; // người dùng hủy chọn file
    const res = tryParseRulePreset(text);
    if (!res.ok) {
      setNotice(res.error);
      return;
    }
    if (!saveRulePreset(res.preset)) {
      setNotice(
        tx(t, "preset.saveFailed", "Không lưu được preset — bộ nhớ trình duyệt không ghi được"),
      );
      return;
    }
    setPresets(loadRulePresets());
    setNotice(`${tx(t, "preset.imported", "Đã nhập preset")} "${res.preset.name}"`);
  }

  function handleDeletePreset(name: string): void {
    if (deleteRulePreset(name)) {
      setPresets(loadRulePresets());
      setNotice(`${tx(t, "preset.deleted", "Đã xóa preset")} "${name}"`);
    }
  }

  const allPresets = [defaultPreset, ...presets];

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
      {/* V11-4a §2.2: dong giai thich co dinh cua R5 — dat 1 lan o dau
          tab Canh bao (va 1 lan trong AlertDialog), khong lap trong
          tung thong bao. Dung lai key decision.conditionExplain. */}
      <p className="gp-alert-note">
        {tx(
          t,
          "decision.conditionExplain",
          "Đây là cảnh báo theo quy tắc bạn tự dựng. Nó không phải thiết lập MUA/BÁN đạt chuẩn, không có điểm số và không có kế hoạch giao dịch kèm theo.",
        )}
      </p>

      <div className="gp-alert-section">{tx(t, "preset.title", "Preset chiến lược")}</div>
      <div className="gp-preset-row">
        <input
          className="gp-preset-input"
          aria-label={tx(t, "preset.saveNamePlaceholder", "Tên preset…")}
          placeholder={tx(t, "preset.saveNamePlaceholder", "Tên preset…")}
          value={presetName}
          onChange={(e) => setPresetName(e.target.value)}
        />
        <button onClick={handleSaveCurrentPreset}>
          {tx(t, "preset.saveCurrent", "Lưu cảnh báo hiện tại")}
        </button>
        <button onClick={() => void handleImportPreset()}>
          {tx(t, "preset.import", "Nhập preset (.json)")}
        </button>
      </div>
      {allPresets.map((preset, idx) => (
        <div key={`${idx}-${preset.name}`} className="gp-preset-row">
          <span className="gp-preset-name" title={preset.description ?? preset.name}>
            {preset.name}{" "}
            <span className="gp-preset-meta">
              ({preset.rules.length} {tx(t, "preset.rules", "quy tắc")}
              {idx === 0 ? ` — ${tx(t, "preset.builtin", "Mẫu có sẵn")}` : ""})
            </span>
          </span>
          <button onClick={() => handleApplyPreset(preset)}>
            {tx(t, "preset.apply", "Áp dụng")}
          </button>
          <button onClick={() => handleExportPreset(preset)}>
            {tx(t, "preset.export", "Xuất (.json)")}
          </button>
          {idx > 0 && (
            <button
              title={tx(t, "preset.delete", "Xóa preset")}
              onClick={() => handleDeletePreset(preset.name)}
            >
              ×
            </button>
          )}
        </div>
      ))}

      <div className="gp-alert-section">{tx(t, "alert.allRules", "Tất cả cảnh báo")}</div>
      {rules.length === 0 && (
        <p>{tx(t, "alert.emptyRules", "Chưa có cảnh báo nào — bấm chuông để tạo.")}</p>
      )}
      {rules.map((rule) => {
        const enabled = rule.enabled;
        const st = alertStates[rule.id];
        const active = activeAlerts.find((a) => a.ruleId === rule.id);
        // B39: chi hien nut "Sua" khi quy tac sua duoc trong dialog
        // (draftRuleEdit tra ban nhap); dang khac thi khong hien.
        const editDraft = draftRuleEdit(rule);
        return (
          <div key={rule.id} className="gp-alert-row-card">
            <div className="gp-alert-rule-line">
              <span
                className={`gp-dot gp-dot--${st === "ARMED" || st === "PRE_ALERT" ? "green" : "grey"}`}
              />
              <strong>
                {/* V11-4a (D-51): the rule dung tu huong Tang/Giam (vi) /
                    Up/Down (en), khong dung BUY/SELL tho. */}
                {rule.symbol} {directionLabel(rule.side, language)}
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
              {/* V11-4a §3.2 (F2): LUON render nut "Sua"; rule khong sua
                  duoc trong dialog thi nut disabled + tooltip giai thich
                  (thay vi an nut nhu truoc — nguoi dung khong biet vi sao
                  khong sua duoc). */}
              <button
                disabled={editDraft === null}
                title={
                  editDraft === null
                    ? tx(
                        t,
                        "alert.editDisabledHint",
                        "Quy tắc này không sửa được trong dialog — hãy xóa rồi tạo lại.",
                      )
                    : undefined
                }
                onClick={() => {
                  if (editDraft) openAlertDialog({ preset: editDraft.preset, editRule: rule });
                }}
              >
                {tx(t, "alert.editRule", "Sửa")}
              </button>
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
        const logSymbol = entry.symbol ?? rule?.symbol ?? "";
        const logSide = entry.side ?? rule?.side;
        return (
          <div key={entry.id} className="gp-alert-log-row">
            <span>{ALERT_TIME.format(new Date(entry.firedAt))}</span>
            <span>
              {/* V11-4a (D-51): nhat ky dung tu huong Tang/Giam (vi) /
                  Up/Down (en) nhu the rule. */}
              {logSymbol} {logSide !== undefined ? directionLabel(logSide, language) : ""}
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
      <div className="gp-alert-section">{tx(t, "alert.stats", "Thống kê cảnh báo")}</div>
      <AlertStatsView entries={alertLog} rules={rules} />
      <p className="gp-alert-note">
        {tx(
          t,
          telegramNoteKey(telegramConfigured),
          telegramConfigured
            ? "Telegram: đã cấu hình"
            : "Chưa cấu hình Telegram — nhập ở Cài đặt (GĐ5)",
        )}
      </p>
      <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
    </div>
  );
}

/**
 * Thong ke canh bao GD5, FR-16 (nhom A): so lieu tinh that tu alertLog
 * qua computeAlertStats (packages/alerts/src/stats.ts) — chi hien so
 * da tinh, khong bia so. % dung huong sau N nen KHONG co o day
 * (can du lieu nen — thuoc backtest, xem ADR-0017).
 */
function AlertStatsView({ entries, rules }: { entries: AlertLogEntry[]; rules: AlertRule[] }) {
  const t = useT();
  const stats = useMemo(() => computeAlertStats(entries, rules), [entries, rules]);
  const fmtRate = (r: number | null): string => (r === null ? "—" : `${r}%`);
  const fmtGroup = (g: string): string =>
    g === UNKNOWN_GROUP ? tx(t, "alert.statsUnknown", "Không rõ") : g;
  const channelLabel = (ch: string): string =>
    tx(t, `alert.channel${ch[0]?.toUpperCase() ?? ""}${ch.slice(1)}`, ch);

  if (stats.total === 0) {
    return (
      <p>
        {tx(
          t,
          "alert.statsEmpty",
          "Chưa có dữ liệu thống kê — chưa có cảnh báo nào được kích hoạt.",
        )}
      </p>
    );
  }
  return (
    <div className="gp-stats">
      <div className="gp-stats-summary">
        <span>
          {tx(t, "alert.statsTotal", "Tổng tín hiệu")}: <strong>{stats.total}</strong>
        </span>
        <span>
          {tx(t, "alert.stagePre", "Sớm")}: <strong>{stats.byStage.pre}</strong>
        </span>
        <span>
          {tx(t, "alert.stageConfirm", "Xác nhận")}: <strong>{stats.byStage.confirmed}</strong>
        </span>
        <span>
          {tx(t, "alert.stageCancel", "Hủy")}: <strong>{stats.byStage.cancelled}</strong>
        </span>
        <span>
          {tx(t, "alert.statsCancelRate", "% hủy")}: <strong>{fmtRate(stats.cancelRate)}</strong>
        </span>
        <span>
          {tx(t, "alert.statsConfirmRate", "% xác nhận")}:{" "}
          <strong>{fmtRate(stats.confirmRate)}</strong>
        </span>
      </div>

      <div className="gp-alert-section">{tx(t, "alert.statsByRule", "Theo quy tắc")}</div>
      <table className="gp-stats-table">
        <thead>
          <tr>
            <th>{tx(t, "alert.statsRule", "Quy tắc")}</th>
            <th>{tx(t, "alert.statsTotalCol", "Tổng")}</th>
            <th>{tx(t, "alert.stagePre", "Sớm")}</th>
            <th>{tx(t, "alert.stageConfirm", "Xác nhận")}</th>
            <th>{tx(t, "alert.stageCancel", "Hủy")}</th>
            <th>{tx(t, "alert.statsCancelRate", "% hủy")}</th>
            <th>{tx(t, "alert.statsConfirmRate", "% xác nhận")}</th>
          </tr>
        </thead>
        <tbody>
          {stats.byRule.map((r) => (
            <tr key={r.ruleId}>
              <td>{r.ruleName}</td>
              <td>{r.total}</td>
              <td>{r.pre}</td>
              <td>{r.confirmed}</td>
              <td>{r.cancelled}</td>
              <td>{fmtRate(r.cancelRate)}</td>
              <td>{fmtRate(r.confirmRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="gp-alert-section">{tx(t, "alert.statsByChannel", "Theo kênh")}</div>
      <table className="gp-stats-table">
        <thead>
          <tr>
            <th>{tx(t, "alert.statsChannel", "Kênh")}</th>
            <th>{tx(t, "alert.statsAttempted", "Đã thử gửi")}</th>
            <th>{tx(t, "alert.statsDelivered", "Đã gửi")}</th>
            <th>{tx(t, "alert.statsDeliveryRate", "Tỷ lệ gửi")}</th>
          </tr>
        </thead>
        <tbody>
          {stats.byChannel.map((c) => (
            <tr key={c.channel}>
              <td>{channelLabel(c.channel)}</td>
              <td>{c.attempted}</td>
              <td>{c.delivered}</td>
              <td>{fmtRate(c.deliveryRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="gp-alert-section">{tx(t, "alert.statsBySymbol", "Theo mã")}</div>
      <table className="gp-stats-table">
        <thead>
          <tr>
            <th>{tx(t, "alert.statsSymbol", "Mã")}</th>
            <th>{tx(t, "alert.statsTotalCol", "Tổng")}</th>
            <th>{tx(t, "alert.stagePre", "Sớm")}</th>
            <th>{tx(t, "alert.stageConfirm", "Xác nhận")}</th>
            <th>{tx(t, "alert.stageCancel", "Hủy")}</th>
          </tr>
        </thead>
        <tbody>
          {stats.bySymbol.map((s) => (
            <tr key={s.symbol}>
              <td>{fmtGroup(s.symbol)}</td>
              <td>{s.total}</td>
              <td>{s.pre}</td>
              <td>{s.confirmed}</td>
              <td>{s.cancelled}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="gp-alert-section">{tx(t, "alert.statsByTimeframe", "Theo khung")}</div>
      <table className="gp-stats-table">
        <thead>
          <tr>
            <th>{tx(t, "alert.statsTimeframe", "Khung")}</th>
            <th>{tx(t, "alert.statsTotalCol", "Tổng")}</th>
            <th>{tx(t, "alert.stagePre", "Sớm")}</th>
            <th>{tx(t, "alert.stageConfirm", "Xác nhận")}</th>
            <th>{tx(t, "alert.stageCancel", "Hủy")}</th>
          </tr>
        </thead>
        <tbody>
          {stats.byTimeframe.map((s) => (
            <tr key={s.timeframe}>
              <td>{fmtGroup(s.timeframe)}</td>
              <td>{s.total}</td>
              <td>{s.pre}</td>
              <td>{s.confirmed}</td>
              <td>{s.cancelled}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="gp-alert-note">
        {tx(
          t,
          "alert.statsDirectionNote",
          "% đúng hướng sau N nến chưa tính ở đây — cần dữ liệu nến, xem Backtest (GĐ5).",
        )}
      </p>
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
          {tx(t, "panel.decision", "Quyết định")}
        </button>
        <button
          className={rightTab === "alerts" ? "active" : ""}
          onClick={() => setRightTab("alerts")}
        >
          {tx(t, "panel.alerts", "Cảnh báo")}
        </button>
        <button
          className={rightTab === "backtest" ? "active" : ""}
          onClick={() => setRightTab("backtest")}
        >
          {tx(t, "panel.backtest", "Backtest")}
        </button>
        <button
          className={rightTab === "orders" ? "active" : ""}
          onClick={() => setRightTab("orders")}
        >
          {tx(t, "panel.orders", "Lệnh")}
        </button>
        <button
          className={rightTab === "journal" ? "active" : ""}
          onClick={() => setRightTab("journal")}
        >
          {tx(t, "panel.journal", "Nhật ký")}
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
                  {/* V11-3b (spec §2.3): nhan nguon theo tung ma. */}
                  <span className="gp-watch-source">
                    {state?.source === "demo" ? "DEMO" : state?.source === "live" ? "LIVE" : "—"}
                  </span>
                  <span className="gp-watch-price">{tick ? formatPrice(tick.price) : "—"}</span>
                </div>
              );
            })}
          </div>
        )}
        {rightTab === "signals" &&
          (activeCell ? (
            <>
              {/* V11-3 §4.1: Decision Panel la muc tren cung cua tab (khong them tab thu 7); duoi la SignalsTable hien co. */}
              <DecisionPanel symbol={activeCell.symbol} />
              {/* V11-5 §10.2: ScannerPanel duoi Decision Panel trong tab Quyet dinh (khong them tab thu 7). */}
              <ScannerPanel />
              <SignalsTable cell={activeCell} />
            </>
          ) : (
            <p>{tx(t, "chrome.noIndicators", "Chưa thêm chỉ báo")}</p>
          ))}
        {rightTab === "alerts" && <AlertsTab />}
        {rightTab === "backtest" && <BacktestPanel />}
        {rightTab === "orders" && <OrdersTab />}
        {rightTab === "journal" && <JournalTab />}
      </div>
    </aside>
  );
}
