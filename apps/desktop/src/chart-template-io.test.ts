import { describe, expect, it } from "vitest";
import {
  CHART_TEMPLATE_KIND,
  CHART_TEMPLATE_VERSION,
  chartTemplateFileName,
  parseChartTemplate,
  serializeChartTemplate,
  tryParseChartTemplate,
} from "./chart-template-io.js";
import type { SavedTemplate } from "./shortcuts.js";

function makeTemplate(overrides: Partial<SavedTemplate> = {}): SavedTemplate {
  return {
    name: "Template test",
    layout: 2,
    cells: [
      {
        id: "c1",
        symbol: "XAUUSD",
        timeframe: "M9",
        candleType: "candles",
        indicators: [
          {
            instanceId: "ind-1",
            defId: "ema-cloud",
            params: { fast: 21, slow: 55 },
            color: "#2962FF",
            lineWidth: 2,
            visible: true,
          },
          {
            instanceId: "ind-2",
            defId: "rsi",
            params: { period: 14 },
            color: "#FF6D00",
            lineWidth: 2,
            visible: true,
          },
        ],
        planOverlay: null,
      },
      {
        id: "c2",
        symbol: "BTCUSDT",
        timeframe: "M15",
        candleType: "heikin-ashi",
        indicators: [],
        planOverlay: null,
      },
    ],
    ...overrides,
  };
}

function rawJson(overrides: Record<string, unknown>): string {
  const tpl = makeTemplate();
  return JSON.stringify({
    kind: CHART_TEMPLATE_KIND,
    version: CHART_TEMPLATE_VERSION,
    name: tpl.name,
    createdAt: "2026-11-30T02:00:00.000Z",
    layout: tpl.layout,
    cells: tpl.cells,
    ...overrides,
  });
}

describe("serializeChartTemplate / parseChartTemplate — round-trip", () => {
  it("export rồi import lại giống hệt (layout + toàn bộ cell + chỉ báo)", () => {
    const tpl = makeTemplate();
    expect(parseChartTemplate(serializeChartTemplate(tpl))).toEqual(tpl);
  });

  it("template 1 cell không chỉ báo round-trip giống hệt", () => {
    const tpl = makeTemplate({
      layout: 1,
      cells: [
        {
          id: "c1",
          symbol: "ETHUSDT",
          timeframe: "H1",
          candleType: "line",
          indicators: [],
          planOverlay: null,
        },
      ],
    });
    expect(parseChartTemplate(serializeChartTemplate(tpl))).toEqual(tpl);
  });

  it("khung tùy chỉnh M45/M1440 và H4/D1 đều hợp lệ", () => {
    for (const tf of ["M1", "M45", "M1440", "H1", "H4", "D1"]) {
      const tpl = makeTemplate({
        layout: 1,
        cells: [
          {
            id: "c1",
            symbol: "XAUUSD",
            timeframe: tf,
            candleType: "candles",
            indicators: [],
            planOverlay: null,
          },
        ],
      });
      expect(parseChartTemplate(serializeChartTemplate(tpl)).cells[0]!.timeframe).toBe(tf);
    }
  });

  it("JSON xuất ra có kind/version đúng", () => {
    const json = serializeChartTemplate(makeTemplate());
    expect(json).toContain(`"kind": "${CHART_TEMPLATE_KIND}"`);
    expect(json).toContain(`"version": ${CHART_TEMPLATE_VERSION}`);
  });
});

describe("parseChartTemplate — lỗi báo rõ bằng tiếng Việt, không crash", () => {
  it("JSON sai cú pháp / không phải object", () => {
    expect(() => parseChartTemplate("{sai")).toThrow(/không phải JSON hợp lệ/);
    expect(() => parseChartTemplate("[1]")).toThrow(/phải là một object JSON/);
  });

  it("sai kind / version lạ", () => {
    expect(() => parseChartTemplate(rawJson({ kind: "goldpulse.rule-preset" }))).toThrow(
      /không phải file template chart GoldPulse/,
    );
    expect(() => parseChartTemplate(rawJson({ version: 2 }))).toThrow(
      /phiên bản template v2 chưa được hỗ trợ/,
    );
    expect(() => parseChartTemplate(rawJson({ version: 0 }))).toThrow(
      /phiên bản template v0 đã cũ/,
    );
  });

  it("layout sai / tên rỗng / cells rỗng / quá 4 cell", () => {
    expect(() => parseChartTemplate(rawJson({ layout: 3 }))).toThrow(
      /"layout" phải là 1, 2 hoặc 4/,
    );
    expect(() => parseChartTemplate(rawJson({ name: "" }))).toThrow(
      /"name" phải là chuỗi không rỗng/,
    );
    expect(() => parseChartTemplate(rawJson({ cells: [] }))).toThrow(
      /"cells" phải là mảng 1–4 cell/,
    );
    const five = Array.from({ length: 5 }, (_, i) => ({
      id: `c${i + 1}`,
      symbol: "XAUUSD",
      timeframe: "M9",
      candleType: "candles",
      indicators: [],
    }));
    expect(() => parseChartTemplate(rawJson({ cells: five }))).toThrow(/1–4 cell/);
  });

  it("cell sai: id lạ, khung sai, kiểu nến sai, trùng id cell", () => {
    const badId = makeTemplate();
    badId.cells[0]!.id = "c9";
    expect(() => parseChartTemplate(rawJson({ cells: badId.cells }))).toThrow(
      /cells\[0\]\.id phải là một trong/,
    );
    const badTf = makeTemplate();
    badTf.cells[0]!.timeframe = "M0";
    expect(() => parseChartTemplate(rawJson({ cells: badTf.cells }))).toThrow(
      /cells\[0\]\.timeframe không hợp lệ/,
    );
    const badTf2 = makeTemplate();
    badTf2.cells[0]!.timeframe = "W1";
    expect(() => parseChartTemplate(rawJson({ cells: badTf2.cells }))).toThrow(
      /cells\[0\]\.timeframe không hợp lệ/,
    );
    const badCandle = makeTemplate();
    (badCandle.cells[0] as { candleType: string }).candleType = "bars";
    expect(() => parseChartTemplate(rawJson({ cells: badCandle.cells }))).toThrow(
      /cells\[0\]\.candleType/,
    );
    const dup = makeTemplate();
    dup.cells[1]!.id = "c1";
    expect(() => parseChartTemplate(rawJson({ cells: dup.cells }))).toThrow(/trùng id cell "c1"/);
  });

  it("chỉ báo sai: defId không tồn tại, tham số sai kiểu, lineWidth sai, trùng instanceId", () => {
    const badDef = makeTemplate();
    badDef.cells[0]!.indicators[0]!.defId = "vip-indicator";
    expect(() => parseChartTemplate(rawJson({ cells: badDef.cells }))).toThrow(
      /không có chỉ báo "vip-indicator"/,
    );
    const badParam = makeTemplate();
    (badParam.cells[0]!.indicators[0]!.params as Record<string, unknown>).fast = { x: 1 };
    expect(() => parseChartTemplate(rawJson({ cells: badParam.cells }))).toThrow(
      /params\.fast phải là số hoặc chuỗi/,
    );
    const badWidth = makeTemplate();
    (badWidth.cells[0]!.indicators[0] as { lineWidth: number }).lineWidth = 4;
    expect(() => parseChartTemplate(rawJson({ cells: badWidth.cells }))).toThrow(
      /lineWidth phải là 1, 2 hoặc 3/,
    );
    const dupInd = makeTemplate();
    dupInd.cells[0]!.indicators[1]!.instanceId = "ind-1";
    expect(() => parseChartTemplate(rawJson({ cells: dupInd.cells }))).toThrow(
      /trùng instanceId chỉ báo "ind-1"/,
    );
  });

  it("tryParseChartTemplate không throw, trả { ok: false, error }", () => {
    const res = tryParseChartTemplate("not json");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/không phải JSON hợp lệ/);
    expect(tryParseChartTemplate(serializeChartTemplate(makeTemplate())).ok).toBe(true);
  });

  it("tên file tải về bỏ dấu", () => {
    expect(chartTemplateFileName("Template 14:30")).toBe("goldpulse-template-template-14-30.json");
  });
});
