import { useEffect, useState } from "react";
import {
  AlertStateMachine,
  DEFAULT_COOLDOWN_BARS,
  DEFAULT_LEAD_TIME_SEC,
  DEFAULT_STABILITY_SEC,
  createPriceRule as createPresetPriceRule,
  createTrendMomentumRules,
  suggestSlTp,
  suggestSlTpForRule,
} from "@goldpulse/alerts";
import type { AlertChannel, AlertOperator, AlertRule, AlertSide } from "@goldpulse/alerts";
import type { IndicatorDef } from "@goldpulse/core";
import { computeIndicatorSeries, getDef } from "@goldpulse/indicators";
import {
  createTelegramCredentialStore,
  type CredentialStore,
} from "@goldpulse/providers/src/credentials.js";
import { getEngine } from "../engine/engine.js";
import { nextAlertRuleId, useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getCredentialStore } from "../credentials/tauriCredentialStore.js";
import { getLastCrosshairPrice } from "./chart-registry.js";

/**
 * Dialog tao canh bao GD4 (nhom D).
 * Quy uoc dia chi dieu kien theo evaluator cua nhom B
 * (packages/alerts/src/evaluator.ts):
 * - "price": gia tick moi nhat; "atr": ATR hien tai.
 * - "<defId>.<output>": gia tri chi bao, vd. "ema-cloud.fast",
 *   "ema-cloud.slow", "rsi.value", "atr.value", "macd.macd".
 * - Ve phai co the la so, chuoi so, hoac dia chi "<defId>.<output>".
 */

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

/**
 * HOTFIX #3 addendum — Telegram (01/12/2026): checkbox Telegram trong dialog
 * truoc day hardcode `checked={false} disabled` nen khong bao gio tick duoc,
 * du nguoi dung da nhap bot token + chatId o Cai dat.
 *
 * Dialog chi bat checkbox khi Telegram that su gui duoc: CA bot token VA
 * chatId deu co trong CredentialStore — cung dieu kien
 * createTelegramCredentialStore dung cho TelegramChannel cua engine
 * (packages/providers/src/credentials.ts), nen checkbox bat thi gui duoc,
 * khoa thi chac chan chua cau hinh. Loi doc store -> coi nhu chua cau hinh,
 * khong throw ra dialog.
 */
export async function checkTelegramConfigured(store: CredentialStore): Promise<boolean> {
  try {
    return (await createTelegramCredentialStore(store).getCredentials()) !== null;
  } catch {
    return false;
  }
}

/** Lua chon kenh gui cua 4 checkbox trong dialog (ke ca Telegram). */
export interface AlertChannelSelection {
  popup: boolean;
  sound: boolean;
  toast: boolean;
  telegram: boolean;
}

/**
 * Gom kenh gui tu lua chon checkbox — ham thuan de test duoc (vitest chay
 * node, khong render React). Thu tu co dinh popup/sound/toast/telegram.
 */
export function buildAlertChannels(sel: AlertChannelSelection): AlertChannel[] {
  const out: AlertChannel[] = [];
  if (sel.popup) out.push("popup");
  if (sel.sound) out.push("sound");
  if (sel.toast) out.push("toast");
  if (sel.telegram) out.push("telegram");
  return out;
}

export type AlertPreset = "trend-buy" | "trend-sell" | "price" | "custom";

export interface TrendRuleInput {
  symbol: string;
  timeframe: string;
  side: AlertSide;
  leadTimeSec: number;
  cooldownBars: number;
  channels: AlertChannel[];
}

/**
 * Preset "Xu huong + Dong luong" cua nhom A (4 dieu kien: EMA nhanh cat
 * EMA cham + SuperTrend + RSI cat MA + ADX > 20), ghi de id/kênh/lead/
 * cooldown theo lua chon cua nguoi dung trong dialog.
 */
export function buildTrendMomentumRule(input: TrendRuleInput): AlertRule {
  const preset = createTrendMomentumRules(input.symbol, input.timeframe).find(
    (r) => r.side === input.side,
  );
  if (!preset) throw new Error(`Khong co preset xu huong cho ${input.side}`);
  return {
    ...preset,
    id: nextAlertRuleId(),
    leadTimeSec: input.leadTimeSec,
    cooldownBars: input.cooldownBars,
    channels: [...input.channels],
  };
}

export interface PriceRuleInput extends TrendRuleInput {
  target: number;
}

/** Canh bao gia cua nhom A, ghi de id/kênh/lead/cooldown theo dialog. */
export function buildPriceRule(input: PriceRuleInput): AlertRule {
  const preset = createPresetPriceRule(
    input.symbol,
    input.timeframe,
    input.target,
    input.side === "BUY" ? "above" : "below",
  );
  return {
    ...preset,
    id: nextAlertRuleId(),
    leadTimeSec: input.leadTimeSec,
    cooldownBars: input.cooldownBars,
    channels: [...input.channels],
  };
}

export interface CustomRuleInput extends TrendRuleInput {
  left: string;
  op: AlertOperator;
  right: number;
}

/** Rule tuy chinh don gian: 1 dieu kien do nguoi dung chon. */
export function buildCustomRule(input: CustomRuleInput): AlertRule {
  return {
    id: nextAlertRuleId(),
    name: `Tùy chỉnh — ${input.symbol} ${input.timeframe}`,
    enabled: true,
    symbol: input.symbol,
    timeframe: input.timeframe,
    side: input.side,
    leadTimeSec: input.leadTimeSec,
    stabilitySec: DEFAULT_STABILITY_SEC,
    logic: "AND",
    conditions: [{ left: input.left, op: input.op, right: input.right }],
    channels: input.channels,
    cooldownBars: input.cooldownBars,
  };
}

/**
 * Mo dialog canh bao gia tai gia con tro (Alt+A / nut chuong o toolbar).
 * Gia con tro do ChartCell ghi qua setLastCrosshairPrice trong handler
 * crosshair cua chart chinh (tich hop GD4) — chua di chuot qua chart thi
 * dung gia tick moi nhat va dialog ghi ro nguon gia; chua co gia nao thi
 * mo dialog voi o gia trong.
 */
export function openPriceAlertDialog(): void {
  const s = useAppStore.getState();
  const cell = s.cells.find((c) => c.id === s.activeCellId) ?? s.cells[0];
  if (!cell) return;
  const cross = getLastCrosshairPrice(cell.id);
  if (cross !== undefined) {
    s.openAlertDialog({ preset: "price", price: cross, priceSource: "crosshair" });
    return;
  }
  const tick = s.watchlist[cell.symbol]?.price;
  if (tick !== undefined) {
    s.openAlertDialog({ preset: "price", price: tick, priceSource: "tick" });
    return;
  }
  s.openAlertDialog({ preset: "price", priceSource: "none" });
}

/** "M<n>" | "H1" | "H4" | "D1" -> so phut; khong nhan dang duoc thi 1. */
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

/**
 * ATR(14) hien tai tinh tu nen cua Hub (FR-17, dung chung ATR(14) cua
 * indicators nhu preset/backtest). Khong phu thuoc AlertEngine cua
 * ma/khung da co rule chua — dialog hien goi y duoc ngay ca khi tao
 * rule dau tien. Tra null khi chua du 15 nen hoac engine chua san sang.
 */
function currentAtr14(symbol: string, timeframeMinutes: number): number | null {
  try {
    const candles = getEngine().candles(symbol, timeframeMinutes);
    if (candles.length < 15) return null;
    const def = getDef("atr");
    if (!def) return null;
    const typedDef = def as unknown as IndicatorDef<Record<string, number | string>>;
    const points = computeIndicatorSeries(typedDef, { ...typedDef.defaults }, candles);
    const last = points[points.length - 1];
    const v = last?.values["value"];
    return typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

const CUSTOM_LEFTS: readonly { value: string; label: string }[] = [
  { value: "price", label: "Giá" },
  { value: "ema-cloud.fast", label: "EMA nhanh (ema-cloud.fast)" },
  { value: "ema-cloud.slow", label: "EMA chậm (ema-cloud.slow)" },
  { value: "rsi.value", label: "RSI (rsi.value)" },
  { value: "macd.macd", label: "MACD (macd.macd)" },
  { value: "atr.value", label: "ATR(14) (atr.value)" },
];

const CUSTOM_OPS: readonly AlertOperator[] = [">", "<", ">=", "<=", "crossAbove", "crossBelow"];

export function AlertDialog() {
  const t = useT();
  const {
    alertDialogOpen,
    alertDialogPrefill,
    closeAlertDialog,
    cells,
    activeCellId,
    watchlist,
    addAlertRule,
    setRightTab,
    setRightOpen,
    setNotice,
  } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];

  const [preset, setPreset] = useState<AlertPreset>("trend-buy");
  const [side, setSide] = useState<AlertSide>("BUY");
  const [targetPrice, setTargetPrice] = useState("");
  const [customLeft, setCustomLeft] = useState("rsi.value");
  const [customOp, setCustomOp] = useState<AlertOperator>(">");
  const [customRight, setCustomRight] = useState("50");
  const [leadTime, setLeadTime] = useState(String(DEFAULT_LEAD_TIME_SEC));
  const [cooldown, setCooldown] = useState(String(DEFAULT_COOLDOWN_BARS));
  const [chPopup, setChPopup] = useState(true);
  const [chSound, setChSound] = useState(true);
  const [chToast, setChToast] = useState(false);
  const [chTelegram, setChTelegram] = useState(false);
  /** true khi đã nhập đủ bot token + chatId (kiểm tra lại mỗi lần mở dialog). */
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nap lai form moi khi dialog mo (prefill tu Alt+A / nut chuong).
  useEffect(() => {
    if (!alertDialogOpen) return;
    const pre = alertDialogPrefill;
    const p: AlertPreset = pre?.preset ?? "trend-buy";
    setPreset(p);
    setSide(p === "trend-sell" ? "SELL" : "BUY");
    setTargetPrice(pre?.price !== undefined ? String(pre.price) : "");
    setCustomLeft("rsi.value");
    setCustomOp(">");
    setCustomRight("50");
    setLeadTime(String(DEFAULT_LEAD_TIME_SEC));
    setCooldown(String(DEFAULT_COOLDOWN_BARS));
    setChPopup(true);
    setChSound(true);
    setChToast(false);
    setChTelegram(false);
    setError(null);
    // Kiem tra lai Telegram moi lan mo dialog (nguoi dung co the vua nhap
    // key o Cai dat roi quay lai) — loi doc thi giu khoa nhu chua cau hinh.
    let cancelled = false;
    void checkTelegramConfigured(getCredentialStore()).then((ok) => {
      if (!cancelled) setTelegramConfigured(ok);
    });
    return () => {
      cancelled = true;
    };
  }, [alertDialogOpen, alertDialogPrefill]);

  if (!alertDialogOpen || !activeCell) return null;

  const requestedLead = Number(leadTime);
  const effectiveLead = new AlertStateMachine(activeCell.timeframe).effectiveLeadTimeSec(
    Number.isFinite(requestedLead) && requestedLead > 0 ? requestedLead : DEFAULT_LEAD_TIME_SEC,
  );
  const leadReduced = effectiveLead < (Number.isFinite(requestedLead) ? requestedLead : 0);

  // Goi y SL/TP theo ATR(14) — FR-17: preset xu huong lay he so tu
  // rule.riskHint (1,5/3,0); preset gia dung he so mac dinh. Gia vao:
  // preset xu huong = gia tick hien tai, preset gia = gia muc tieu.
  // Chi la goi y tham khao; chua co ATR thi hien ghi chu thay vi dua so.
  const atr14 =
    alertDialogOpen && activeCell
      ? currentAtr14(activeCell.symbol, timeframeToMinutes(activeCell.timeframe))
      : null;
  const tickPrice = activeCell ? watchlist[activeCell.symbol]?.price : undefined;
  let sltpEntry: number | undefined;
  let sltpRule: AlertRule | null = null;
  let sltpSide: AlertSide = side;
  if (preset === "trend-buy" || preset === "trend-sell") {
    const wantSide: AlertSide = preset === "trend-buy" ? "BUY" : "SELL";
    sltpRule =
      createTrendMomentumRules(activeCell.symbol, activeCell.timeframe).find(
        (r) => r.side === wantSide,
      ) ?? null;
    sltpEntry = tickPrice;
    sltpSide = wantSide;
  } else if (preset === "price") {
    const target = Number(targetPrice);
    if (Number.isFinite(target) && target > 0) {
      sltpEntry = target;
      sltpSide = side;
    }
  }
  const sltp =
    sltpEntry !== undefined
      ? sltpRule
        ? suggestSlTpForRule(sltpRule, sltpEntry, atr14)
        : suggestSlTp(sltpEntry, sltpSide, atr14)
      : null;
  const sltpNote: string | null =
    sltp !== null
      ? `SL ${sltp.stopLoss.toFixed(2)} • TP ${sltp.takeProfit.toFixed(2)} • ATR(14) ${sltp.atr.toFixed(2)} — ${tx(t, "alert.sltpRef", "chỉ tham khảo")}`
      : atr14 === null && (preset === "trend-buy" || preset === "trend-sell" || preset === "price")
        ? tx(t, "alert.sltpNoAtr", "Chưa đủ dữ liệu ATR(14) để gợi ý SL/TP.")
        : null;

  function collectChannels(): AlertChannel[] {
    return buildAlertChannels({
      popup: chPopup,
      sound: chSound,
      toast: chToast,
      telegram: chTelegram,
    });
  }

  function handleCreate(): void {
    if (!activeCell) return;
    const leadTimeSec =
      Number.isFinite(requestedLead) && requestedLead > 0
        ? Math.floor(requestedLead)
        : DEFAULT_LEAD_TIME_SEC;
    const cooldownBarsRaw = Number(cooldown);
    const cooldownBars =
      Number.isFinite(cooldownBarsRaw) && cooldownBarsRaw >= 0
        ? Math.floor(cooldownBarsRaw)
        : DEFAULT_COOLDOWN_BARS;
    const channels = collectChannels();
    if (channels.length === 0) {
      setError(tx(t, "alert.noChannel", "Chọn ít nhất một kênh gửi"));
      return;
    }
    const base = {
      symbol: activeCell.symbol,
      timeframe: activeCell.timeframe,
      leadTimeSec,
      cooldownBars,
      channels,
    };
    let rule: AlertRule | null = null;
    if (preset === "trend-buy" || preset === "trend-sell") {
      rule = buildTrendMomentumRule({ ...base, side: preset === "trend-buy" ? "BUY" : "SELL" });
    } else if (preset === "price") {
      const target = Number(targetPrice);
      if (!Number.isFinite(target) || target <= 0) {
        setError(tx(t, "alert.invalidPrice", "Nhập giá mục tiêu là số > 0"));
        return;
      }
      rule = buildPriceRule({ ...base, side, target });
    } else {
      const right = Number(customRight);
      if (!Number.isFinite(right)) {
        setError(tx(t, "alert.invalidPrice", "Nhập giá mục tiêu là số > 0"));
        return;
      }
      rule = buildCustomRule({ ...base, side, left: customLeft, op: customOp, right });
    }
    addAlertRule(rule);
    closeAlertDialog();
    setRightOpen(true);
    setRightTab("alerts");
    setNotice(
      `${tx(t, "alert.created", "Đã tạo cảnh báo")}: ${rule.symbol} ${rule.side} (${rule.timeframe})`,
    );
  }

  function handlePresetChange(p: AlertPreset): void {
    setPreset(p);
    if (p === "trend-buy") setSide("BUY");
    if (p === "trend-sell") setSide("SELL");
    setError(null);
  }

  const pre = alertDialogPrefill;
  const priceNoteKey =
    pre?.preset === "price"
      ? pre.priceSource === "crosshair"
        ? "alert.priceFromCrosshair"
        : pre.priceSource === "tick"
          ? "alert.priceFromTick"
          : "alert.priceMissing"
      : null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Tạo cảnh báo">
      <div className="modal gp-alert-dialog">
        <h2>{tx(t, "alert.dialogTitle", "Tạo cảnh báo")}</h2>
        <div className="gp-alert-row">
          <span>
            {tx(t, "alert.symbol", "Mã")}: <strong>{activeCell.symbol}</strong>
          </span>
          <span>
            {tx(t, "alert.timeframe", "Khung")}: <strong>{activeCell.timeframe}</strong>
          </span>
        </div>

        <label className="gp-alert-field">
          {tx(t, "alert.preset", "Mẫu cảnh báo")}
          <select
            value={preset}
            onChange={(e) => handlePresetChange(e.target.value as AlertPreset)}
          >
            <option value="trend-buy">
              {tx(t, "alert.presetTrendBuy", "Xu hướng + Động lượng — MUA")}
            </option>
            <option value="trend-sell">
              {tx(t, "alert.presetTrendSell", "Xu hướng + Động lượng — BÁN")}
            </option>
            <option value="price">{tx(t, "alert.presetPrice", "Cảnh báo giá")}</option>
            <option value="custom">{tx(t, "alert.presetCustom", "Tùy chỉnh")}</option>
          </select>
        </label>

        {(preset === "trend-buy" || preset === "trend-sell") && (
          <p className="gp-alert-note">
            EMA nhanh {preset === "trend-buy" ? ">" : "<"} EMA chậm + SuperTrend{" "}
            {preset === "trend-buy" ? "tăng" : "giảm"} + RSI cắt{" "}
            {preset === "trend-buy" ? "lên" : "xuống"} MA + ADX &gt; 20 —{" "}
            {tx(t, "alert.riskHint", "Gợi ý SL 1.5×ATR, TP 3×ATR — chỉ tham khảo")}
          </p>
        )}

        {(preset === "price" || preset === "custom") && (
          <div className="gp-alert-row">
            <label className="gp-alert-field">
              {tx(t, "alert.side", "Hướng")}
              <select value={side} onChange={(e) => setSide(e.target.value as AlertSide)}>
                <option value="BUY">{tx(t, "alert.buy", "MUA")}</option>
                <option value="SELL">{tx(t, "alert.sell", "BÁN")}</option>
              </select>
            </label>
            {preset === "price" ? (
              <label className="gp-alert-field">
                {tx(t, "alert.targetPrice", "Giá mục tiêu")}
                <input
                  type="number"
                  inputMode="decimal"
                  value={targetPrice}
                  onChange={(e) => setTargetPrice(e.target.value)}
                  placeholder="0.00"
                />
              </label>
            ) : (
              <>
                <label className="gp-alert-field">
                  {tx(t, "alert.conditionLeft", "Điều kiện")}
                  <select value={customLeft} onChange={(e) => setCustomLeft(e.target.value)}>
                    {CUSTOM_LEFTS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="gp-alert-field">
                  {tx(t, "alert.conditionOp", "So sánh")}
                  <select
                    value={customOp}
                    onChange={(e) => setCustomOp(e.target.value as AlertOperator)}
                  >
                    {CUSTOM_OPS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="gp-alert-field">
                  {tx(t, "alert.conditionRight", "Ngưỡng")}
                  <input
                    type="number"
                    inputMode="decimal"
                    value={customRight}
                    onChange={(e) => setCustomRight(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
        )}
        {sltpNote && <p className="gp-alert-note">{sltpNote}</p>}
        {priceNoteKey && (
          <p className="gp-alert-note">
            {tx(
              t,
              priceNoteKey,
              pre?.priceSource === "crosshair"
                ? "Giá từ vị trí con trỏ"
                : pre?.priceSource === "tick"
                  ? "Không lấy được giá con trỏ — dùng giá tick mới nhất"
                  : "Chưa có giá — nhập giá mục tiêu",
            )}
          </p>
        )}

        <div className="gp-alert-row">
          <label className="gp-alert-field">
            {tx(t, "alert.leadTime", "Báo trước (giây)")}
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={leadTime}
              onChange={(e) => setLeadTime(e.target.value)}
            />
          </label>
          <label className="gp-alert-field">
            {tx(t, "alert.cooldownBars", "Nghỉ sau mỗi lần báo (số nến)")}
            <input
              type="number"
              inputMode="numeric"
              min={0}
              value={cooldown}
              onChange={(e) => setCooldown(e.target.value)}
            />
          </label>
        </div>
        {leadReduced && (
          <p className="gp-alert-note">
            {tx(t, "alert.leadTimeAuto", "Khung ≤ M2: lead time tự giảm còn")} {effectiveLead}{" "}
            {tx(t, "alert.leadTimeAutoUnit", "giây (TC-07)")}
          </p>
        )}

        <fieldset className="gp-alert-channels">
          <legend>{tx(t, "alert.channels", "Kênh gửi")}</legend>
          <label>
            <input
              type="checkbox"
              checked={chPopup}
              onChange={(e) => setChPopup(e.target.checked)}
            />
            {tx(t, "alert.channelPopup", "Popup trong app")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={chSound}
              onChange={(e) => setChSound(e.target.checked)}
            />
            {tx(t, "alert.channelSound", "Âm thanh")}
          </label>
          <label>
            <input
              type="checkbox"
              checked={chToast}
              onChange={(e) => setChToast(e.target.checked)}
            />
            {tx(t, "alert.channelToast", "Thông báo Windows (toast)")}
          </label>
          <label className={telegramConfigured ? undefined : "gp-alert-disabled"}>
            <input
              type="checkbox"
              checked={chTelegram}
              disabled={!telegramConfigured}
              onChange={(e) => setChTelegram(e.target.checked)}
            />
            {telegramConfigured
              ? tx(t, "alert.channelTelegram", "Telegram")
              : tx(t, "alert.telegramOff", "Chưa cấu hình Telegram — nhập ở Cài đặt")}
          </label>
        </fieldset>

        {error && <p className="gp-alert-error">{error}</p>}
        <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
        <div className="gp-alert-actions">
          <button onClick={handleCreate}>{tx(t, "alert.create", "Tạo cảnh báo")}</button>
          <button onClick={closeAlertDialog}>{tx(t, "alert.cancelBtn", "Hủy")}</button>
        </div>
      </div>
    </div>
  );
}
