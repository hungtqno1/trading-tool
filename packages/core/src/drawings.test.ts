import { describe, expect, it } from "vitest";
import {
  DRAWINGS_STORAGE_KEY,
  createDrawingId,
  deleteAllDrawingsFor,
  deleteDrawingById,
  drawingsFor,
  fibPrices,
  loadDrawings,
  measureInfo,
  resolveDrawingClickAction,
  saveDrawings,
  type Drawing,
  type DrawingStorage,
} from "./drawings.js";

/** Storage giả trong bộ nhớ — không cần DOM/localStorage thật. */
function makeFakeStorage(initial?: Record<string, string>): DrawingStorage {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

const p = (time: number, price: number) => ({ time, price });

describe("fibPrices", () => {
  it("muc 0 tai p1, muc 1 tai p0; cac muc giua tinh tay", () => {
    // p0 = 100 (dinh), p1 = 80 (day): bien do 20.
    const levels = fibPrices(p(0, 100), p(10, 80));
    expect(levels.map((l) => l.level)).toEqual([0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]);
    const byLevel = new Map(levels.map((l) => [l.level, l.price]));
    expect(byLevel.get(0)).toBe(80);
    expect(byLevel.get(0.236)).toBeCloseTo(84.72, 10);
    expect(byLevel.get(0.382)).toBeCloseTo(87.64, 10);
    expect(byLevel.get(0.5)).toBe(90);
    expect(byLevel.get(0.618)).toBeCloseTo(92.36, 10);
    expect(byLevel.get(0.786)).toBeCloseTo(95.72, 10);
    expect(byLevel.get(1)).toBe(100);
  });

  it("doan giam: muc 0.5 nam giua hai dau", () => {
    const levels = fibPrices(p(0, 50), p(10, 150));
    const byLevel = new Map(levels.map((l) => [l.level, l.price]));
    expect(byLevel.get(0)).toBe(150);
    expect(byLevel.get(0.5)).toBe(100);
    expect(byLevel.get(1)).toBe(50);
  });
});

describe("measureInfo", () => {
  it("tinh tay: diff, %, so nen, thoi gian", () => {
    // 9 nen M1 (60_000 ms/nen), gia 100 -> 105.
    const info = measureInfo(p(0, 100), p(540_000, 105), 60_000);
    expect(info.priceDiff).toBe(5);
    expect(info.pct).toBe(5);
    expect(info.bars).toBe(9);
    expect(info.timeMs).toBe(540_000);
  });

  it("gia giam cho diff am; thu tu hai diem khong anh huong bars/timeMs", () => {
    const a = measureInfo(p(0, 200), p(180_000, 190), 60_000);
    expect(a.priceDiff).toBe(-10);
    expect(a.pct).toBe(-5);
    expect(a.bars).toBe(3);
    const b = measureInfo(p(180_000, 190), p(0, 200), 60_000);
    expect(b.bars).toBe(3);
    expect(b.timeMs).toBe(180_000);
  });

  it("bars lam tron: 2.4 -> 2, 2.6 -> 3", () => {
    expect(measureInfo(p(0, 100), p(144_000, 100), 60_000).bars).toBe(2);
    expect(measureInfo(p(0, 100), p(156_000, 100), 60_000).bars).toBe(3);
  });

  it("p0.price = 0 thi pct = 0 (khong chia cho 0); timeframeMs khong hop le thi throw", () => {
    expect(measureInfo(p(0, 0), p(60_000, 10), 60_000).pct).toBe(0);
    expect(() => measureInfo(p(0, 100), p(60_000, 101), 0)).toThrow();
    expect(() => measureInfo(p(0, 100), p(60_000, 101), -60_000)).toThrow();
  });
});

describe("loadDrawings / saveDrawings", () => {
  const sample: Drawing[] = [
    {
      id: "dr-1",
      type: "hline",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(1000, 2650)],
      color: "#2962FF",
      createdAt: 1000,
    },
    {
      id: "dr-2",
      type: "text",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(2000, 2660)],
      text: "Khang cu",
      color: "#2962FF",
      createdAt: 2000,
    },
  ];

  it("save roi load tra lai dung danh sach; dung dung key goldpulse.drawings.v1", () => {
    const storage = makeFakeStorage();
    saveDrawings(storage, sample);
    expect(loadDrawings(storage)).toEqual(sample);
    expect(storage.getItem(DRAWINGS_STORAGE_KEY)).toBe(JSON.stringify(sample));
  });

  it("chua co gi -> []; JSON hong -> []; JSON khong phai mang -> []", () => {
    expect(loadDrawings(makeFakeStorage())).toEqual([]);
    expect(loadDrawings(makeFakeStorage({ [DRAWINGS_STORAGE_KEY]: "{hong" }))).toEqual([]);
    expect(loadDrawings(makeFakeStorage({ [DRAWINGS_STORAGE_KEY]: '{"id":"x"}' }))).toEqual([]);
  });

  it("bo qua phan tu khong hop le, giu lai phan tu dung", () => {
    const mixed = JSON.stringify([...sample, { id: "x", type: "khong-co" }]);
    expect(loadDrawings(makeFakeStorage({ [DRAWINGS_STORAGE_KEY]: mixed }))).toEqual(sample);
  });
});

describe("drawingsFor", () => {
  it("loc dung symbol + timeframe", () => {
    const list: Drawing[] = [
      {
        id: "a",
        type: "hline",
        symbol: "XAUUSD",
        timeframe: "M9",
        points: [p(0, 1)],
        color: "#2962FF",
        createdAt: 1,
      },
      {
        id: "b",
        type: "hline",
        symbol: "XAUUSD",
        timeframe: "M15",
        points: [p(0, 1)],
        color: "#2962FF",
        createdAt: 1,
      },
      {
        id: "c",
        type: "hline",
        symbol: "BTCUSDT",
        timeframe: "M9",
        points: [p(0, 1)],
        color: "#2962FF",
        createdAt: 1,
      },
    ];
    expect(drawingsFor(list, "XAUUSD", "M9").map((d) => d.id)).toEqual(["a"]);
    expect(drawingsFor(list, "BTCUSDT", "M9").map((d) => d.id)).toEqual(["c"]);
    expect(drawingsFor(list, "XAUUSD", "H1")).toEqual([]);
  });
});

describe("createDrawingId", () => {
  it("tra id chuoi bat dau dr- va khong trung nhau", () => {
    const a = createDrawingId();
    const b = createDrawingId();
    expect(a.startsWith("dr-")).toBe(true);
    expect(a).not.toBe(b);
  });
});

describe("resolveDrawingClickAction (B31)", () => {
  it("erase -> delete; cursor -> select", () => {
    expect(resolveDrawingClickAction("erase")).toBe("delete");
    expect(resolveDrawingClickAction("cursor")).toBe("select");
  });

  it("moi tool ve (hline/vline/trend/rect/fib/text/measure) -> select, khong phai khong lam gi", () => {
    for (const tool of ["hline", "vline", "trend", "rect", "fib", "text", "measure"]) {
      expect(resolveDrawingClickAction(tool)).toBe("select");
    }
  });
});

describe("deleteDrawingById (B31)", () => {
  const list: Drawing[] = [
    {
      id: "a",
      type: "hline",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(0, 1)],
      color: "#2962FF",
      createdAt: 1,
    },
    {
      id: "b",
      type: "trend",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(0, 1), p(1, 2)],
      color: "#2962FF",
      createdAt: 2,
    },
  ];

  it("xoa dung id, giu lai cac drawing khac theo dung thu tu", () => {
    expect(deleteDrawingById(list, "a").map((d) => d.id)).toEqual(["b"]);
    expect(deleteDrawingById(list, "b").map((d) => d.id)).toEqual(["a"]);
  });

  it("id khong ton tai -> tra lai danh sach nguyen ven (mang moi)", () => {
    const out = deleteDrawingById(list, "khong-co");
    expect(out.map((d) => d.id)).toEqual(["a", "b"]);
    expect(out).not.toBe(list);
  });

  it("danh sach rong -> rong", () => {
    expect(deleteDrawingById([], "a")).toEqual([]);
  });
});

describe("deleteAllDrawingsFor (B31)", () => {
  const list: Drawing[] = [
    {
      id: "a",
      type: "hline",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(0, 1)],
      color: "#2962FF",
      createdAt: 1,
    },
    {
      id: "b",
      type: "trend",
      symbol: "XAUUSD",
      timeframe: "M9",
      points: [p(0, 1), p(1, 2)],
      color: "#2962FF",
      createdAt: 2,
    },
    {
      id: "c",
      type: "hline",
      symbol: "XAUUSD",
      timeframe: "M15",
      points: [p(0, 1)],
      color: "#2962FF",
      createdAt: 3,
    },
    {
      id: "d",
      type: "hline",
      symbol: "BTCUSDT",
      timeframe: "M9",
      points: [p(0, 1)],
      color: "#2962FF",
      createdAt: 4,
    },
  ];

  it("xoa het drawing cua dung ma + khung, giu lai ma/khung khac", () => {
    expect(deleteAllDrawingsFor(list, "XAUUSD", "M9").map((d) => d.id)).toEqual(["c", "d"]);
  });

  it("khong co drawing nao khop -> tra lai danh sach nguyen ven", () => {
    expect(deleteAllDrawingsFor(list, "XAUUSD", "H1").map((d) => d.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("danh sach rong -> rong", () => {
    expect(deleteAllDrawingsFor([], "XAUUSD", "M9")).toEqual([]);
  });
});
