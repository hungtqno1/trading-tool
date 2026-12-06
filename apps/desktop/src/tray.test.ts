import { describe, expect, it, vi } from "vitest";
import { createTraySync } from "./tray.js";

describe("syncTrayAlertCount (GD5 nhom D)", () => {
  it("goi lenh set_tray_alert_count voi dung count khi so doi", async () => {
    const invokeFn = vi.fn(async () => undefined);
    const sync = createTraySync({ invokeFn, isTauri: true });
    expect(await sync(0, "vi")).toBe(true);
    expect(await sync(3, "vi")).toBe(true);
    expect(invokeFn).toHaveBeenCalledTimes(2);
    expect(invokeFn).toHaveBeenNthCalledWith(1, "set_tray_alert_count", { count: 0, lang: "vi" });
    expect(invokeFn).toHaveBeenNthCalledWith(2, "set_tray_alert_count", { count: 3, lang: "vi" });
  });

  it("khong goi lai khi so khong doi (dedupe)", async () => {
    const invokeFn = vi.fn(async () => undefined);
    const sync = createTraySync({ invokeFn, isTauri: true });
    await sync(2, "vi");
    expect(await sync(2, "vi")).toBe(false);
    expect(await sync(2, "vi")).toBe(false);
    expect(invokeFn).toHaveBeenCalledTimes(1);
  });

  it("web artifact (khong phai Tauri) thi khong goi invoke", async () => {
    const invokeFn = vi.fn(async () => undefined);
    const sync = createTraySync({ invokeFn, isTauri: false });
    expect(await sync(5, "vi")).toBe(false);
    expect(invokeFn).not.toHaveBeenCalled();
  });

  it("doi ngon ngu thi goi lai du so khong doi (menu tray dich lai, Bug 2)", async () => {
    const invokeFn = vi.fn(async () => undefined);
    const sync = createTraySync({ invokeFn, isTauri: true });
    expect(await sync(2, "vi")).toBe(true);
    expect(await sync(2, "vi")).toBe(false);
    expect(await sync(2, "en")).toBe(true);
    expect(invokeFn).toHaveBeenCalledTimes(2);
    expect(invokeFn).toHaveBeenNthCalledWith(2, "set_tray_alert_count", { count: 2, lang: "en" });
  });

  it("invoke loi (ban build cu chua co lenh) thi tra false va thu lai lan sau", async () => {
    const invokeFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("lenh khong ton tai"))
      .mockResolvedValue(undefined);
    const sync = createTraySync({ invokeFn, isTauri: true });
    expect(await sync(1, "vi")).toBe(false);
    expect(await sync(1, "vi")).toBe(true);
    expect(invokeFn).toHaveBeenCalledTimes(2);
  });
});
