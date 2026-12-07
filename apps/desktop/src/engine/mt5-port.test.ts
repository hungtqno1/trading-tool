import { describe, expect, it } from "vitest";
import { TauriMt5ServerPort, type TauriListenFn } from "./mt5-port.js";

/** Listen gia: ghi lai handler theo ten event de test phat event tay. */
function makeListen(): {
  listenFn: TauriListenFn;
  handlers: Map<string, (event: { payload: unknown }) => void>;
  calls: string[];
} {
  const handlers = new Map<string, (event: { payload: unknown }) => void>();
  const calls: string[] = [];
  const listenFn = (async <T>(event: string, handler: (e: { payload: T }) => void) => {
    calls.push(event);
    handlers.set(event, handler as (event: { payload: unknown }) => void);
    return () => {
      handlers.delete(event);
    };
  }) as TauriListenFn;
  return { listenFn, handlers, calls };
}

describe("TauriMt5ServerPort", () => {
  it("send: goi invoke mt5_send voi dung message; loi EA_NOT_CONNECTED duoc giu nguyen", async () => {
    const invoked: Array<{ cmd: string; args: Record<string, unknown> | undefined }> = [];
    const port = new TauriMt5ServerPort({
      invokeFn: async (cmd, args) => {
        invoked.push({ cmd, args });
      },
    });
    await port.send('{"protocol":1}');
    expect(invoked).toEqual([{ cmd: "mt5_send", args: { message: '{"protocol":1}' } }]);

    const failing = new TauriMt5ServerPort({
      invokeFn: async () => {
        throw new Error("EA_NOT_CONNECTED");
      },
    });
    await expect(failing.send("x")).rejects.toThrow("EA_NOT_CONNECTED");

    const otherFail = new TauriMt5ServerPort({
      invokeFn: async () => {
        throw new Error("command not found: mt5_send");
      },
    });
    await expect(otherFail.send("x")).rejects.toThrow("command not found");
  });

  it("start: dang ky mt5-message + mt5-status 1 lan; dong toi subscriber", async () => {
    const { listenFn, handlers, calls } = makeListen();
    const port = new TauriMt5ServerPort({ listenFn });
    const received: string[] = [];
    port.onLine((line) => {
      received.push(line);
    });
    await port.start();
    await port.start(); // goi lai la no-op
    expect(calls).toEqual(["mt5-message", "mt5-status"]);
    handlers.get("mt5-message")?.({ payload: { line: '{"type":"HELLO"}' } });
    expect(received).toEqual(['{"type":"HELLO"}']);
    expect(port.isConnected()).toBe(false);
  });

  it("mt5-status: cap nhat connected + lastStatus", async () => {
    const { listenFn, handlers } = makeListen();
    const port = new TauriMt5ServerPort({ listenFn });
    await port.start();
    handlers.get("mt5-status")?.({
      payload: {
        connected: true,
        eaVersion: "1.0.0",
        accountLogin: "123456",
        lastPingAtMs: 1796600000000,
        reason: null,
      },
    });
    expect(port.isConnected()).toBe(true);
    expect(port.getLastStatus()).toEqual({
      connected: true,
      eaVersion: "1.0.0",
      accountLogin: "123456",
      lastPingAtMs: 1796600000000,
      reason: null,
    });
    handlers.get("mt5-status")?.({
      payload: {
        connected: false,
        eaVersion: null,
        accountLogin: null,
        lastPingAtMs: null,
        reason: "HEARTBEAT_TIMEOUT",
      },
    });
    expect(port.isConnected()).toBe(false);
    expect(port.getLastStatus()?.reason).toBe("HEARTBEAT_TIMEOUT");
  });

  it("stop: huy listen; onLine unlisten dung", async () => {
    const { listenFn, handlers } = makeListen();
    const port = new TauriMt5ServerPort({ listenFn });
    const received: string[] = [];
    const unlisten = port.onLine((line) => {
      received.push(line);
    });
    await port.start();
    unlisten();
    handlers.get("mt5-message")?.({ payload: { line: "x" } });
    expect(received).toHaveLength(0);
    port.stop();
    expect(handlers.size).toBe(0);
  });
});
