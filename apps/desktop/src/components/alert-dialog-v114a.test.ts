/**
 * V11-4a — AlertDialog: che do bao som preMode + dong cat lead + F3
 * + dong giai thich R5.
 *
 * Test o tang logic + render SSR (react-dom/server, Node env, khong
 * jsdom — nhu confirm-order-dialog.test.ts): zustand v5 SSR chi doc
 * initial state, nen prime truc tiep object initial state roi khoi phuc
 * sau moi test. useEffect KHONG chay trong SSR: preMode o trang thai
 * khoi tao "window", telegramConfigured o false — nho vay ma F3 (hint
 * khi key da xoa) test duoc qua render, con prefill preMode khi sua
 * (chay trong useEffect) chi test duoc o tang logic (editRulePatch).
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AlertDialog,
  buildCustomRule,
  buildPriceRule,
  buildTrendMomentumRule,
  editRulePatch,
  leadTimeCappedText,
  preModeWindowText,
} from "./AlertDialog.js";
import { useAppStore } from "../store.js";
import { STRINGS } from "../i18n.js";
import { AlertStateMachine } from "@goldpulse/alerts";
import type { AlertRule } from "@goldpulse/alerts";

function tVi(key: string): string {
  return STRINGS["vi"]?.[key] ?? key;
}

function tEn(key: string): string {
  return STRINGS["en"]?.[key] ?? key;
}

const BASE = {
  symbol: "XAUUSD",
  timeframe: "M9",
  side: "BUY" as const,
  leadTimeSec: 60,
  cooldownBars: 1,
  channels: ["popup"] as const,
};

describe("build*Rule — preMode (V11-4a §3.1)", () => {
  it("mac dinh 'window' khi khong truyen preMode", () => {
    expect(buildTrendMomentumRule({ ...BASE, channels: [...BASE.channels] }).preMode).toBe(
      "window",
    );
    expect(buildPriceRule({ ...BASE, channels: [...BASE.channels], target: 3650 }).preMode).toBe(
      "window",
    );
    expect(
      buildCustomRule({
        ...BASE,
        channels: [...BASE.channels],
        left: "rsi.value",
        op: ">",
        right: 50,
      }).preMode,
    ).toBe("window");
  });

  it("giu 'earliest' khi truyen ro", () => {
    const rule = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      preMode: "earliest",
    });
    expect(rule.preMode).toBe("earliest");
    expect(
      buildPriceRule({
        ...BASE,
        channels: [...BASE.channels],
        target: 3650,
        preMode: "earliest",
      }).preMode,
    ).toBe("earliest");
  });
});

describe("editRulePatch — preMode (V11-4a §3.1)", () => {
  it("patch mang preMode cua rule da build (mac dinh window)", () => {
    const built = buildTrendMomentumRule({ ...BASE, channels: [...BASE.channels] });
    expect(editRulePatch(built).preMode).toBe("window");
  });

  it("patch mang 'earliest' khi rule cu la earliest", () => {
    const built = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      preMode: "earliest",
    });
    expect(editRulePatch(built).preMode).toBe("earliest");
  });
});

describe("leadTimeCappedText (V11-4a §3.1)", () => {
  it("M1/30 -> cau day du, khong con placeholder {tf}/{eff}", () => {
    const vi = leadTimeCappedText(tVi, "M1", 30);
    expect(vi).toBe("Khung M1 chỉ báo trước tối đa 30 giây");
    expect(vi).not.toContain("{");
    const en = leadTimeCappedText(tEn, "M1", 30);
    expect(en).toBe("Timeframe M1 alerts at most 30 seconds in advance");
    expect(en).not.toContain("{");
  });

  it("M5/60 -> dung mau chung", () => {
    expect(leadTimeCappedText(tVi, "M5", 60)).toBe("Khung M5 chỉ báo trước tối đa 60 giây");
  });
});

describe("preModeWindowText (V11-4a R5 fix §2.1 — nhan window dong theo eff)", () => {
  /** eff that = min(lead yeu cau, khung/2), tinh qua state machine that. */
  const eff = (tf: string, lead: number): number =>
    new AlertStateMachine(tf).effectiveLeadTimeSec(lead);

  it("M1/lead 60 -> eff 30: nhan 30 giay, khong con placeholder {eff}", () => {
    const vi = preModeWindowText(tVi, eff("M1", 60));
    expect(vi).toBe("Trong cửa sổ 30 giây");
    expect(vi).not.toContain("{");
    expect(preModeWindowText(tEn, eff("M1", 60))).toBe("In the 30-second window");
  });

  it("M5/lead 20 -> eff 20: nhan 20 giay (khong co dong cat lead dinh chinh)", () => {
    expect(preModeWindowText(tVi, eff("M5", 20))).toBe("Trong cửa sổ 20 giây");
    expect(preModeWindowText(tEn, eff("M5", 20))).toBe("In the 20-second window");
  });

  it("M5/lead 60 -> eff 60: nhan 60 giay", () => {
    expect(preModeWindowText(tVi, eff("M5", 60))).toBe("Trong cửa sổ 60 giây");
    expect(preModeWindowText(tEn, eff("M5", 60))).toBe("In the 60-second window");
  });
});

describe("luu rule co preMode qua store that", () => {
  it("tao rule earliest -> store giu earliest; sua lai window qua patch", () => {
    const s = () => useAppStore.getState();
    const rule = buildTrendMomentumRule({
      ...BASE,
      channels: [...BASE.channels],
      preMode: "earliest",
    });
    s().addAlertRule(rule);
    try {
      expect(s().rules.find((r) => r.id === rule.id)?.preMode).toBe("earliest");
      s().updateAlertRule(rule.id, { preMode: "window" });
      expect(s().rules.find((r) => r.id === rule.id)?.preMode).toBe("window");
    } finally {
      s().removeAlertRule(rule.id);
    }
  });
});

/** Prime state ban dau ma SSR doc (xem ghi chu dau file). */
function openDialog(prefill: {
  preset: "trend-buy" | "trend-sell" | "price" | "custom";
  editRule?: AlertRule;
}): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.alertDialogOpen = true;
  appInitial.alertDialogPrefill = prefill;
}

function restore(): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.alertDialogOpen = false;
  appInitial.alertDialogPrefill = null;
}

describe("AlertDialog — render SSR (V11-4a §3)", () => {
  beforeEach(() => {
    openDialog({ preset: "trend-buy" });
  });
  afterEach(() => {
    restore();
  });

  it("che do tao moi: co select preMode (mac dinh window) + dong R5, khong dong cat lead (M9)", () => {
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Chế độ báo sớm");
    expect(html).toContain("Trong cửa sổ 60 giây");
    expect(html).toContain("Báo ngay khi ổn định");
    expect(html).toContain("Đây là cảnh báo theo quy tắc bạn tự dựng.");
    // Cell mac dinh M9: eff = min(60, 270) = 60, khong bi cat.
    expect(html).not.toContain("chỉ báo trước tối đa");
  });

  it("sua rule M1: dong cat lead 'Khung M1 chỉ báo trước tối đa 30 giây' hien", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Sửa cảnh báo");
    expect(html).toContain("Khung M1 chỉ báo trước tối đa 30 giây");
  });

  it("sua rule M5: khong co dong cat lead (eff = 60 = requested)", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M5",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).not.toContain("chỉ báo trước tối đa");
  });

  it("R5 fix §2.1: sua rule M1/lead 60 -> nhan window hien 30 giay (eff live)", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Trong cửa sổ 30 giây");
    expect(html).not.toContain("Trong cửa sổ 60 giây");
  });

  it("R5 fix §2.1: sua rule M5/lead 60 -> nhan window hien 60 giay", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M5",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Trong cửa sổ 60 giây");
    expect(html).not.toContain("chỉ báo trước tối đa");
  });

  it("R5 fix §2.1 (en): sua rule M1/lead 60 -> nhan window 'In the 30-second window'", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M1",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    useAppStore.getInitialState().language = "en";
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("In the 30-second window");
    expect(html).toContain("Timeframe M1 alerts at most 30 seconds in advance");
    expect(html).not.toContain("In the 60-second window");
  });

  it("R5 fix §2.2 (guard fallback): thieu key i18n -> fallback hien Tăng/Giảm, khong MUA/BÁN", () => {
    // Prime ngon ngu khong co dict: useT() tra key, tx() tra fallback —
    // dung truong hop R5 lo (key bi xoa nham sau nay). Chi khang dinh
    // o option preset/huong; dong giai thich R5 van duoc phep co MUA/BÁN.
    openDialog({ preset: "price" });
    (useAppStore.getInitialState() as { language: string }).language = "xx";
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Xu hướng + Động lượng — Tăng");
    expect(html).toContain("Xu hướng + Động lượng — Giảm");
    expect(html).not.toContain("Xu hướng + Động lượng — MUA");
    expect(html).not.toContain("Xu hướng + Động lượng — BÁN");
    expect(html).not.toContain(">MUA</option>");
    expect(html).not.toContain(">BÁN</option>");
  });

  it("F3: sua rule co kenh telegram + key da xoa (SSR: telegramConfigured=false) -> hien hint", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup", "telegram"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).toContain("Đã xóa key Telegram ở Cài đặt");
  });

  it("F3 am: sua rule khong co kenh telegram -> khong hien hint", () => {
    const rule = buildTrendMomentumRule({
      symbol: "XAUUSD",
      timeframe: "M9",
      side: "BUY",
      leadTimeSec: 60,
      cooldownBars: 1,
      channels: ["popup"],
    });
    openDialog({ preset: "trend-buy", editRule: rule });
    const html = renderToStaticMarkup(createElement(AlertDialog));
    expect(html).not.toContain("Đã xóa key Telegram ở Cài đặt");
  });
});
