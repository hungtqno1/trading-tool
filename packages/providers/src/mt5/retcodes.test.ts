import { describe, expect, it } from "vitest";
import {
  describeRetcode,
  MT5_RETCODE_DONE,
  MT5_RETCODE_DONE_PARTIAL,
  MT5_RETCODE_INVALID_STOPS,
  MT5_RETCODE_INVALID_VOLUME,
  MT5_RETCODE_MARKET_CLOSED,
  MT5_RETCODE_NO_MONEY,
  MT5_RETCODE_PLACED,
  MT5_RETCODE_REJECT,
  MT5_RETCODE_REQUOTE,
  MT5_RETCODE_TIMEOUT,
  orderResultFromOrderResultPayload,
  retcodeCode,
} from "./retcodes.js";

describe("retcodes — bang §2.4", () => {
  it("10009 DONE -> FILLED; 10008 PLACED -> FILLED + pendingNote", () => {
    expect(describeRetcode(MT5_RETCODE_DONE)).toMatchObject({
      code: "DONE",
      status: "FILLED",
      pendingNote: false,
    });
    expect(describeRetcode(MT5_RETCODE_PLACED)).toMatchObject({
      code: "PLACED",
      status: "FILLED",
      pendingNote: true,
    });
  });

  it("10010 DONE_PARTIAL -> PARTIALLY_FILLED", () => {
    expect(describeRetcode(MT5_RETCODE_DONE_PARTIAL).status).toBe("PARTIALLY_FILLED");
  });

  it("10004 REQUOTE / 10006 REJECT -> REJECTED", () => {
    expect(describeRetcode(MT5_RETCODE_REQUOTE)).toMatchObject({
      code: "REQUOTE",
      status: "REJECTED",
    });
    expect(describeRetcode(MT5_RETCODE_REJECT).status).toBe("REJECTED");
  });

  it("10011 ERROR / 10012 TIMEOUT -> UNKNOWN", () => {
    expect(describeRetcode(10011).status).toBe("UNKNOWN");
    expect(describeRetcode(MT5_RETCODE_TIMEOUT).status).toBe("UNKNOWN");
  });

  it("10013/10014/10015/10016/10017/10018/10019 -> REJECTED voi ma dung", () => {
    const cases: Array<[number, string]> = [
      [10013, "INVALID"],
      [MT5_RETCODE_INVALID_VOLUME, "INVALID_VOLUME"],
      [10015, "INVALID_PRICE"],
      [MT5_RETCODE_INVALID_STOPS, "INVALID_STOPS"],
      [10017, "TRADE_DISABLED"],
      [MT5_RETCODE_MARKET_CLOSED, "MARKET_CLOSED"],
      [MT5_RETCODE_NO_MONEY, "NO_MONEY"],
    ];
    for (const [retcode, code] of cases) {
      const info = describeRetcode(retcode);
      expect(info.status).toBe("REJECTED");
      expect(info.code).toBe(code);
      expect(info.explanationVi.length).toBeGreaterThan(0);
    }
  });

  it("ma la -> UNKNOWN (fail-safe, de dong bo quyet dinh) + code RETCODE_<n>", () => {
    const info = describeRetcode(19999);
    expect(info.status).toBe("UNKNOWN");
    expect(info.code).toBe("RETCODE_19999");
  });

  it("retcodeCode: tra ten ma ngan", () => {
    expect(retcodeCode(10004)).toBe("REQUOTE");
    expect(retcodeCode(10019)).toBe("NO_MONEY");
  });
});

describe("orderResultFromOrderResultPayload", () => {
  const order = { clientOrderId: "gp-1-1", volume: 0.2 };

  it("10009 -> FILLED, reason null, volume/ticket/gia tu payload", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
      ticket: "123",
      volume: 0.2,
      price: 3650.2,
      comment: null,
    });
    expect(result).toEqual({
      status: "FILLED",
      ticket: "123",
      fillPrice: 3650.2,
      volume: 0.2,
      reason: null,
      retcode: 10009,
      retcodeText: "TRADE_RETCODE_DONE",
      bid: null,
      ask: null,
    });
  });

  it("giu bid/ask tu payload (S3 PR C: gia moi cho retry REQUOTE)", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10004,
      retcodeText: "TRADE_RETCODE_REQUOTE",
      ticket: null,
      volume: null,
      price: null,
      comment: null,
      bid: 3650.1,
      ask: 3650.3,
    });
    expect(result.status).toBe("REJECTED");
    expect(result.bid).toBe(3650.1);
    expect(result.ask).toBe(3650.3);
  });

  it("10010 -> PARTIALLY_FILLED, volume = phan da khop", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10010,
      retcodeText: "TRADE_RETCODE_DONE_PARTIAL",
      ticket: "124",
      volume: 0.1,
      price: 3650.1,
      comment: null,
    });
    expect(result.status).toBe("PARTIALLY_FILLED");
    expect(result.volume).toBe(0.1);
    expect(result.ticket).toBe("124");
  });

  it("10004 -> REJECTED, reason = dien giai vi + comment broker", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10004,
      retcodeText: "TRADE_RETCODE_REQUOTE",
      ticket: null,
      volume: null,
      price: null,
      comment: "Requote 2 pips",
    });
    expect(result.status).toBe("REJECTED");
    expect(result.volume).toBe(0);
    expect(result.retcode).toBe(10004);
    expect(result.reason).toContain("requote");
    expect(result.reason).toContain("Requote 2 pips");
  });

  it("10011 -> UNKNOWN, volume 0", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10011,
      retcodeText: "TRADE_RETCODE_ERROR",
      ticket: null,
      volume: null,
      price: null,
      comment: null,
    });
    expect(result.status).toBe("UNKNOWN");
    expect(result.volume).toBe(0);
  });

  it("10008 PLACED -> FILLED kem note (khong ky vong o S3)", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10008,
      retcodeText: "TRADE_RETCODE_PLACED",
      ticket: "125",
      volume: 0.2,
      price: 3650,
      comment: null,
    });
    expect(result.status).toBe("FILLED");
    expect(result.reason).not.toBeNull();
  });

  it("retcodeText null -> fallback TRADE_RETCODE_<CODE>", () => {
    const result = orderResultFromOrderResultPayload(order, {
      retcode: 10006,
      retcodeText: null,
      ticket: null,
      volume: null,
      price: null,
      comment: null,
    });
    expect(result.retcodeText).toBe("TRADE_RETCODE_REJECT");
  });
});
