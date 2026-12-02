import { describe, expect, it } from "vitest";
import { loadSqlJs, utcDayKey } from "@goldpulse/core";
import { computeAlertStats } from "@goldpulse/alerts";
import type { AlertLogEntry } from "@goldpulse/alerts";
import type { Candle } from "@goldpulse/core";
import { openDesktopStorage, type OpenDesktopStorageOptions } from "./sqlite-store.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0);

function candle(ts: number, price: number): Candle {
  return { ts, o: price, h: price + 1, l: price - 1, c: price + 0.5, v: 10, closed: true };
}

function alertEntry(id: string, stage: AlertLogEntry["stage"]): AlertLogEntry {
  return {
    id,
    ruleId: "r1",
    stage,
    barTs: 1000,
    firedAt: 1500,
    price: 100,
    deliveredChannels: [],
    symbol: "XAUUSD",
    side: "BUY",
    timeframe: "M9",
  };
}

/** Backend gia lap lenh Tauri db_read/db_write bang bien bo nho. */
function fakeTauriBackend(): {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
  hasFile: () => boolean;
} {
  let bytes: Uint8Array | null = null;
  return {
    invoke: async (cmd, args) => {
      if (cmd === "db_read") return bytes === null ? null : Array.from(bytes);
      if (cmd === "db_write") {
        const raw = (args as { bytes: number[] }).bytes;
        bytes = new Uint8Array(raw);
        return undefined;
      }
      throw new Error(`lenh khong co: ${cmd}`);
    },
    hasFile: () => bytes !== null,
  };
}

function tauriOpts(
  backend: ReturnType<typeof fakeTauriBackend>,
  extra: Partial<OpenDesktopStorageOptions> = {},
): OpenDesktopStorageOptions {
  return {
    isTauri: true,
    invokeFn: backend.invoke,
    // Node khong can wasm URL: loadSqlJs mac dinh tu tim file wasm.
    loadSqlJsFn: () => loadSqlJs(),
    wasmUrl: "khong-dung-trong-node",
    debounceMs: 0,
    nowMs: T0,
    ...extra,
  };
}

describe("openDesktopStorage — chon kho theo moi truong", () => {
  it("ban web (khong Tauri) -> bo nho tam, ghi chu ro rang", async () => {
    const storage = await openDesktopStorage({ isTauri: false });
    expect(storage.durable).toBe(false);
    expect(storage.note).toContain("bản web");
    expect(storage.candles.count("XAUUSD")).toBe(0);
    expect(storage.alertLog.list()).toEqual([]);
    storage.candles.save("XAUUSD", [candle(T0, 4000)]);
    expect(storage.candles.count("XAUUSD")).toBe(1);
    await storage.flush();
    storage.close();
  });

  it("Tauri loi doc file -> fallback bo nho, ghi chu kem ly do", async () => {
    const storage = await openDesktopStorage({
      isTauri: true,
      invokeFn: async () => {
        throw new Error("db_read that bai");
      },
      loadSqlJsFn: () => loadSqlJs(),
      wasmUrl: "khong-dung-trong-node",
    });
    expect(storage.durable).toBe(false);
    expect(storage.note).toContain("Không mở được SQLite");
    expect(storage.note).toContain("db_read that bai");
    storage.close();
  });
});

describe("openDesktopStorage — kho ben qua restart (gia lap Tauri)", () => {
  it("nen + alert event con nguyen sau dong/mo lai; thong ke GD5 khong reset", async () => {
    const backend = fakeTauriBackend();
    const first = await openDesktopStorage(tauriOpts(backend));
    expect(first.durable).toBe(true);
    expect(first.note).toContain("goldpulse.db");
    first.candles.save("XAUUSD", [candle(T0, 4000), candle(T0 + MIN, 4001)]);
    first.alertLog.add(alertEntry("r1-PRE-1000", "PRE"));
    first.alertLog.add(alertEntry("r1-CONFIRM-1000", "CONFIRM"));
    first.alertLog.add(alertEntry("r1-PRE-2000", "PRE"));
    first.alertLog.add(alertEntry("r1-CANCEL-2000", "CANCEL"));
    const statsBefore = computeAlertStats(first.alertLog.list());
    await first.flush();
    expect(backend.hasFile()).toBe(true);
    first.close();

    const second = await openDesktopStorage(tauriOpts(backend));
    expect(second.durable).toBe(true);
    expect(second.candles.count("XAUUSD")).toBe(2);
    expect(second.candles.get("XAUUSD", T0, T0 + MIN).map((c) => c.c)).toEqual([4000.5, 4001.5]);
    expect(second.alertLog.list()).toHaveLength(4);
    expect(computeAlertStats(second.alertLog.list())).toEqual(statsBefore);
    expect(computeAlertStats(second.alertLog.list()).byStage).toEqual({
      pre: 2,
      confirmed: 1,
      cancelled: 1,
    });
    await second.flush();
    second.close();
  });

  it("mo lai prune nen cu hon 180 ngay (ghi chu bao so nen da don)", async () => {
    const backend = fakeTauriBackend();
    const first = await openDesktopStorage(tauriOpts(backend, { nowMs: T0 }));
    const oldTs = T0 - 200 * 86_400_000;
    first.candles.save("XAUUSD", [candle(oldTs, 3900), candle(T0, 4000)]);
    await first.flush();
    first.close();

    // Mo lai o thoi diem T0: moc 180 ngay = T0 - 180d, nen 200d bi don.
    const second = await openDesktopStorage(tauriOpts(backend, { nowMs: T0 }));
    expect(second.candles.count("XAUUSD")).toBe(1);
    expect(second.candles.get("XAUUSD", oldTs, oldTs)).toEqual([]);
    expect(second.note).toContain("Đã dọn 1 nến");
    await second.flush();
    second.close();
  });

  it("debounce: ghi xong chua flush thi file chua co; flush thi co", async () => {
    const backend = fakeTauriBackend();
    const storage = await openDesktopStorage(tauriOpts(backend, { debounceMs: 60_000 }));
    storage.candles.save("XAUUSD", [candle(T0, 4000)]);
    expect(backend.hasFile()).toBe(false);
    await storage.flush();
    expect(backend.hasFile()).toBe(true);
    storage.close();
  });

  it("mo lai prune nhat ky credit cu hon 30 ngay, giu ngay trong 30 ngay (V11-3 L-07)", async () => {
    const backend = fakeTauriBackend();
    const day = (daysAgo: number) => utcDayKey(T0 - daysAgo * 86_400_000);
    const first = await openDesktopStorage(tauriOpts(backend, { nowMs: T0 }));
    first.creditUsage.save("twelvedata", day(35), 10); // cu hon 30 ngay -> xoa
    first.creditUsage.save("twelvedata", day(30), 11); // moc 30 ngay -> xoa
    first.creditUsage.save("twelvedata", day(29), 12); // moc giu (hom nay + 29) -> giu
    first.creditUsage.save("twelvedata", day(5), 20);
    first.creditUsage.save("twelvedata", day(0), 30);
    await first.flush();
    first.close();

    // Mo lai o thoi diem T0: prune chay o open, cutoff = ngay T0 - 29d.
    const second = await openDesktopStorage(tauriOpts(backend, { nowMs: T0 }));
    expect(second.creditUsage.load("twelvedata", day(35))).toBe(0);
    expect(second.creditUsage.load("twelvedata", day(30))).toBe(0);
    expect(second.creditUsage.load("twelvedata", day(29))).toBe(12);
    expect(second.creditUsage.load("twelvedata", day(5))).toBe(20);
    expect(second.creditUsage.load("twelvedata", day(0))).toBe(30);
    await second.flush();
    second.close();
  });
});
