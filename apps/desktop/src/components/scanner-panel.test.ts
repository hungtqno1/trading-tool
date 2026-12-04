/**
 * V11-5 §9/§10.2 (bước 7, PR4) — ScannerPanel dưới tab "Quyết định":
 * - Không thêm tab thứ 7 (thanh tab vẫn 6 nút tab + 1 nút thu gọn).
 * - Free (mặc định, không license trong Node) -> khóa + dòng "Pro Full"
 *   (D-64: cổng scanner.realtime = Pro Full, không ghi "Pro Execution"),
 *   nút "Quét ngay" disabled, chưa có bảng kết quả.
 * - ScannerPanel nằm trong tab signals (dưới DecisionPanel).
 *
 * Render SSR (react-dom/server, Node env, không jsdom — như
 * right-panel-v114a.test.ts): zustand v5 SSR chỉ đọc initial state,
 * nên prime trực tiếp object initial state rồi khôi phục sau mỗi test.
 * useEffect KHÔNG chạy trong SSR (không có engine) — không ảnh hưởng
 * các assertion ở đây.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RightPanel } from "./RightPanel.js";
import { useAppStore } from "../store.js";

function prime(): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.rightOpen = true;
  appInitial.rightTab = "signals";
}

function restore(): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  appInitial.rightOpen = true;
  appInitial.rightTab = "watchlist";
}

function render(): string {
  return renderToStaticMarkup(createElement(RightPanel));
}

/** Số nút <button> trong thanh tab (6 tab + 1 nút thu gọn). */
function tabBarButtonCount(html: string): number {
  const start = html.indexOf('<div class="rp-tabs">');
  if (start < 0) return -1;
  const end = html.indexOf("</div>", start);
  const segment = html.slice(start, end < 0 ? undefined : end);
  return (segment.match(/<button/g) ?? []).length;
}

describe("ScannerPanel trong tab Quyết định (PR4)", () => {
  beforeEach(prime);
  afterEach(restore);

  it("thanh tab vẫn 6 nút tab (không thêm tab thứ 7)", () => {
    const html = render();
    expect(tabBarButtonCount(html)).toBe(7); // 6 tab + 1 nút thu gọn
    for (const label of ["Theo dõi", "Quyết định", "Cảnh báo", "Backtest", "Lệnh", "Nhật ký"]) {
      expect(html).toContain(label);
    }
  });

  it("ScannerPanel render dưới DecisionPanel trong tab signals", () => {
    const html = render();
    expect(html).toContain("Scanner");
    expect(html).toContain("0 credit/lượt quét");
    // Thứ tự: DecisionPanel (chưa có view -> dòng "Chưa có dữ liệu") trước, ScannerPanel sau.
    const decisionIdx = html.indexOf("Chưa có dữ liệu cho mã này");
    const scannerIdx = html.indexOf("gp-scanner");
    expect(decisionIdx).toBeGreaterThan(-1);
    expect(scannerIdx).toBeGreaterThan(decisionIdx);
  });

  it("Free -> khóa + dòng Pro Full (D-64), nút Quét ngay disabled, không bảng kết quả", () => {
    const html = render();
    expect(html).toContain("Pro Full ($18/tháng)");
    expect(html).not.toContain("Pro Execution");
    expect(html).toContain("Quét ngay");
    expect(html).toContain("disabled");
    expect(html).not.toContain("gp-scanner-table");
    expect(html).toContain("Không phải khuyến nghị đầu tư.");
  });

  it("danh sách quét mặc định hiển thị 4 mã", () => {
    const html = render();
    for (const symbol of ["XAUUSD", "XAGUSD", "BTCUSDT", "ETHUSDT"]) {
      expect(html).toContain(symbol);
    }
  });
});
