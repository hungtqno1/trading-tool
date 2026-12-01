import { describe, expect, it } from "vitest";
import { KillSwitch, MemoryKillSwitchStore } from "./kill-switch.js";

describe("KillSwitch — mặc định", () => {
  it("chưa từng lưu trạng thái thì isOn = false", () => {
    const store = new MemoryKillSwitchStore();
    expect(new KillSwitch(store).isOn()).toBe(false);
    expect(new KillSwitch(store).getState()).toBeNull();
  });
});

describe("KillSwitch — enable/disable", () => {
  it("enable → isOn true, lưu đủ trường", () => {
    const store = new MemoryKillSwitchStore();
    const killSwitch = new KillSwitch(store);
    killSwitch.enable("nguyễn", "Thị trường biến động mạnh", 1000);
    expect(killSwitch.isOn()).toBe(true);
    expect(killSwitch.getState()).toEqual({
      enabled: true,
      enabledAtMs: 1000,
      enabledBy: "nguyễn",
      reason: "Thị trường biến động mạnh",
    });
  });

  it("enable không truyền nowMs/reason → enabledAtMs/reason null", () => {
    const store = new MemoryKillSwitchStore();
    const killSwitch = new KillSwitch(store);
    killSwitch.enable("admin");
    expect(killSwitch.getState()).toEqual({
      enabled: true,
      enabledAtMs: null,
      enabledBy: "admin",
      reason: null,
    });
  });

  it("disable → isOn false, xóa thời gian + lý do bật", () => {
    const store = new MemoryKillSwitchStore();
    const killSwitch = new KillSwitch(store);
    killSwitch.enable("nguyễn", "Khẩn cấp", 1000);
    killSwitch.disable("nguyễn", 2000);
    expect(killSwitch.isOn()).toBe(false);
    expect(killSwitch.getState()).toEqual({
      enabled: false,
      enabledAtMs: null,
      enabledBy: "nguyễn",
      reason: null,
    });
  });
});

describe("KillSwitch — bền vững qua restart (cùng store)", () => {
  it("tạo instance mới cùng store vẫn nhớ trạng thái BẬT", () => {
    const store = new MemoryKillSwitchStore();
    const first = new KillSwitch(store);
    first.enable("nguyễn", "Test restart", 5000);
    // Giả lập restart app: instance mới, cùng store bền vững.
    const afterRestart = new KillSwitch(store);
    expect(afterRestart.isOn()).toBe(true);
    expect(afterRestart.getState()?.enabledAtMs).toBe(5000);
  });

  it("disable rồi restart thì vẫn nhớ trạng thái TẮT", () => {
    const store = new MemoryKillSwitchStore();
    const first = new KillSwitch(store);
    first.enable("nguyễn", "Khẩn cấp", 1000);
    first.disable("nguyễn");
    const afterRestart = new KillSwitch(store);
    expect(afterRestart.isOn()).toBe(false);
  });

  it("store trả về bản sao — sửa state lấy ra không làm đổi store", () => {
    const store = new MemoryKillSwitchStore();
    const killSwitch = new KillSwitch(store);
    killSwitch.enable("nguyễn", "Lý do", 1000);
    const state = killSwitch.getState();
    if (state !== null) {
      state.enabled = false;
    }
    expect(killSwitch.isOn()).toBe(true);
  });
});
