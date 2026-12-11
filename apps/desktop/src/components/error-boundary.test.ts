/**
 * Test ErrorBoundary phong thu man hinh den.
 * renderToStaticMarkup (SSR legacy) nem lai loi thay vi de boundary
 * phuc hoi (da kiem chung), nen test truc tiep logic boundary:
 * getDerivedStateFromError, fallback render, retry/resetKey reset,
 * componentDidCatch khong throw khi engine chua khoi tao.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useAppStore } from "../store.js";
import { createIndicatorEngine, getDef } from "@goldpulse/indicators";
import { ErrorBoundary, truncateDiagnosticText } from "./ErrorBoundary.js";

function makeBoundary(): ErrorBoundary {
  return new ErrorBoundary({
    boundary: "chart-cell",
    resetKey: "c1|XAUUSD|M9|",
    children: createElement("div", null, "CHILD"),
  });
}

afterEach(() => {
  useAppStore.setState({ language: "vi" });
});

describe("ErrorBoundary — phong thu man hinh den", () => {
  it("khong loi: render nguyen children", () => {
    const boundary = makeBoundary();
    const html = renderToStaticMarkup(boundary.render() as never);
    expect(html).toContain("CHILD");
    expect(html).not.toContain("gp-error-boundary");
  });

  it("getDerivedStateFromError -> hasError, fallback vi co thong bao + nut Thu lai", () => {
    const boundary = makeBoundary();
    boundary.state = ErrorBoundary.getDerivedStateFromError();
    const html = renderToStaticMarkup(boundary.render() as never);
    expect(html).toContain("gp-error-boundary");
    expect(html).toContain("Phần này gặp lỗi hiển thị");
    expect(html).toContain("Thử lại");
    expect(html).not.toContain("CHILD");
  });

  it("fallback en theo ngon ngu app", () => {
    useAppStore.setState({ language: "en" });
    const boundary = makeBoundary();
    boundary.state = ErrorBoundary.getDerivedStateFromError();
    const html = renderToStaticMarkup(boundary.render() as never);
    expect(html).toContain("This section hit a display error");
    expect(html).toContain("Retry");
  });

  it("fallback cap app dung chu rieng (khong noi 'phan con lai van hoat dong' / 'go chi bao')", () => {
    const boundary = new ErrorBoundary({
      boundary: "app",
      children: createElement("div", null, "CHILD"),
    });
    boundary.state = ErrorBoundary.getDerivedStateFromError();
    const html = renderToStaticMarkup(boundary.render() as never);
    expect(html).toContain("Ứng dụng gặp lỗi hiển thị");
    expect(html).toContain("khởi động lại ứng dụng");
    expect(html).not.toContain("Các phần còn lại");
    expect(html).not.toContain("gỡ chỉ báo");
    useAppStore.setState({ language: "en" });
    const htmlEn = renderToStaticMarkup(boundary.render() as never);
    expect(htmlEn).toContain("The app hit a display error");
    expect(htmlEn).toContain("restart the app");
  });

  it("componentDidCatch khong throw khi engine chua khoi tao (diagnostic an toan)", () => {
    const boundary = makeBoundary();
    expect(() =>
      boundary.componentDidCatch(new Error("boom"), { componentStack: "\n    at ChartCell" }),
    ).not.toThrow();
  });

  it("doi resetKey khi dang loi -> tu reset; resetKey khong doi -> giu fallback", () => {
    const boundary = makeBoundary();
    boundary.state = { hasError: true };
    // Class chua mount: setState/props cua React la readonly — dung view
    // mutable de mo phong React cap nhat state/props khi test logic.
    const view = boundary as unknown as {
      props: ErrorBoundary["props"];
      setState: (partial: Partial<{ hasError: boolean }>) => void;
    };
    view.setState = (partial) => {
      boundary.state = { ...boundary.state, ...partial };
    };
    boundary.componentDidUpdate({ ...boundary.props });
    expect(boundary.state.hasError).toBe(true);
    const prevProps = { ...boundary.props };
    view.props = { ...boundary.props, resetKey: "c1|XAUUSD|M9|ind-1" };
    boundary.componentDidUpdate(prevProps);
    expect(boundary.state.hasError).toBe(false);
  });

  it("truncateDiagnosticText cat chuoi dai, giu nguyen chuoi ngan", () => {
    expect(truncateDiagnosticText("abc", 10)).toBe("abc");
    expect(truncateDiagnosticText("a".repeat(20), 10)).toBe(`${"a".repeat(10)}…`);
  });
});

describe("createIndicatorEngine — params loi nem loi (ChartCell phai boc try/catch)", () => {
  it("volume period 0/1.5 nem loi; period hop le tao engine binh thuong", () => {
    const def = getDef("volume");
    expect(def).toBeDefined();
    if (def === undefined) return;
    const typedDef = def as unknown as Parameters<typeof createIndicatorEngine>[0];
    expect(() => createIndicatorEngine(typedDef, { period: 0 })).toThrow();
    expect(() => createIndicatorEngine(typedDef, { period: 1.5 })).toThrow();
    expect(() => createIndicatorEngine(typedDef, { period: 20 })).not.toThrow();
  });
});
