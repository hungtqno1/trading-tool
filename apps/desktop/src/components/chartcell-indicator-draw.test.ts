/**
 * HOTFIX #3 — Tái hiện Bug 2 (thêm chỉ báo không vẽ lên chart).
 *
 * Founder (22:07): bấm "Thêm" thì chỉ báo CÓ vào danh sách, nhưng KHÔNG vẽ
 * lên chart; chart đã hiện nhiều nến (preload hotfix #2 chạy tốt).
 *
 * Test này mô phỏng đúng luồng dữ liệu của effect vẽ chỉ báo trong
 * ChartCell.tsx (nhánh structural): createIndicatorEngine(def, params mặc
 * định từ registry) -> engine.advance(candles) -> toLineData/toHistogramData
 * (bản sao đúng logic ở ChartCell.tsx:142-165, vì 2 hàm đó không export).
 * Nến giả lập đúng bản live thật: 5000 nến M1, giá quanh 3666 (XAUUSD),
 * tất cả đã đóng trừ nến cuối đang chạy.
 *
 * Phân biệt 3 nghi vấn của parent:
 *  (a) engine.advance(candles) throw rồi bị nuốt ở `catch { continue; }`
 *  (b) pane không có chiều cao / không hiện (lớp React/effect — test Node
 *      KHÔNG kiểm được, xem ghi chú cuối file)
 *  (c) toLineData/toHistogramData trả về rỗng
 * Nếu test này XANH (advance không throw, data đầy giá trị) thì (a) và (c)
 * bị loại ở tầng dữ liệu — lỗi còn lại chỉ có thể ở tầng React/effect (b)
 * hoặc ở lightweight-charts. Nếu test ĐỎ thì đó chính là nguyên nhân.
 */
import { describe, expect, it } from "vitest";
import type { Candle } from "@goldpulse/core";
import { createIndicatorEngine, getDef, getIndicator } from "@goldpulse/indicators";
import type { IndicatorSeriesPoint } from "@goldpulse/indicators";
import { tickNeedsReload } from "./ChartCell.js";

/** Bản sao đúng logic toLineData (ChartCell.tsx:142-152) — chỉ lấy giá trị. */
function lineValues(points: readonly IndicatorSeriesPoint[], key: string): (number | null)[] {
  return points.map((p) => {
    const v = p.values[key];
    return v === null || v === undefined ? null : v;
  });
}

function makeCandles(n: number, startTs: number, stepMs: number): Candle[] {
  const out: Candle[] = [];
  let price = 3666;
  let seed = 123456789;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648 - 0.5;
  };
  for (let i = 0; i < n; i++) {
    const o = price;
    const c = o + rnd() * 2;
    const h = Math.max(o, c) + rnd() * 0.5;
    const l = Math.min(o, c) - rnd() * 0.5;
    out.push({
      ts: startTs + i * stepMs,
      o,
      h,
      l,
      c,
      v: 10,
      closed: i < n - 1, // tất cả đã đóng trừ nến cuối đang chạy
    });
    price = c;
  }
  return out;
}

const T0 = Date.UTC(2026, 10, 30, 0, 0, 0);

describe("HOTFIX #3 — Bug 2: du lieu ve chi bao (RSI 14 / SMA 20, 5000 nen)", () => {
  it("SMA 20: advance khong throw, co gia tri ve duoc tren hau het nen", () => {
    const candles = makeCandles(5000, T0, 60_000);
    const meta = getIndicator("sma");
    const def = getDef("sma");
    expect(meta).toBeDefined();
    expect(def).toBeDefined();
    expect(meta?.placement).toBe("overlay");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    const { points } = engine.advance(candles);
    expect(points.length).toBe(5000);
    const values = lineValues(points, "value");
    const nonNull = values.filter((v) => v !== null).length;
    // Warmup 20 nen: 4980/5000 diem co gia tri; duong SMA phai ve duoc.
    expect(nonNull).toBeGreaterThan(4900);
    expect(values[values.length - 1]).not.toBeNull();
  });

  it("RSI 14: advance khong throw, value + ma deu co gia tri", () => {
    const candles = makeCandles(5000, T0, 60_000);
    const meta = getIndicator("rsi");
    const def = getDef("rsi");
    expect(meta).toBeDefined();
    expect(def).toBeDefined();
    expect(meta?.placement).toBe("pane");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    const { points } = engine.advance(candles);
    expect(points.length).toBe(5000);
    const values = lineValues(points, "value");
    const ma = lineValues(points, "ma");
    expect(values.filter((v) => v !== null).length).toBeGreaterThan(4900);
    expect(ma.filter((v) => v !== null).length).toBeGreaterThan(4900);
    // RSI nam trong [0, 100].
    for (const v of values) {
      if (v !== null) expect(v).toBeGreaterThanOrEqual(0);
      if (v !== null) expect(v).toBeLessThanOrEqual(100);
    }
  });

  it("Duong tick: advance lan 2 (them 1 nen moi) chi tra diem moi, khong throw", () => {
    const candles = makeCandles(5000, T0, 60_000);
    const meta = getIndicator("sma");
    const def = getDef("sma");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    const first = engine.advance(candles);
    expect(first.points.length).toBe(5000);
    const last = candles[candles.length - 1];
    const next = [
      ...candles.slice(0, -1),
      { ...(last as Candle), closed: true },
      {
        ts: (last as Candle).ts + 60_000,
        o: (last as Candle).c,
        h: (last as Candle).c + 0.5,
        l: (last as Candle).c - 0.5,
        c: (last as Candle).c + 0.2,
        v: 5,
        closed: false,
      } satisfies Candle,
    ];
    const second = engine.advance(next);
    // Chi 2 diem moi: nen vua dong + nen chay moi (checksum khop -> khong reset).
    expect(second.points.length).toBe(2);
    expect(lineValues(second.points, "value").every((v) => v !== null)).toBe(true);
  });

  it("Warmup: chart chi co 1 nen live thi SMA 20 / RSI 14 tinh ra null (ghi nhan, khong phai loi o ban nay)", () => {
    const candles = makeCandles(1, T0, 60_000);
    const smaMeta = getIndicator("sma");
    const smaDef = getDef("sma");
    const sma = createIndicatorEngine(
      smaDef as Parameters<typeof createIndicatorEngine>[0],
      smaMeta?.defaults as Record<string, number | string>,
    );
    expect(lineValues(sma.advance(candles).points, "value")).toEqual([null]);
    const rsiMeta = getIndicator("rsi");
    const rsiDef = getDef("rsi");
    const rsi = createIndicatorEngine(
      rsiDef as Parameters<typeof createIndicatorEngine>[0],
      rsiMeta?.defaults as Record<string, number | string>,
    );
    expect(lineValues(rsi.advance(candles).points, "value")).toEqual([null]);
  });
});

describe("HOTFIX #3 — Bug 2: tickNeedsReload (duong tick trong ChartCell)", () => {
  // Moc thoi gian: T_LAST = nen chay cuoi da xu ly; T_FIRST = nen dau lich su.
  const T_FIRST = T0;
  const T_LAST = T0 + 4999 * 60_000;
  const T_NEW = T_LAST + 60_000;

  it("Diem chay cap nhat (cung moc voi diem cuoi) -> update, KHONG reload", () => {
    // Tick binh thuong: nen chay T_LAST cap nhat gia — setData o day se xoa
    // ca duong chi con 1 diem. Day chinh la Bug 2.
    expect(tickNeedsReload(T_LAST, T_LAST, T_LAST)).toBe(false);
  });

  it("Nen moi dong + nen chay moi -> update tung diem, KHONG reload", () => {
    // advance tra [nen vua dong T_LAST, nen chay moi T_NEW]; diem dau tien
    // co moc bang moc da xu ly — van la cap nhat thuong, khong phai reset.
    expect(tickNeedsReload(T_LAST, T_LAST, T_LAST)).toBe(false);
    expect(tickNeedsReload(T_NEW, T_LAST, T_LAST)).toBe(false);
  });

  it("Engine reset that (lich su bi patch, diem moi bat dau tu nen dau) -> reload", () => {
    expect(tickNeedsReload(T_FIRST, T_LAST, T_LAST)).toBe(true);
  });

  it("Lan tick dau tien (chua xu ly diem nao) -> update", () => {
    expect(tickNeedsReload(T_LAST, -Infinity, -Infinity)).toBe(false);
  });

  it("Chuoi day du (trieu chung 3): structural 5000 diem -> tick chay -> series van du 5000 diem", () => {
    // Tai hien dung trinh tu that: them SMA 20 (structural ve duong day du),
    // roi tick moi ve (nen chay cap nhat gia). Voi loi cu, tick nay bi nhan
    // nham thanh reset -> setData chi 1 diem -> duong tu bien mat.
    const candles = makeCandles(5000, T0, 60_000);
    const meta = getIndicator("sma");
    const def = getDef("sma");
    const engine = createIndicatorEngine(
      def as Parameters<typeof createIndicatorEngine>[0],
      meta?.defaults as Record<string, number | string>,
    );
    const first = engine.advance(candles);
    let series = lineValues(first.points, "value");
    expect(series.filter((v) => v !== null).length).toBeGreaterThan(4900);
    const lastProcessed = first.points[first.points.length - 1]?.time ?? -Infinity;
    const lastSeriesTime = lastProcessed; // diem cuoi co gia tri (da qua warmup)
    const last = candles[candles.length - 1] as Candle;
    const tickCandles = [...candles.slice(0, -1), { ...last, c: last.c + 0.3 }];
    const second = engine.advance(tickCandles);
    expect(second.points.length).toBe(1);
    const firstTime = second.points[0]?.time ?? Infinity;
    // Quyet dinh dung: update, KHONG reload.
    expect(tickNeedsReload(firstTime, lastProcessed, lastSeriesTime)).toBe(false);
    // Mo phong update(): chi cap nhat diem cuoi, series van du 5000 diem.
    series = [...series.slice(0, -1), second.points[0]?.values["value"] ?? null];
    expect(series.length).toBe(5000);
    expect(series.filter((v) => v !== null).length).toBeGreaterThan(4900);
  });
});
