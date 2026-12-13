import { describe, expect, it } from "vitest";
import {
  APP_VERSION,
  checkForUpdate,
  discardPendingUpdate,
  installPendingUpdate,
  type UpdateHandle,
} from "./updater.js";

/**
 * Test adapter updater bang mock — khong can runtime Tauri that,
 * khong can release that, khong goi mang (FR-21, GĐ6 nhom B).
 * Moi test dung handle mock rieng; discardPendingUpdate() don sach
 * handle giu lai giua cac test.
 */

// Ban moi hon APP_VERSION mot minor — khong ghim chuoi version de
// moi lan bump release khong phai sua test nay.
const NEWER_VERSION = APP_VERSION.replace(/\.(\d+)\.\d+$/, (_, m: string) => `.${Number(m) + 1}.0`);

function mockHandle(overrides: Partial<UpdateHandle> = {}): UpdateHandle {
  return {
    version: NEWER_VERSION,
    currentVersion: APP_VERSION,
    notes: "Ghi chu phat hanh mau.",
    date: "2026-12-01T00:00:00Z",
    downloadAndInstall: async (onEvent) => {
      onEvent?.({ event: "Started", data: { contentLength: 1000 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 400 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 600 } });
      onEvent?.({ event: "Finished" });
    },
    close: async () => {
      /* mock: khong co gi de giai phong */
    },
    ...overrides,
  };
}

describe("checkForUpdate", () => {
  it("tra available khi plugin tra ban moi hon, kem notes/date", async () => {
    await discardPendingUpdate();
    const result = await checkForUpdate({
      isTauri: true,
      checkFn: async () => mockHandle(),
    });
    expect(result.status).toBe("available");
    if (result.status === "available") {
      expect(result.update.version).toBe(NEWER_VERSION);
      expect(result.update.currentVersion).toBe(APP_VERSION);
      expect(result.update.notes).toContain("Ghi chu");
      expect(result.update.date).toBe("2026-12-01T00:00:00Z");
    }
    await discardPendingUpdate();
  });

  it("tra up-to-date khi plugin tra null", async () => {
    await discardPendingUpdate();
    const result = await checkForUpdate({ isTauri: true, checkFn: async () => null });
    expect(result).toEqual({ status: "up-to-date", currentVersion: APP_VERSION });
  });

  it("khong hien 'co ban moi' khi version tra ve khong moi hon — phong manifest la", async () => {
    await discardPendingUpdate();
    let closed = false;
    const result = await checkForUpdate({
      isTauri: true,
      checkFn: async () =>
        mockHandle({
          version: "0.1.0",
          close: async () => {
            closed = true;
          },
        }),
    });
    expect(result).toEqual({ status: "up-to-date", currentVersion: APP_VERSION });
    expect(closed).toBe(true);
  });

  it("tra unavailable/not-tauri tren web artifact (khong co runtime Tauri)", async () => {
    await discardPendingUpdate();
    const result = await checkForUpdate({ isTauri: false, checkFn: async () => mockHandle() });
    expect(result).toEqual({ status: "unavailable", reason: "not-tauri" });
  });

  it("tra unavailable/check-failed khi plugin nem loi (vd. chua cau hinh pubkey)", async () => {
    await discardPendingUpdate();
    const result = await checkForUpdate({
      isTauri: true,
      checkFn: async () => {
        throw new Error("pubkey chua cau hinh");
      },
    });
    expect(result).toEqual({ status: "unavailable", reason: "check-failed" });
  });
});

describe("installPendingUpdate", () => {
  it("tai + cai ban da check, bao tien do theo %", async () => {
    await discardPendingUpdate();
    await checkForUpdate({ isTauri: true, checkFn: async () => mockHandle() });
    const events: string[] = [];
    const result = await installPendingUpdate(
      (p) => {
        if (p.phase === "progress") events.push(`progress:${p.percent}%`);
        else events.push(p.phase);
      },
      { isTauri: true },
    );
    expect(result).toEqual({ ok: true });
    expect(events).toEqual(["started", "progress:40%", "progress:100%", "finished"]);
    await discardPendingUpdate();
  });

  it("tu check lai khi chua co handle cho, roi cai", async () => {
    await discardPendingUpdate();
    const result = await installPendingUpdate(undefined, {
      isTauri: true,
      checkFn: async () => mockHandle(),
    });
    expect(result).toEqual({ ok: true });
    await discardPendingUpdate();
  });

  it("tra no-pending-update khi check lai khong thay ban moi", async () => {
    await discardPendingUpdate();
    const result = await installPendingUpdate(undefined, {
      isTauri: true,
      checkFn: async () => null,
    });
    expect(result).toEqual({ ok: false, reason: "no-pending-update" });
  });

  it("tra install-failed khi download nem loi, khong nem ra ngoai", async () => {
    await discardPendingUpdate();
    await checkForUpdate({
      isTauri: true,
      checkFn: async () =>
        mockHandle({
          downloadAndInstall: async () => {
            throw new Error("mat mang khi tai");
          },
        }),
    });
    const result = await installPendingUpdate(undefined, { isTauri: true });
    expect(result).toEqual({ ok: false, reason: "install-failed" });
    await discardPendingUpdate();
  });

  it("tra not-tauri tren web artifact", async () => {
    await discardPendingUpdate();
    const result = await installPendingUpdate(undefined, { isTauri: false });
    expect(result).toEqual({ ok: false, reason: "not-tauri" });
  });
});
