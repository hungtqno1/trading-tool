import { describe, expect, it } from "vitest";
import type { DiagnosticEvent } from "@goldpulse/core";
import { buildDiagnosticsExportJson, sanitizeDiagnosticValue } from "./diagnostic-export.js";

describe("sanitizeDiagnosticValue", () => {
  it("redacts nested secret keys case-insensitively, keeps the rest", () => {
    const out = sanitizeDiagnosticValue({
      reason: "AUTH_FAILED",
      auth: "abc123",
      nested: { apiKey: "k", Token: "t", list: [{ password: "p", ok: 1 }] },
      licenseKey: "LIC",
      secretValue: "s",
    }) as Record<string, unknown>;
    expect(out["reason"]).toBe("AUTH_FAILED");
    expect(out["auth"]).toBe("[redacted]");
    const nested = out["nested"] as Record<string, unknown>;
    expect(nested["apiKey"]).toBe("[redacted]");
    expect(nested["Token"]).toBe("[redacted]");
    const list = nested["list"] as Record<string, unknown>[];
    expect(list[0]?.["password"]).toBe("[redacted]");
    expect(list[0]?.["ok"]).toBe(1);
    expect(out["licenseKey"]).toBe("[redacted]");
    expect(out["secretValue"]).toBe("[redacted]");
  });
});

describe("buildDiagnosticsExportJson", () => {
  it("exports exportedAt + events with parsed, sanitized detail only", () => {
    const events: DiagnosticEvent[] = [
      {
        id: 2,
        ts: 2000,
        kind: "mt5-ea-disconnect",
        detail: JSON.stringify({ reason: "BAD_FRAME", auth: "tok" }),
      },
      { id: 1, ts: 1000, kind: "render-error", detail: "not-json" },
    ];
    const parsed = JSON.parse(
      buildDiagnosticsExportJson(events, new Date("2026-12-14T03:50:00.000Z")),
    ) as {
      exportedAt: string;
      events: { ts: number; kind: string; detail: unknown }[];
    };
    expect(parsed.exportedAt).toBe("2026-12-14T03:50:00.000Z");
    expect(parsed.events).toHaveLength(2);
    expect(parsed.events[0]).toEqual({
      ts: 2000,
      kind: "mt5-ea-disconnect",
      detail: { reason: "BAD_FRAME", auth: "[redacted]" },
    });
    expect(parsed.events[1]?.detail).toBe("not-json");
    expect(Object.keys(parsed)).toEqual(["exportedAt", "events"]);
  });
});
