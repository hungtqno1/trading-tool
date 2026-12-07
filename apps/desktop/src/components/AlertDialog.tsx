import { useEffect, useState } from "react";
import {
  AlertStateMachine,
  DEFAULT_ADX_THRESHOLD,
  DEFAULT_COOLDOWN_BARS,
  DEFAULT_LEAD_TIME_SEC,
  DEFAULT_PRE_MODE,
  DEFAULT_STABILITY_SEC,
  EDITABLE_CUSTOM_LEFTS,
  createPriceRule as createPresetPriceRule,
  createTrendMomentumRules,
  draftRuleEdit,
  isValidAdxThreshold,
  normalizeAdxThreshold,
  suggestSlTp,
  suggestSlTpForRule,
} from "@goldpulse/alerts";
import type { AlertChannel, AlertOperator, AlertRule, AlertSide, PreMode } from "@goldpulse/alerts";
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
 * V11-4a §1.5: dong cat lead — tx() khong co tham so nen chuoi i18n
 * dung placeholder {tf}/{eff} roi thay so vao (theo mau ghep so cua
 * codebase). Vi: "Khung {tf} chỉ báo trước tối đa {eff} giây";
 * en: "Timeframe {tf} alerts at most {eff} seconds in advance".
 */
export function leadTimeCappedText(t: (key: string) => string, tf: string, effSec: number): string {
  return tx(t, "alert.leadTimeCapped", `Khung {tf} chỉ báo trước tối đa {eff} giây`)
    .replace("{tf}", tf)
    .replace("{eff}", String(effSec));
}

/**
 * V11-4a R5 fix: nhan window dong theo eff — tx() khong co tham so nen
 * chuoi i18n dung placeholder {eff} roi thay so vao (theo mau
 * leadTimeCappedText). Vi: "Trong cửa sổ {eff} giây";
 * en: "In the {eff}-second window". eff la effectiveLead dialog da
 * tinh live (min(lead yeu cau, khung/2)).
 */
export function preModeWindowText(t: (key: string) => string, effSec: number): string {
  return tx(t, "alert.preModeWindow", "Trong cửa sổ {eff} giây").replace("{eff}", String(effSec));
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
  /** B39: nguong ADX (mac dinh 20) — dialog cho doi luc tao rule xu huong. */
  adxThreshold?: number;
  /** V11-4a: che do bao som PRE (mac dinh "window"). */
  preMode?: PreMode;
}

/**
 * Preset "Xu huong + Dong luong" cua nhom A (4 dieu kien: EMA nhanh cat
 * EMA cham + SuperTrend + RSI cat MA + ADX > nguong), ghi de id/kênh/lead/
 * cooldown theo lua chon cua nguoi dung trong dialog.
 */
export function buildTrendMomentumRule(input: TrendRuleInput): AlertRule {
  const preset = createTrendMomentumRules(
    input.symbol,
    input.timeframe,
    normalizeAdxThreshold(input.adxThreshold),
  ).find((r) => r.side === input.side);
  if (!preset) throw new Error(`Khong co preset xu huong cho ${input.side}`);
  return {
    ...preset,
    id: nextAlertRuleId(),
    leadTimeSec: input.leadTimeSec,
    cooldownBars: input.cooldownBars,
    channels: [...input.channels],
    preMode: input.preMode ?? DEFAULT_PRE_MODE,
  };
}

/**
 * B39: ghep patch sua quy tac tu rule vua build o dialog — chi lay cac
 * truong dialog duoc sua (ten/huong/dieu kien/lead/cooldown/kenh/preMode).
 * id, ma, khung, trang thai bat/tat, riskHint, proximity/projected giu
 * nguyen theo quy tac cu (updateAlertRule merge patch len rule cu,
 * luon giu id).
 */
export function editRulePatch(built: AlertRule): Partial<AlertRule> {
  return {
    name: built.name,
    side: built.side,
    conditions: built.conditions,
    leadTimeSec: built.leadTimeSec,
    cooldownBars: built.cooldownBars,
    channels: [...built.channels],
    // V11-4a: che do bao som cung sua duoc (rule cu thieu field thi
    // validateRule dien mac dinh "window" khi luu).
    preMode: built.preMode ?? DEFAULT_PRE_MODE,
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
    preMode: input.preMode ?? DEFAULT_PRE_MODE,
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
    preMode: input.preMode ?? DEFAULT_PRE_MODE,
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

/** Nhan tieng Viet cho ve trai tuy chinh (gia tri lay tu EDITABLE_CUSTOM_LEFTS). */
const CUSTOM_LEFT_LABELS: Record<string, string> = {
  price: "Giá",
  "ema-cloud.fast": "EMA nhanh (ema-cloud.fast)",
  "ema-cloud.slow": "EMA chậm (ema-cloud.slow)",
  "rsi.value": "RSI (rsi.value)",
  "macd.macd": "MACD (macd.macd)",
  "atr.value": "ATR(14) (atr.value)",
};

const CUSTOM_LEFTS: readonly { value: string; label: string }[] = EDITABLE_CUSTOM_LEFTS.map(
  (value) => ({
    value,
    label: CUSTOM_LEFT_LABELS[value] ?? value,
  }),
);

const CUSTOM_OPS: readonly AlertOperator[] = [">", "<", ">=", "<=", "crossAbove", "crossBelow"];

/** Xuat de test khoa: danh sach tuy chinh cua dialog phai khop package. */
export { CUSTOM_LEFTS, CUSTOM_OPS };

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
    updateAlertRule,
    setRightTab,
    setRightOpen,
    setNotice,
  } = useAppStore();
  const activeCell = cells.find((c) => c.id === activeCellId) ?? cells[0];

  // B39: che do sua — quy tac dang sua (neu prefill mang editRule va
  // rule do sua duoc). Ma/khung lay tu quy tac cu, khong lay tu cell
  // dang mo (rule co the thuoc ma/khung khac).
  const pre = alertDialogPrefill;
  const editDraft = pre?.editRule ? draftRuleEdit(pre.editRule) : null;
  const editing = editDraft && pre?.editRule ? pre.editRule : null;
  const editSymbol = editing?.symbol ?? activeCell?.symbol ?? "";
  const editTimeframe = editing?.timeframe ?? activeCell?.timeframe ?? "";

  const [preset, setPreset] = useState<AlertPreset>("trend-buy");
  const [side, setSide] = useState<AlertSide>("BUY");
  const [targetPrice, setTargetPrice] = useState("");
  /** B39: nguong ADX nhap o dialog (mau xu huong), mac dinh 20. */
  const [adxInput, setAdxInput] = useState(String(DEFAULT_ADX_THRESHOLD));
  const [customLeft, setCustomLeft] = useState("rsi.value");
  const [customOp, setCustomOp] = useState<AlertOperator>(">");
  const [customRight, setCustomRight] = useState("50");
  const [leadTime, setLeadTime] = useState(String(DEFAULT_LEAD_TIME_SEC));
  const [cooldown, setCooldown] = useState(String(DEFAULT_COOLDOWN_BARS));
  /** V11-4a: che do bao som PRE (mac dinh "window" — trong cua so). */
  const [preMode, setPreMode] = useState<PreMode>(DEFAULT_PRE_MODE);
  const [chPopup, setChPopup] = useState(true);
  const [chSound, setChSound] = useState(true);
  const [chToast, setChToast] = useState(false);
  const [chTelegram, setChTelegram] = useState(false);
  /** true khi đã nhập đủ bot token + chatId (kiểm tra lại mỗi lần mở dialog). */
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Nap lai form moi khi dialog mo (prefill tu Alt+A / nut chuong).
  // B39: che do sua dien san tu ban nhap cua quy tac cu (draftRuleEdit);
  // khong sua duoc thi roi ve gia tri mac dinh nhu tao moi.
  useEffect(() => {
    if (!alertDialogOpen) return;
    const prefill = alertDialogPrefill;
    const draft = prefill?.editRule ? draftRuleEdit(prefill.editRule) : null;
    if (draft) {
      setPreset(draft.preset);
      setSide(draft.side);
      setTargetPrice(draft.targetPrice !== undefined ? String(draft.targetPrice) : "");
      setAdxInput(
        draft.adxThreshold !== undefined
          ? String(draft.adxThreshold)
          : String(DEFAULT_ADX_THRESHOLD),
      );
      setCustomLeft(draft.customLeft ?? "rsi.value");
      setCustomOp(draft.customOp ?? ">");
      setCustomRight(draft.customRight !== undefined ? String(draft.customRight) : "50");
      setLeadTime(String(draft.leadTimeSec));
      setCooldown(String(draft.cooldownBars));
      // V11-4a: che do bao som dien san tu quy tac cu (rule cu thieu
      // field thi ve "window" — validateRule dien mac dinh khi luu).
      setPreMode(prefill?.editRule?.preMode ?? DEFAULT_PRE_MODE);
      setChPopup(draft.channels.includes("popup"));
      setChSound(draft.channels.includes("sound"));
      setChToast(draft.channels.includes("toast"));
      setChTelegram(draft.channels.includes("telegram"));
    } else {
      const p: AlertPreset = prefill?.preset ?? "trend-buy";
      setPreset(p);
      setSide(p === "trend-sell" ? "SELL" : "BUY");
      setTargetPrice(prefill?.price !== undefined ? String(prefill.price) : "");
      setAdxInput(String(DEFAULT_ADX_THRESHOLD));
      setCustomLeft("rsi.value");
      setCustomOp(">");
      setCustomRight("50");
      setLeadTime(String(DEFAULT_LEAD_TIME_SEC));
      setCooldown(String(DEFAULT_COOLDOWN_BARS));
      setPreMode(DEFAULT_PRE_MODE);
      setChPopup(true);
      setChSound(true);
      setChToast(false);
      setChTelegram(false);
    }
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
  const effectiveLead = new AlertStateMachine(editTimeframe).effectiveLeadTimeSec(
    Number.isFinite(requestedLead) && requestedLead > 0 ? requestedLead : DEFAULT_LEAD_TIME_SEC,
  );
  const leadReduced = effectiveLead < (Number.isFinite(requestedLead) ? requestedLead : 0);

  // B39: nguong ADX dang hien trong o nhap (hop le thi dung so do,
  // khong hop le thi hien 20) — ghi chu + goi y SL/TP dung so nay.
  const adxNum = Number(adxInput);
  const adxDisplay = Number.isFinite(adxNum) && adxNum > 0 ? adxNum : DEFAULT_ADX_THRESHOLD;

  // Goi y SL/TP theo ATR(14) — FR-17: preset xu huong lay he so tu
  // rule.riskHint (1,5/3,0); preset gia dung he so mac dinh. Gia vao:
  // preset xu huong = gia tick hien tai, preset gia = gia muc tieu.
  // Chi la goi y tham khao; chua co ATR thi hien ghi chu thay vi dua so.
  const atr14 =
    alertDialogOpen && activeCell
      ? currentAtr14(editSymbol, timeframeToMinutes(editTimeframe))
      : null;
  const tickPrice = activeCell ? watchlist[editSymbol]?.price : undefined;
  let sltpEntry: number | undefined;
  let sltpRule: AlertRule | null = null;
  let sltpSide: AlertSide = side;
  if (preset === "trend-buy" || preset === "trend-sell") {
    const wantSide: AlertSide = preset === "trend-buy" ? "BUY" : "SELL";
    sltpRule =
      createTrendMomentumRules(editSymbol, editTimeframe, adxDisplay).find(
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
      symbol: editSymbol,
      timeframe: editTimeframe,
      leadTimeSec,
      cooldownBars,
      channels,
      preMode,
    };
    let rule: AlertRule | null = null;
    if (preset === "trend-buy" || preset === "trend-sell") {
      // B39 + R5: ngưỡng ADX chỉ nhận 1–100 (ADX chạy 0–100); nhập sai
      // thì báo lỗi, không lặng lẽ về 20, không tạo quy tắc "chết".
      if (!isValidAdxThreshold(adxNum)) {
        setError(tx(t, "alert.invalidAdx", "Nhập ngưỡng ADX từ 1 đến 100"));
        return;
      }
      rule = buildTrendMomentumRule({
        ...base,
        side: preset === "trend-buy" ? "BUY" : "SELL",
        adxThreshold: adxNum,
      });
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
    // B39: che do sua — ghi de cac truong dialog len quy tac cu, id giu
    // nguyen (updateAlertRule luon giu id); trang thai bat/tat, nhat ky
    // va trang thai may cua quy tac khong doi.
    if (editing) {
      updateAlertRule(editing.id, editRulePatch(rule));
      closeAlertDialog();
      setRightOpen(true);
      setRightTab("alerts");
      // V11-4a (D-51): thong bao sau luu dung TEN rule, bo token huong
      // (ten preset moi da mang "Tăng"/"Giảm" phan biet huong).
      setNotice(
        `${tx(t, "alert.updated", "Đã sửa cảnh báo")}: ${rule.name} (${rule.symbol}, ${rule.timeframe})`,
      );
      return;
    }
    addAlertRule(rule);
    closeAlertDialog();
    setRightOpen(true);
    setRightTab("alerts");
    setNotice(
      `${tx(t, "alert.created", "Đã tạo cảnh báo")}: ${rule.name} (${rule.symbol}, ${rule.timeframe})`,
    );
  }

  function handlePresetChange(p: AlertPreset): void {
    setPreset(p);
    if (p === "trend-buy") setSide("BUY");
    if (p === "trend-sell") setSide("SELL");
    setError(null);
  }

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
        <h2>
          {editing
            ? tx(t, "alert.editTitle", "Sửa cảnh báo")
            : tx(t, "alert.dialogTitle", "Tạo cảnh báo")}
        </h2>
        <div className="gp-alert-body">
          {/* V11-4a §2.2: dong giai thich co dinh cua R5 — dat 1 lan o day
            (va 1 lan o dau tab Canh bao), khong lap trong tung thong bao.
            Dung lai key decision.conditionExplain (dung cau chu R5). */}
          <p className="gp-alert-note">
            {tx(
              t,
              "decision.conditionExplain",
              "Đây là cảnh báo theo quy tắc bạn tự dựng. Nó không phải thiết lập MUA/BÁN đạt chuẩn, không có điểm số và không có kế hoạch giao dịch kèm theo.",
            )}
          </p>
          <div className="gp-alert-row">
            <span>
              {tx(t, "alert.symbol", "Mã")}: <strong>{editSymbol}</strong>
            </span>
            <span>
              {tx(t, "alert.timeframe", "Khung")}: <strong>{editTimeframe}</strong>
            </span>
          </div>

          <label className="gp-alert-field">
            {tx(t, "alert.preset", "Mẫu cảnh báo")}
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as AlertPreset)}
            >
              <option value="trend-buy">
                {tx(t, "alert.presetTrendBuy", "Xu hướng + Động lượng — Tăng")}
              </option>
              <option value="trend-sell">
                {tx(t, "alert.presetTrendSell", "Xu hướng + Động lượng — Giảm")}
              </option>
              <option value="price">{tx(t, "alert.presetPrice", "Cảnh báo giá")}</option>
              <option value="custom">{tx(t, "alert.presetCustom", "Tùy chỉnh")}</option>
            </select>
          </label>

          {(preset === "trend-buy" || preset === "trend-sell") && (
            <>
              <p className="gp-alert-note">
                EMA nhanh {preset === "trend-buy" ? ">" : "<"} EMA chậm + SuperTrend{" "}
                {preset === "trend-buy" ? "tăng" : "giảm"} + RSI cắt{" "}
                {preset === "trend-buy" ? "lên" : "xuống"} MA + ADX &gt; {adxDisplay} —{" "}
                {tx(t, "alert.riskHint", "Gợi ý SL 1.5×ATR, TP 3×ATR — chỉ tham khảo")}
              </p>
              <div className="gp-alert-row">
                <label className="gp-alert-field">
                  {tx(t, "alert.adxThreshold", "Ngưỡng ADX")}
                  <input
                    type="number"
                    inputMode="decimal"
                    min={1}
                    max={100}
                    value={adxInput}
                    onChange={(e) => setAdxInput(e.target.value)}
                  />
                </label>
              </div>
              <p className="gp-alert-note">
                {tx(
                  t,
                  "alert.adxHint",
                  "ADX đo độ mạnh của xu hướng. Ngưỡng càng cao, xu hướng phải càng mạnh mới báo. Mặc định: 20.",
                )}
              </p>
            </>
          )}

          {(preset === "price" || preset === "custom") && (
            <div className="gp-alert-row">
              <label className="gp-alert-field">
                {tx(t, "alert.side", "Hướng")}
                <select value={side} onChange={(e) => setSide(e.target.value as AlertSide)}>
                  <option value="BUY">{tx(t, "alert.buy", "Tăng")}</option>
                  <option value="SELL">{tx(t, "alert.sell", "Giảm")}</option>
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
            {/* V11-4a §3.1: che do bao som PRE — mac dinh "window". */}
            <label className="gp-alert-field">
              {tx(t, "alert.preModeLabel", "Chế độ báo sớm")}
              <select value={preMode} onChange={(e) => setPreMode(e.target.value as PreMode)}>
                <option value="window">{preModeWindowText(t, effectiveLead)}</option>
                <option value="earliest">
                  {tx(t, "alert.preModeEarliest", "Báo ngay khi ổn định")}
                </option>
              </select>
            </label>
          </div>
          {leadReduced && (
            <p className="gp-alert-note">{leadTimeCappedText(t, editTimeframe, effectiveLead)}</p>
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
            {/* V11-4a §3.3 (F3): dang sua + rule cu co kenh telegram + key
              da xoa o Cai dat -> giai thich (checkbox van ticked +
              disabled, kenh duoc giu nguyen — hanh vi dung, truoc day
              chi thieu giai thich). */}
            {editing && editing.channels.includes("telegram") && !telegramConfigured && (
              <p className="gp-alert-note">
                {tx(
                  t,
                  "alert.telegramKeyRemovedHint",
                  "Đã xóa key Telegram ở Cài đặt — kênh giữ nguyên, nhập lại key để gửi được",
                )}
              </p>
            )}
          </fieldset>

          {error && <p className="gp-alert-error">{error}</p>}
          <p className="gp-disclaimer">{tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")}</p>
        </div>
        <div className="gp-alert-actions">
          <button onClick={handleCreate}>
            {editing ? tx(t, "alert.save", "Lưu") : tx(t, "alert.create", "Tạo cảnh báo")}
          </button>
          <button onClick={closeAlertDialog}>{tx(t, "alert.cancelBtn", "Hủy")}</button>
        </div>
      </div>
    </div>
  );
}
