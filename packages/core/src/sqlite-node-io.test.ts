import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { M1_RETENTION_DAYS, retentionCutoff } from "./candle-store.js";
import { openNodeSqliteFile } from "./sqlite-node-io.js";
import type { Candle } from "./types.js";

const MIN = 60_000;
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0);

function candle(ts: number, price: number): Candle {
  return { ts, o: price, h: price + 1, l: price - 1, c: price + 0.5, v: 10, closed: true };
}

describe("openNodeSqliteFile — file goldpulse.db", () => {
  it("file duoc tao khi ghi; dong/mo lai doc dung du lieu", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "subdir", "goldpulse.db");
    expect(existsSync(path)).toBe(false);
    const first = await openNodeSqliteFile(path);
    first.candles.save("XAUUSD", [candle(T0, 4000), candle(T0 + MIN, 4001)]);
    expect(existsSync(path)).toBe(true);
    first.flush();
    first.close();
    const second = await openNodeSqliteFile(path);
    expect(second.candles.get("XAUUSD", T0, T0 + MIN).map((c) => c.ts)).toEqual([T0, T0 + MIN]);
    second.close();
  });

  it("mo file chua tung co tra kho trong; ghi de file rong cu", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const first = await openNodeSqliteFile(path);
    expect(first.candles.symbols()).toEqual([]);
    expect(first.path).toBe(path);
    first.candles.save("XAUUSD", [candle(T0, 4000)]);
    first.close();
    const second = await openNodeSqliteFile(path);
    expect(second.candles.count("XAUUSD")).toBe(1);
    second.close();
  });

  it("prune dinh ky 180 ngay giu lai dung cua so giu", async () => {
    const dir = mkdtempSync(join(tmpdir(), "goldpulse-sqlite-"));
    const path = join(dir, "goldpulse.db");
    const now = T0;
    const cutoff = retentionCutoff(now, M1_RETENTION_DAYS);
    const file = await openNodeSqliteFile(path);
    // Nen ngay tai moc cat (giu lai) + nen cu hon 1 phut (xoa).
    file.candles.save("XAUUSD", [candle(cutoff, 3900), candle(cutoff - MIN, 3899)]);
    expect(file.candles.prune(cutoff)).toBe(1);
    expect(file.candles.get("XAUUSD", cutoff - MIN, cutoff).map((c) => c.ts)).toEqual([cutoff]);
    file.close();
  });
});
