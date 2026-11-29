import { describe, expect, it, vi } from "vitest";
import { InMemoryCredentialStore } from "@goldpulse/providers/src/credentials.js";
import {
  LazyCredentialStore,
  TauriCredentialStore,
  type TauriInvokeFn,
} from "./tauriCredentialStore.js";

/** Toàn bộ test dùng GIÁ TRỊ GIẢ — không bao giờ dùng key thật, không gọi mạng. */
const FAKE_KEY = "FAKE-TWELVE-DATA-KEY-0001";

function recordingInvoke(
  backing: Map<string, string>,
  failCommands?: ReadonlySet<string>,
): { invokeFn: TauriInvokeFn; calls: Array<{ cmd: string; args?: Record<string, unknown> }> } {
  const calls: Array<{ cmd: string; args?: Record<string, unknown> }> = [];
  const invokeFn: TauriInvokeFn = async (cmd, args) => {
    calls.push({ cmd, args });
    if (failCommands?.has(cmd)) throw new Error(`lenh ${cmd} khong ton tai`);
    if (cmd === "credential_backend") return "credential-manager";
    const id = String(args?.["id"] ?? "");
    if (cmd === "credential_get") return backing.get(id) ?? null;
    if (cmd === "credential_has") return backing.has(id);
    if (cmd === "credential_set") {
      backing.set(id, String(args?.["value"] ?? ""));
      return undefined;
    }
    if (cmd === "credential_delete") {
      backing.delete(id);
      return undefined;
    }
    throw new Error(`lenh la: ${cmd}`);
  };
  return { invokeFn, calls };
}

describe("TauriCredentialStore (goi lenh Rust credential_*)", () => {
  it("set/get/has/delete di qua dung lenh + dung id", async () => {
    const backing = new Map<string, string>();
    const { invokeFn, calls } = recordingInvoke(backing);
    const store = new TauriCredentialStore(invokeFn);
    expect(await store.has("twelvedata")).toBe(false);
    await store.set("twelvedata", FAKE_KEY);
    expect(await store.get("twelvedata")).toBe(FAKE_KEY);
    expect(await store.has("twelvedata")).toBe(true);
    await store.delete("twelvedata");
    expect(await store.get("twelvedata")).toBeNull();
    expect(calls.map((c) => c.cmd)).toEqual([
      "credential_has",
      "credential_set",
      "credential_get",
      "credential_has",
      "credential_delete",
      "credential_get",
    ]);
    expect(calls[1]?.args).toEqual({ id: "twelvedata", value: FAKE_KEY });
  });

  it("get tra null khi Rust tra kieu khong phai string", async () => {
    const store = new TauriCredentialStore(async () => 42);
    expect(await store.get("twelvedata")).toBeNull();
  });

  it("set tu choi rong truoc khi invoke (khong goi lenh)", async () => {
    const invokeFn = vi.fn(async () => undefined);
    const store = new TauriCredentialStore(invokeFn);
    await expect(store.set("twelvedata", "   ")).rejects.toThrow();
    expect(invokeFn).not.toHaveBeenCalled();
  });
});

describe("LazyCredentialStore (chon backend + fallback phien)", () => {
  it("Tauri + lenh co mat -> dung backend Tauri, status credential-manager", async () => {
    const backing = new Map<string, string>();
    const { invokeFn } = recordingInvoke(backing);
    const store = new LazyCredentialStore({ invokeFn, isTauri: true });
    expect(store.isDemo).toBe(false);
    await store.set("twelvedata", FAKE_KEY);
    expect(await store.get("twelvedata")).toBe(FAKE_KEY);
    expect(backing.get("twelvedata")).toBe(FAKE_KEY);
    expect(await store.getStatus()).toEqual({
      kind: "credential-manager",
      demo: false,
      backendVerified: true,
    });
  });

  it("Tauri nhung lenh thieu -> fallback bo nho phien, van doc/ghi duoc", async () => {
    const backing = new Map<string, string>();
    const { invokeFn } = recordingInvoke(backing, new Set(["credential_backend"]));
    const store = new LazyCredentialStore({ invokeFn, isTauri: true });
    await store.set("twelvedata", FAKE_KEY);
    expect(await store.get("twelvedata")).toBe(FAKE_KEY);
    // Khong ghi xuong backend Tauri.
    expect(backing.has("twelvedata")).toBe(false);
    expect(await store.getStatus()).toEqual({
      kind: "session",
      demo: false,
      backendVerified: false,
    });
  });

  it("web demo (khong phai Tauri) -> bo nho phien, khong goi invoke", async () => {
    const invokeFn = vi.fn(async () => {
      throw new Error("khong duoc goi");
    });
    const store = new LazyCredentialStore({ invokeFn, isTauri: false });
    expect(store.isDemo).toBe(true);
    await store.set("alltick", "FAKE-ALLTICK-KEY");
    expect(await store.get("alltick")).toBe("FAKE-ALLTICK-KEY");
    expect(invokeFn).not.toHaveBeenCalled();
    expect(await store.getStatus()).toEqual({
      kind: "session",
      demo: true,
      backendVerified: false,
    });
  });

  it("chi xac minh backend 1 lan (credential_backend goi dung 1 lan)", async () => {
    const backing = new Map<string, string>();
    const { invokeFn, calls } = recordingInvoke(backing);
    const store = new LazyCredentialStore({ invokeFn, isTauri: true });
    await store.get("twelvedata");
    await store.get("fred");
    await store.has("oanda");
    expect(calls.filter((c) => c.cmd === "credential_backend")).toHaveLength(1);
  });

  it("InMemoryCredentialStore dung lam fallback: dong phien la mat (doi tuong moi rong)", async () => {
    const first = new InMemoryCredentialStore();
    await first.set("fred", "FAKE-FRED-KEY");
    const second = new InMemoryCredentialStore();
    expect(await second.get("fred")).toBeNull();
  });
});
