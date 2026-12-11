import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ConfirmOrderDialog } from "./ConfirmOrderDialog.js";
import { useAppStore } from "../store.js";
import { useExecutionStore } from "../engine/executionStore.js";
import type { PendingConfirmView } from "../engine/execution-service.js";

/**
 * V11-3b (D-37) + R5 ra tu ngu truoc merge — render test (react-dom/server,
 * Node env, khong jsdom): nhan DEMO trong hop xac nhan lenh phai co ca
 * vi + en (key `execution.demoFill`), khong hard-code tieng Viet.
 *
 * Ghi chu ve zustand + SSR (nhu decision-panel.test.ts): zustand v5 truyen
 * `() => selector(api.getInitialState())` lam server snapshot cho
 * useSyncExternalStore, nen renderToStaticMarkup CHI thay state BAN DAU,
 * khong thay setState() sau do. Test nay vi vay prime truc tiep object
 * initial state (chi trong file test nay, khoi phuc sau moi test).
 */
function demoView(): PendingConfirmView {
  return {
    intent: {
      id: "gp-test-1",
      ruleId: "rule-1",
      alertEventId: null,
      symbol: "XAUUSD",
      side: "BUY",
      mode: "PAPER",
      state: "AWAITING_CONFIRM",
      entryPrice: 3725.1,
      stopLoss: 3720,
      takeProfit: 3735,
      lot: 0.01,
      riskAmount: 10,
      riskPct: 0.001,
      retcode: null,
      brokerTicket: null,
      fillPrice: null,
      rejectCode: null,
      rejectReason: null,
      isPaper: true,
      isAdminTest: false,
      createdAt: Date.UTC(2026, 11, 9, 12, 0, 0),
      updatedAt: Date.UTC(2026, 11, 9, 12, 0, 0),
    },
    ruleName: "Xu hướng + Động lượng",
    timeframe: "M9",
    checks: [],
    dailyLossUsed: 0,
    dailyLossLimit: 200,
    equity: 10_000,
    needsManualSl: false,
    slSuggestion: null,
    expiresAtMs: Date.now() + 30_000,
    accountLabel: "Paper",
    demo: true,
    estimatedMargin: null,
    marginLeverage: null,
  };
}

/** Prime state ban dau ma SSR doc (xem ghi chu dau file). */
function prime(opts: {
  language?: "vi" | "en";
  demo: boolean;
  mode?: "PAPER" | "LIVE";
  needsManualSl?: boolean;
}): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = opts.language ?? "vi";
  const execInitial = useExecutionStore.getInitialState();
  const view = demoView();
  view.demo = opts.demo;
  if (opts.mode !== undefined) {
    view.intent = { ...view.intent, mode: opts.mode, isPaper: opts.mode === "PAPER" };
  }
  if (opts.needsManualSl !== undefined) {
    view.needsManualSl = opts.needsManualSl;
  }
  execInitial.pendingConfirm = view;
}

function restore(): void {
  useAppStore.getInitialState().language = "vi";
  useExecutionStore.getInitialState().pendingConfirm = null;
}

describe("ConfirmOrderDialog — nhan DEMO song ngu (V11-3b D-37, R5)", () => {
  beforeEach(() => {
    prime({ demo: true });
  });
  afterEach(() => {
    restore();
  });

  it("vi: lenh demo hien 'DEMO — dữ liệu mẫu'", () => {
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expect(html).toContain("DEMO — dữ liệu mẫu");
    expect(html).not.toContain("DEMO — sample data");
  });

  it("en: lenh demo hien 'DEMO — sample data'", () => {
    prime({ language: "en", demo: true });
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expect(html).toContain("DEMO — sample data");
    expect(html).not.toContain("DEMO — dữ liệu mẫu");
  });

  it("lenh live khong hien nhan DEMO", () => {
    prime({ demo: false });
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expect(html).not.toContain("DEMO");
  });
});

/**
 * Bug Founder 2026-12-11 14:57: dialog xac nhan lenh khong cuon duoc,
 * nut Xac nhan/Huy bi cat ngoai man hinh — thieu wrapper .gp-alert-body
 * (mau AlertDialog / PR #47, ADR-0029: tieu de co dinh / body cuon /
 * footer co dinh). Test ghim cau truc: noi dung nam trong .gp-alert-body,
 * nut nam trong .gp-alert-actions NGOAI body — ca 3 bien the.
 */
function expectScrollableStructure(html: string): void {
  const titleIdx = html.indexOf("<h2>");
  const bodyIdx = html.indexOf('class="gp-alert-body"');
  const actionsIdx = html.indexOf('class="gp-alert-actions"');
  expect(bodyIdx).toBeGreaterThan(-1);
  // Tieu de co dinh: truoc body. Footer co dinh: actions sau body.
  expect(titleIdx).toBeGreaterThan(-1);
  expect(titleIdx).toBeLessThan(bodyIdx);
  expect(actionsIdx).toBeGreaterThan(bodyIdx);
  // Disclaimer o cuoi noi dung phai nam TRONG body (truoc actions).
  const disclaimerIdx = html.indexOf("Không phải khuyến nghị đầu tư.");
  expect(disclaimerIdx).toBeGreaterThan(bodyIdx);
  expect(disclaimerIdx).toBeLessThan(actionsIdx);
  // Nut Huy nam trong .gp-alert-actions (footer, ngoai body).
  expect(html.indexOf("Hủy")).toBeGreaterThan(actionsIdx);
}

describe("ConfirmOrderDialog — body cuon .gp-alert-body (bug 2026-12-11)", () => {
  afterEach(() => {
    restore();
  });

  it("Paper: noi dung trong .gp-alert-body, nut trong .gp-alert-actions", () => {
    prime({ demo: true });
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expectScrollableStructure(html);
    expect(html.lastIndexOf("Xác nhận lệnh Paper")).toBeGreaterThan(
      html.indexOf('class="gp-alert-actions"'),
    );
  });

  it("Live: noi dung trong .gp-alert-body, nut trong .gp-alert-actions", () => {
    prime({ demo: false, mode: "LIVE" });
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expectScrollableStructure(html);
    expect(html).toContain("LIVE — LỆNH THẬT");
    expect(html.lastIndexOf("Xác nhận lệnh Live")).toBeGreaterThan(
      html.indexOf('class="gp-alert-actions"'),
    );
  });

  it("needsManualSl: o nhap SL/TP nam trong body cuon, nut ngoai body", () => {
    prime({ demo: true, needsManualSl: true });
    const html = renderToStaticMarkup(createElement(ConfirmOrderDialog));
    expectScrollableStructure(html);
    const slFieldIdx = html.indexOf("Stop Loss (bắt buộc");
    expect(slFieldIdx).toBeGreaterThan(html.indexOf('class="gp-alert-body"'));
    expect(slFieldIdx).toBeLessThan(html.indexOf('class="gp-alert-actions"'));
  });
});
