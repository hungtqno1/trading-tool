import { Component, type ErrorInfo, type ReactNode } from "react";
import { STRINGS } from "../i18n.js";
import { useAppStore } from "../store.js";
import { getEngine } from "../engine/engine.js";
import "./chart.css";

/**
 * ErrorBoundary phong thu man hinh den: loi render/effect cua 1 vung
 * (o bieu do / toan app) khong duoc go toan bo cay React. Fallback hien
 * thong bao + nut Thu lai (reset state); doi resetKey (vd. them/go chi
 * bao, doi ma/khung) cung tu reset de vung ve lai.
 *
 * Khi bat loi: ghi diagnostic "render-error" (boundary + message +
 * componentStack rut gon) de dieu tra — khong ghi key/token.
 */

export interface ErrorBoundaryProps {
  /** Ten vung de ghi diagnostic, vd. "chart-cell" / "app". */
  boundary: string;
  /** Doi gia tri nay khi dang loi -> tu reset va ve lai children. */
  resetKey?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/** Cat chuoi diagnostic ve do dai an toan (message/stack co the rat dai). */
export function truncateDiagnosticText(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength)}…`;
}

function logRenderError(boundary: string, error: Error, info: ErrorInfo): void {
  try {
    getEngine().logDiagnostic("render-error", {
      boundary,
      message: truncateDiagnosticText(error.message, 300),
      componentStack: truncateDiagnosticText(info.componentStack ?? "", 500),
    });
  } catch {
    // Engine chua khoi tao / diagnostic loi: chan doan khong duoc lam hong app.
  }
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logRenderError(this.props.boundary, error, info);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private retry = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    const language = useAppStore.getState().language;
    const t = (key: string): string => STRINGS[language]?.[key] ?? key;
    // Cap toan app: fallback la toan bo giao dien — chu cap o ("cac
    // phan con lai van hoat dong", "go chi bao") sai su that o day
    // (ra chu R5 2026-12-11), dung ban app rieng.
    const isApp = this.props.boundary === "app";
    return (
      <div className="gp-error-boundary" role="alert">
        <div className="gp-error-boundary-title">
          {t(isApp ? "errorBoundary.appTitle" : "errorBoundary.title")}
        </div>
        <div className="gp-error-boundary-body">
          {t(isApp ? "errorBoundary.appBody" : "errorBoundary.body")}
        </div>
        <button type="button" className="primary" onClick={this.retry}>
          {t("errorBoundary.retry")}
        </button>
      </div>
    );
  }
}
