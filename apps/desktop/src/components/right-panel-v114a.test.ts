/**
 * V11-4a — Tab Canh bao (RightPanel): dong R5 o dau tab, the rule + log
 * dung tu huong Tang/Giam (D-51), nut "Sua" luon render — disabled +
 * tooltip khi rule khong sua duoc (F2).
 *
 * Render SSR (react-dom/server, Node env, khong jsdom — nhu
 * confirm-order-dialog.test.ts): zustand v5 SSR chi doc initial state,
 * nen prime truc tiep object initial state roi khoi phuc sau moi test.
 * useEffect KHONG chay trong SSR (telegramConfigured o false) — khong
 * anh huong cac assertion o day.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RightPanel } from "./RightPanel.js";
import { buildTrendMomentumRule } from "./AlertDialog.js";
import { useAppStore } from "../store.js";
import type { AlertLogEntry, AlertRule } from "@goldpulse/alerts";

function trendRule(): AlertRule {
  return buildTrendMomentumRule({
    symbol: "XAUUSD",
    timeframe: "M9",
    side: "BUY",
    leadTimeSec: 60,
    cooldownBars: 1,
    channels: ["popup"],
  });
}

/** Rule co proximity -> draftRuleEdit tra null (khong sua duoc trong dialog). */
function proximityRule(): AlertRule {
  return {
    id: "btc-prox",
    name: "Proximity BTCUSDT",
    enabled: true,
    symbol: "BTCUSDT",
    timeframe: "M5",
    side: "SELL",
    leadTimeSec: 60,
    stabilitySec: 3,
    logic: "AND",
    conditions: [{ left: "price", op: ">=", right: 60000 }],
    proximity: { zone: "pivot.r1", atrMult: 1 },
    channels: ["popup"],
    cooldownBars: 1,
  };
}

function logEntry(): AlertLogEntry {
  return {
    id: "evt-1",
    ruleId: trendRule().id,
    stage: "PRE",
    barTs: Date.UTC(2026, 10, 30, 12, 0, 0),
    firedAt: Date.UTC(2026, 10, 30, 12, 4, 0),
    price: 3680,
    symbol: "XAUUSD",
    side: "BUY",
    deliveredChannels: ["popup"],
  };
}

function prime(rules: AlertRule[], log: AlertLogEntry[]): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.rightOpen = true;
  appInitial.rightTab = "alerts";
  appInitial.rules = rules;
  appInitial.alertLog = log;
  appInitial.alertStates = {};
  appInitial.activeAlerts = [];
}

function restore(): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.rightOpen = true;
  appInitial.rightTab = "watchlist";
  appInitial.rules = [];
  appInitial.alertLog = [];
  appInitial.alertStates = {};
  appInitial.activeAlerts = [];
}

function render(): string {
  return renderToStaticMarkup(createElement(RightPanel));
}

describe("Tab Canh bao — dong R5 + tu huong Tang/Giam (V11-4a §2.2, D-51)", () => {
  beforeEach(() => {
    prime([trendRule(), proximityRule()], [logEntry()]);
  });
  afterEach(() => {
    restore();
  });

  it("dong giai thich R5 o dau tab", () => {
    expect(render()).toContain("Đây là cảnh báo theo quy tắc bạn tự dựng.");
  });

  it("the rule dung Tăng/Giảm, khong BUY/SELL", () => {
    const html = render();
    expect(html).toContain("XAUUSD Tăng");
    expect(html).toContain("BTCUSDT Giảm");
    expect(html).not.toContain("XAUUSD BUY");
    expect(html).not.toContain("BTCUSDT SELL");
  });

  it("dong log dung Tăng (lay tu entry.symbol/side)", () => {
    const html = render();
    expect(html).toContain("XAUUSD Tăng");
    expect(html).not.toContain("XAUUSD BUY");
  });
});

describe("Tab Canh bao — nut Sua F2 (V11-4a §3.2)", () => {
  afterEach(() => {
    restore();
  });

  it("rule khong sua duoc (proximity): nut Sua LUON render, disabled + tooltip giai thich", () => {
    prime([proximityRule()], []);
    const html = render();
    expect(html).toContain("Sửa");
    expect(html).toContain(
      'title="Quy tắc này không sửa được trong dialog — hãy xóa rồi tạo lại."',
    );
    expect(html).toContain("disabled");
  });

  it("rule sua duoc (trend): nut Sua khong disabled, khong tooltip", () => {
    prime([trendRule()], []);
    const html = render();
    expect(html).toContain("Sửa");
    expect(html).not.toContain("không sửa được trong dialog");
    expect(html).not.toContain("disabled");
  });
});
