import type { DiagnosticEvent } from "@goldpulse/core";

/**
 * Xuat chan doan (Buoc D 14/12): JSON chi gom diagnostic_events de
 * gui doi ho tro dieu tra loi. KHONG chua settings/credential/key.
 * detail duoc khu nhay cam de phong: gia tri cua khoa khop
 * token|key|secret|auth|password|license (khong phan biet hoa
 * thuong, de quy moi cap) thay bang "[redacted]".
 */

const SENSITIVE_KEY = /token|key|secret|auth|password|license/i;
/** Chuoi giong token (hex dai) trong chuoi tu do — khu luon (R7 E2). */
const TOKEN_LIKE = /\b[0-9a-fA-F]{32,}\b/g;
const MAX_STRING = 500;

function sanitizeString(s: string): string {
  const redacted = s.replace(TOKEN_LIKE, "[redacted]");
  return redacted.length > MAX_STRING ? redacted.slice(0, MAX_STRING) + "…" : redacted;
}

/** Khu nhay cam de quy: object/array long nhau, khoa nhay cam -> "[redacted]". */
export function sanitizeDiagnosticValue(value: unknown): unknown {
  if (typeof value === "string") return sanitizeString(value);
  if (Array.isArray(value)) return value.map(sanitizeDiagnosticValue);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? "[redacted]" : sanitizeDiagnosticValue(v);
    }
    return out;
  }
  return value;
}

/** detail luu dang chuoi JSON — parse roi khu; khong parse duoc thi giu nguyen chuoi. */
function parseDetail(detail: string): unknown {
  try {
    return sanitizeDiagnosticValue(JSON.parse(detail) as unknown);
  } catch {
    return sanitizeString(detail);
  }
}

/**
 * Chuoi JSON xuat: { exportedAt, events: [{ ts, kind, detail }] }.
 * Chi diagnostic_events — khong settings, khong credential.
 */
export function buildDiagnosticsExportJson(
  events: readonly DiagnosticEvent[],
  exportedAt: Date = new Date(),
): string {
  return JSON.stringify(
    {
      exportedAt: exportedAt.toISOString(),
      events: events.map((e) => ({ ts: e.ts, kind: e.kind, detail: parseDetail(e.detail) })),
    },
    null,
    2,
  );
}
