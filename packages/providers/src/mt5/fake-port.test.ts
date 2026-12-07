import { describe, expect, it } from "vitest";
import { EA_NOT_CONNECTED_MESSAGE, FakePort } from "./fake-port.js";
import type { Mt5Envelope } from "./protocol.js";

describe("FakePort", () => {
  it("send ghi lai dong; emitLine dua dong ve cho subscriber", async () => {
    const port = new FakePort();
    const received: string[] = [];
    port.onLine((line) => {
      received.push(line);
    });
    await port.send('{"protocol":1}');
    expect(port.sentLines).toEqual(['{"protocol":1}']);
    expect(port.sentCount).toBe(1);
    port.emitLine('{"protocol":1,"type":"HELLO"}');
    expect(received).toEqual(['{"protocol":1,"type":"HELLO"}']);
  });

  it("autoRespond: tra loi request (echo id) o microtask sau", async () => {
    const port = new FakePort();
    const received: Mt5Envelope[] = [];
    port.onLine((line) => {
      received.push(JSON.parse(line) as Mt5Envelope);
    });
    port.autoRespond = (req) => ({
      protocol: 1,
      id: req.id,
      type: "SYMBOLS",
      auth: "tok",
      payload: { symbols: ["XAUUSD"] },
    });
    await port.send(
      JSON.stringify({ protocol: 1, id: "req-1", type: "GET_SYMBOLS", auth: "tok", payload: {} }),
    );
    expect(received).toHaveLength(1);
    expect(received[0]?.id).toBe("req-1");
    expect((received[0]?.payload as { symbols: string[] }).symbols).toEqual(["XAUUSD"]);
  });

  it("autoRespond null -> khong tra loi", async () => {
    const port = new FakePort();
    const received: string[] = [];
    port.onLine((line) => {
      received.push(line);
    });
    port.autoRespond = null;
    await port.send(
      JSON.stringify({ protocol: 1, id: "req-1", type: "GET_SYMBOLS", auth: "tok", payload: {} }),
    );
    expect(received).toHaveLength(0);
  });

  it("mat ket noi -> send reject EA_NOT_CONNECTED; noi lai -> gui duoc", async () => {
    const port = new FakePort();
    expect(port.isConnected()).toBe(true);
    port.setConnected(false);
    expect(port.isConnected()).toBe(false);
    await expect(port.send("{}")).rejects.toThrow(EA_NOT_CONNECTED_MESSAGE);
    port.setConnected(true);
    await port.send("{}");
    expect(port.sentCount).toBe(1);
  });

  it("setFailSend: loi tiem vao chi ap dung 1 lan", async () => {
    const port = new FakePort();
    port.setFailSend(new Error("socket chet"));
    await expect(port.send("{}")).rejects.toThrow("socket chet");
    await port.send("{}");
    expect(port.sentCount).toBe(1);
  });

  it("unlisten: huy dang ky thi khong nhan dong nua", async () => {
    const port = new FakePort();
    const received: string[] = [];
    const unlisten = port.onLine((line) => {
      received.push(line);
    });
    unlisten();
    port.emitLine("x");
    expect(received).toHaveLength(0);
  });
});
