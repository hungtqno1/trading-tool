import { describe, expect, it } from "vitest";
import {
  createMt5Request,
  createMt5RequestId,
  isMt5Envelope,
  MT5_DEFAULT_PORT,
  MT5_DEFAULT_TIMEOUT_MS,
  MT5_PROTOCOL_VERSION,
  parseMt5Line,
} from "./protocol.js";

describe("protocol v1", () => {
  it("hang so: protocol 1, port 17342, timeout 5000ms", () => {
    expect(MT5_PROTOCOL_VERSION).toBe(1);
    expect(MT5_DEFAULT_PORT).toBe(17342);
    expect(MT5_DEFAULT_TIMEOUT_MS).toBe(5000);
  });

  it("createMt5RequestId: dang req-<uuid>, moi lan khac nhau", () => {
    const a = createMt5RequestId();
    const b = createMt5RequestId();
    expect(a).toMatch(/^req-[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });

  it("createMt5Request: envelope day du protocol/id/type/auth/payload", () => {
    const req = createMt5Request("GET_SYMBOLS", "tok-abc", {});
    expect(req.protocol).toBe(1);
    expect(req.id).toMatch(/^req-/);
    expect(req.type).toBe("GET_SYMBOLS");
    expect(req.auth).toBe("tok-abc");
    expect(req.payload).toEqual({});
  });

  it("parseMt5Line: dong hop le -> envelope; sai dang -> null", () => {
    const line = JSON.stringify({
      protocol: 1,
      id: "req-1",
      type: "SYMBOLS",
      auth: "tok",
      payload: { symbols: ["XAUUSD"] },
    });
    const parsed = parseMt5Line(line);
    expect(parsed?.type).toBe("SYMBOLS");
    expect((parsed?.payload as { symbols: string[] }).symbols).toEqual(["XAUUSD"]);

    expect(parseMt5Line("khong phai json")).toBeNull();
    expect(
      parseMt5Line(JSON.stringify({ protocol: 2, id: "x", type: "T", auth: "a", payload: {} })),
    ).toBeNull();
    expect(
      parseMt5Line(JSON.stringify({ protocol: 1, type: "T", auth: "a", payload: {} })),
    ).toBeNull();
    expect(parseMt5Line(JSON.stringify({ protocol: 1, id: "x", type: "T", auth: "a" }))).toBeNull();
    expect(
      parseMt5Line(JSON.stringify({ protocol: 1, id: "x", type: "T", auth: "a", payload: null })),
    ).toBeNull();
    expect(parseMt5Line("[]")).toBeNull();
  });

  it("isMt5Envelope: guard dung cho object hop le", () => {
    expect(isMt5Envelope({ protocol: 1, id: "r", type: "T", auth: "a", payload: {} })).toBe(true);
    expect(isMt5Envelope({ protocol: 1, id: "r", type: "T", auth: "a", payload: {} })).toBe(true);
    expect(isMt5Envelope(null)).toBe(false);
    expect(isMt5Envelope("x")).toBe(false);
  });

  it("parseMt5Line: HELLO + ACCOUNT giu tradeMode tho (delta is_demo, §5.1)", () => {
    const hello = parseMt5Line(
      JSON.stringify({
        protocol: 1,
        id: "ea-hello-1",
        type: "HELLO",
        auth: "tok",
        payload: {
          eaVersion: "1.0.0",
          accountLogin: 123456,
          terminalBuild: 5420,
          port: 17342,
          tradeMode: 1,
        },
      }),
    );
    expect(hello?.type).toBe("HELLO");
    expect((hello?.payload as { tradeMode: number }).tradeMode).toBe(1);
    const account = parseMt5Line(
      JSON.stringify({
        protocol: 1,
        id: "req-1",
        type: "ACCOUNT",
        auth: "tok",
        payload: { login: 123456, server: "Demo", tradeMode: 2 },
      }),
    );
    expect((account?.payload as { tradeMode: number }).tradeMode).toBe(2);
  });
});
