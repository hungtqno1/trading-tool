import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import type { Candle } from "@goldpulse/core";
import {
  configFingerprint,
  dataFingerprint,
  round6,
  sha256Hex,
  sortedStringify,
} from "./fingerprint.js";

/**
 * TC-23 — determinism + fingerprint (§6).
 *
 * - Cung data/config chay 2 lan -> metrics_json giong nhau bit-identical.
 * - Doi 1 nen trong fixture -> fingerprint khac.
 */
function bar(ts: number, o: number, h: number, l: number, c: number, v = 100): Candle {
  return { ts, o, h, l, c, v, closed: true };
}

function candles(n: number, startTs = 0, stepMs = 60_000): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const base = 2000 + i * 0.1;
    out.push(bar(startTs + i * stepMs, base, base + 0.5, base - 0.5, base + 0.2));
  }
  return out;
}

describe("fingerprint — SHA-256 thuan (doi chieu Node crypto)", () => {
  it("sha256Hex khop Node crypto tren vector chuan", () => {
    const vectors = ["", "abc", "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"];
    for (const v of vectors) {
      const expected = createHash("sha256").update(v, "utf8").digest("hex");
      expect(sha256Hex(v)).toBe(expected);
    }
    // Chuoi dai > 1 block (64 byte) + ky tu tieng Viet (UTF-8 nhieu byte).
    const long = "Không phải khuyến nghị đầu tư. ".repeat(10);
    expect(sha256Hex(long)).toBe(createHash("sha256").update(long, "utf8").digest("hex"));
  });

  it("sortedStringify sap xep key de quy, nem gia tri khong xac dinh", () => {
    expect(sortedStringify({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
    expect(sortedStringify([3, { b: 1, a: 2 }])).toBe('[3,{"a":2,"b":1}]');
    expect(sortedStringify("x")).toBe('"x"');
    expect(() => sortedStringify(Number.NaN)).toThrow(/huu han/);
    expect(() => sortedStringify(undefined)).toThrow(/JSON/);
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    expect(() => sortedStringify(circular)).toThrow(/vong tron/);
  });

  it("round6 lam tron 6 chu so thap phan, -0 ve 0", () => {
    expect(round6(1.23456789)).toBe(1.234568);
    expect(round6(2)).toBe(2);
    expect(round6(-0)).toBe(0);
    expect(Object.is(round6(-0), -0)).toBe(false);
    expect(() => round6(Number.POSITIVE_INFINITY)).toThrow(/huu han/);
  });
});

describe("dataFingerprint (TC-23)", () => {
  it("cung du lieu -> cung fingerprint; doi 1 nen -> khac", () => {
    const cs = candles(100);
    const fp1 = dataFingerprint(cs, { symbol: "XAUUSD", timeframe: "M1" });
    const fp2 = dataFingerprint(candles(100), { symbol: "XAUUSD", timeframe: "M1" });
    expect(fp1).toBe(fp2);
    expect(fp1).toMatch(/^[0-9a-f]{64}$/);
    const changed = candles(100);
    changed[50] = { ...changed[50]!, c: changed[50]!.c + 0.01 };
    expect(dataFingerprint(changed, { symbol: "XAUUSD", timeframe: "M1" })).not.toBe(fp1);
  });

  it("khong phu thuoc thu tu nen dau vao; khac symbol/timeframe -> khac", () => {
    const cs = candles(50);
    const fp = dataFingerprint(cs, { symbol: "XAUUSD", timeframe: "M1" });
    const shuffled = [...cs].reverse();
    expect(dataFingerprint(shuffled, { symbol: "XAUUSD", timeframe: "M1" })).toBe(fp);
    expect(dataFingerprint(cs, { symbol: "XAGUSD", timeframe: "M1" })).not.toBe(fp);
    expect(dataFingerprint(cs, { symbol: "XAUUSD", timeframe: "M15" })).not.toBe(fp);
  });

  it("khop cong thuc §6 (symbol|timeframe|count|firstTs|lastTs|sha256 tung nen)", () => {
    const cs = candles(3);
    const inner = createHash("sha256")
      .update(cs.map((c) => `${c.ts}|${c.o}|${c.h}|${c.l}|${c.c}|${c.v}`).join("\n"), "utf8")
      .digest("hex");
    const expected = createHash("sha256")
      .update(`XAUUSD|M1|3|${cs[0]!.ts}|${cs[2]!.ts}|${inner}`, "utf8")
      .digest("hex");
    expect(dataFingerprint(cs, { symbol: "XAUUSD", timeframe: "M1" })).toBe(expected);
  });

  it("rong hoac gia tri khong huu han -> throw (khong fingerprint du lieu hong)", () => {
    expect(() => dataFingerprint([], { symbol: "XAUUSD", timeframe: "M1" })).toThrow(
      /khong co nen/,
    );
    const bad = candles(3);
    bad[1] = { ...bad[1]!, h: Number.NaN };
    expect(() => dataFingerprint(bad, { symbol: "XAUUSD", timeframe: "M1" })).toThrow(/huu han/);
  });
});

describe("configFingerprint (TC-23)", () => {
  it("khong phu thuoc thu tu key; doi gia tri -> khac", () => {
    const a = configFingerprint({
      strategyConfig: { version: "v1.2.0", weights: { trend: 25, momentum: 20 } },
      costModel: { spread: null, slippage: 0, feePerTrade: 0, version: "v11.5.0" },
      fillModelVersion: "v11.5.0",
      specVersion: "preset",
    });
    const b = configFingerprint({
      specVersion: "preset",
      fillModelVersion: "v11.5.0",
      costModel: { version: "v11.5.0", feePerTrade: 0, slippage: 0, spread: null },
      strategyConfig: { weights: { momentum: 20, trend: 25 }, version: "v1.2.0" },
    });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    const c = configFingerprint({
      strategyConfig: { version: "v1.2.0", weights: { trend: 25, momentum: 20 } },
      costModel: { spread: null, slippage: 0.1, feePerTrade: 0, version: "v11.5.0" },
      fillModelVersion: "v11.5.0",
      specVersion: "preset",
    });
    expect(c).not.toBe(a);
  });
});
