import { describe, expect, it } from "vitest";
import { buildMacroSnapshot, newMacroObservations, type MacroSeriesPoints } from "./macro.js";
import type { MacroContextPoint } from "./types.js";

function pts(seriesId: string, rows: [string, number][]): MacroContextPoint[] {
  return rows.map(([date, value]) => ({ seriesId, date, value }));
}

/** CPI 14 thang: 2025-09..2026-10, chi so tang deu de tinh tay duoc. */
function cpiPoints(): MacroContextPoint[] {
  const rows: [string, number][] = [];
  // 2025-09 = 300, moi thang +1 -> 2026-09 = 312, 2026-10 = 313.
  const start = 2025 * 12 + 8; // 2025-09
  for (let i = 0; i < 14; i += 1) {
    const total = start + i;
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    rows.push([`${y}-${String(m).padStart(2, "0")}-01`, 300 + i]);
  }
  return pts("CPIAUCSL", rows);
}

function fullPoints(): MacroSeriesPoints {
  return {
    treasury10y: pts("DGS10", [
      ["2026-12-09", 4.28],
      ["2026-12-10", 4.32],
    ]),
    fedFunds: pts("FEDFUNDS", [
      ["2026-10-01", 4.33],
      ["2026-11-01", 4.08],
    ]),
    cpi: cpiPoints(),
    unemployment: pts("UNRATE", [
      ["2026-10-01", 4.1],
      ["2026-11-01", 4.2],
    ]),
  };
}

describe("buildMacroSnapshot (SRC-MAP lat 1, FRED)", () => {
  it("tinh dung gia tri moi nhat + thay doi ky truoc + ngay so lieu", () => {
    const snap = buildMacroSnapshot(fullPoints());
    expect(snap).not.toBeNull();
    expect(snap?.treasury10y.value).toBeCloseTo(4.32, 10);
    expect(snap?.treasury10y.previous).toBeCloseTo(4.28, 10);
    expect(snap?.treasury10y.change).toBeCloseTo(0.04, 10);
    expect(snap?.treasury10y.date).toBe("2026-12-10");
    expect(snap?.fedFunds.change).toBeCloseTo(-0.25, 10);
    expect(snap?.unemployment.value).toBeCloseTo(4.2, 10);
    expect(snap?.unemployment.change).toBeCloseTo(0.1, 10);
  });

  it("CPI 12 thang = (moi nhat / cach day 12 thang - 1) * 100, kem ky truoc", () => {
    const snap = buildMacroSnapshot(fullPoints());
    // Moi nhat 2026-10 = 313, cach day 12 thang 2025-10 = 301.
    expect(snap?.cpi12m.value).toBeCloseTo((313 / 301 - 1) * 100, 10);
    // Ky truoc: 2026-09 = 312 so voi 2025-09 = 300 -> dung 4,0%.
    expect(snap?.cpi12m.previous).toBeCloseTo(4.0, 10);
    expect(snap?.cpi12m.change).toBeCloseTo((313 / 301 - 1) * 100 - 4.0, 10);
    expect(snap?.cpi12m.date).toBe("2026-10-01");
  });

  it("thieu bat ky series nao -> null (an the, khong bia so)", () => {
    const base = fullPoints();
    expect(buildMacroSnapshot({ ...base, treasury10y: [] })).toBeNull();
    expect(buildMacroSnapshot({ ...base, fedFunds: base.fedFunds.slice(0, 1) })).toBeNull();
    expect(buildMacroSnapshot({ ...base, unemployment: [] })).toBeNull();
    // CPI chi 12 thang: khong du de tinh 12 thang + ky truoc.
    expect(buildMacroSnapshot({ ...base, cpi: base.cpi.slice(2) })).toBeNull();
  });

  it("diem khong huu han / trung ngay bi bo, thu tu dau vao khong quan trong", () => {
    const base = fullPoints();
    const shuffled = [...base.treasury10y].reverse();
    shuffled.push({ seriesId: "DGS10", date: "2026-12-11", value: Number.NaN });
    const snap = buildMacroSnapshot({ ...base, treasury10y: shuffled });
    expect(snap?.treasury10y.date).toBe("2026-12-10");
    expect(snap?.treasury10y.value).toBeCloseTo(4.32, 10);
  });
});

describe("newMacroObservations", () => {
  it("lan fetch dau (prev null) -> khong canh bao", () => {
    const snap = buildMacroSnapshot(fullPoints());
    expect(snap).not.toBeNull();
    if (snap !== null) expect(newMacroObservations(null, snap)).toEqual([]);
  });

  it("chi tra chi so co ngay quan sat moi hon", () => {
    const prev = buildMacroSnapshot(fullPoints());
    const nextPoints = fullPoints();
    nextPoints.unemployment = pts("UNRATE", [
      ["2026-11-01", 4.2],
      ["2026-12-01", 4.3],
    ]);
    const next = buildMacroSnapshot(nextPoints);
    expect(prev).not.toBeNull();
    expect(next).not.toBeNull();
    if (prev !== null && next !== null) {
      expect(newMacroObservations(prev, next)).toEqual(["unemployment"]);
      expect(newMacroObservations(next, next)).toEqual([]);
    }
  });
});
