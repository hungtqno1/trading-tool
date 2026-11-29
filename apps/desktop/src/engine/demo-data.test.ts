import { describe, expect, it } from "vitest";
import { parseCsvCandles } from "./demo-data.js";

describe("parseCsvCandles", () => {
  it("parse dung CSV hop le, bo header va dong trong", () => {
    const text = [
      "ts,open,high,low,close,volume",
      "1700000000000,100,101,99,100.5,10",
      "",
      "1700000060000,100.5,102,100,101,12",
    ].join("\n");
    const out = parseCsvCandles(text);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({
      ts: 1700000000000,
      o: 100,
      h: 101,
      l: 99,
      c: 100.5,
      v: 10,
      closed: true,
    });
    expect(out[1]?.ts).toBe(1700000060000);
  });

  it("dong thieu cot thi throw kem so dong", () => {
    const text = [
      "ts,open,high,low,close,volume",
      "1700000000000,100,101,99,100.5,10",
      "1700000060000,100.5,102,100",
    ].join("\n");
    expect(() => parseCsvCandles(text)).toThrow(/Dong 3/);
  });

  it("dong chua so khong hop le thi throw kem so dong", () => {
    const text = ["ts,open,high,low,close,volume", "1700000000000,100,101,99,abc,10"].join("\n");
    expect(() => parseCsvCandles(text)).toThrow(/Dong 2/);
  });
});
