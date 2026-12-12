/**
 * R5 ra tu ngu nhan tham so dialog Cai dat chi bao (2026-12-11), R6 quyet
 * key luon khung dialog §4 trong cung lan nay.
 * - 31 key indicator.* moi: ghim NGUYEN VAN vi+en (test fail neu lech).
 * - 4 key settings.* dung lai: ghim NGUYEN VAN vi+en (test fail neu doi nghia).
 * - Render SSR (react-dom/server, Node env, khong jsdom — nhu
 *   scanner-panel.test.ts): zustand v5 SSR chi doc initial state, nen prime
 *   truc tiep object initial state roi khoi phuc sau moi test. useEffect
 *   KHONG chay trong SSR (draft rong -> input hien gia tri mac dinh) — khong
 *   anh huong cac assertion ve nhan/tab/nguong o day. Tab Ngưỡng/Hien thi
 *   render qua prop initialTab (mac dinh "params").
 * - Round-trip key an khi luu: test qua ham thuan parseIndicatorParams
 *   (khong can DOM).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { STRINGS } from "../i18n.js";
import { useAppStore } from "../store.js";
import {
  HIDDEN_PARAM_KEYS,
  IndicatorSettings,
  isHiddenParamKey,
  paramLabelKey,
  parseIndicatorParams,
} from "./IndicatorSettings.js";

/** [key, vi, en] — nguyen van R5 §1 + §3 (19 nhan + loi + 2 dong trong) + §4 (9 key khung). */
const EXPECTED_NEW: ReadonlyArray<readonly [string, string, string]> = [
  ["indicator.param.period", "Chu kỳ (số nến)", "Period (candles)"],
  ["indicator.param.fast", "Chu kỳ nhanh (số nến)", "Fast period (candles)"],
  ["indicator.param.slow", "Chu kỳ chậm (số nến)", "Slow period (candles)"],
  ["indicator.param.atrPeriod", "Chu kỳ ATR (số nến)", "ATR period (candles)"],
  ["indicator.param.multiplier", "Hệ số nhân ATR", "ATR multiplier"],
  ["indicator.param.af", "Hệ số tăng tốc AF", "Acceleration factor (AF)"],
  ["indicator.param.step", "Bước tăng AF", "AF step"],
  ["indicator.param.max", "AF tối đa", "Max AF"],
  ["indicator.param.stdDev", "Độ lệch chuẩn (số lần)", "Standard deviation (×)"],
  ["indicator.param.overbought", "Quá mua", "Overbought"],
  ["indicator.param.oversold", "Quá bán", "Oversold"],
  ["indicator.param.signalMa", "Chu kỳ MA tín hiệu", "Signal MA period"],
  ["indicator.param.kPeriod", "Chu kỳ %K (số nến)", "%K period (candles)"],
  ["indicator.param.dPeriod", "Chu kỳ %D (số nến)", "%D period (candles)"],
  ["indicator.param.smooth", "Chu kỳ làm chậm (số nến)", "Slowing period (candles)"],
  ["indicator.param.signal", "Chu kỳ đường tín hiệu", "Signal line period"],
  ["indicator.param.threshold", "Ngưỡng ADX", "ADX threshold"],
  ["indicator.param.fractal", "Số nến fractal (mỗi bên)", "Fractal candles (each side)"],
  [
    "indicator.param.displacementAtr",
    "Biên độ phá vỡ tối thiểu (lần ATR)",
    "Minimum breakout size (× ATR)",
  ],
  [
    "indicator.errorMustBeNumber",
    'Tham số "{label}" phải là số.',
    'Parameter "{label}" must be a number.',
  ],
  [
    "indicator.noEditableParams",
    "Chỉ báo này không có tham số chỉnh được.",
    "This indicator has no editable parameters.",
  ],
  [
    "indicator.noThresholds",
    "Chỉ báo này không có ngưỡng (Quá mua / Quá bán / Ngưỡng ADX).",
    "This indicator has no thresholds (Overbought / Oversold / ADX threshold).",
  ],
  ["indicator.saveParams", "Lưu tham số", "Save parameters"],
  ["indicator.paramsSaved", "Đã lưu tham số.", "Parameters saved."],
  ["indicator.mainLineColor", "Màu đường chính", "Main line color"],
  ["indicator.lineWidth", "Độ dày đường", "Line width"],
  [
    "indicator.colorWidthNote",
    "Màu + độ dày lưu riêng ở chỉ báo (không nằm trong params).",
    "Color and line width are saved separately on the indicator (not in the parameters).",
  ],
  [
    "indicator.thresholdsNote",
    "Tab này chỉ hiển thị ngưỡng trong params — sửa ngưỡng ở tab Tham số.",
    "This tab only displays the thresholds stored in the parameters — edit thresholds in the Parameters tab.",
  ],
  ["indicator.defaultValue", "Mặc định: {value}", "Default: {value}"],
  ["indicator.colorSwatch", "Màu {color}", "Color {color}"],
  ["indicator.settingsTitle", "Cài đặt {name}", "Settings for {name}"],
  // PR phong thu man hinh den: 5 key bao loi validate params (R5 duyet chu sau).
  [
    "indicator.errorMustBeInteger",
    'Tham số "{label}" phải là số nguyên ≥ {min}.',
    'Parameter "{label}" must be an integer ≥ {min}.',
  ],
  [
    "indicator.errorMustBePositive",
    'Tham số "{label}" phải lớn hơn 0.',
    'Parameter "{label}" must be greater than 0.',
  ],
  [
    "indicator.errorMustBeNonNegative",
    'Tham số "{label}" phải ≥ 0.',
    'Parameter "{label}" must be ≥ 0.',
  ],
  [
    "indicator.errorOutOfRange",
    'Tham số "{label}" phải nằm trong khoảng {min}–{max}.',
    'Parameter "{label}" must be between {min} and {max}.',
  ],
  [
    "indicator.errorThresholdOrder",
    'Tham số "{label}" phải lớn hơn ngưỡng Quá bán và không quá 100.',
    'Parameter "{label}" must be greater than the Oversold threshold and at most 100.',
  ],
];

/** [key, vi, en] — 4 key settings.* dung lai (R5 §4), ghim nguyen van. */
const EXPECTED_REUSED: ReadonlyArray<readonly [string, string, string]> = [
  ["settings.params", "Tham số", "Parameters"],
  ["settings.display", "Hiển thị", "Display"],
  ["settings.thresholds", "Ngưỡng", "Thresholds"],
  ["settings.close", "Đóng", "Close"],
];

function prime(
  defId: string,
  params: Record<string, number | string>,
  language: "vi" | "en" = "vi",
): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = language;
  const cell = appInitial.cells[0];
  if (cell === undefined) throw new Error("khong co cell mac dinh");
  cell.indicators = [
    {
      instanceId: "ind-1",
      defId,
      params,
      color: "#2962FF",
      lineWidth: 2,
      visible: true,
    },
  ];
  appInitial.settingsInstanceId = "ind-1";
}

function restore(): void {
  const appInitial = useAppStore.getInitialState();
  appInitial.language = "vi";
  const cell = appInitial.cells[0];
  if (cell !== undefined) cell.indicators = [];
  appInitial.settingsInstanceId = null;
}

function render(initialTab: "params" | "display" | "thresholds" = "params"): string {
  return renderToStaticMarkup(createElement(IndicatorSettings, { initialTab }));
}

describe("i18n nhan tham so chi bao (R5 §1–§4)", () => {
  it("36 key indicator.* (31 R5 + 5 loi validate) co du vi+en, khong rong; tap key vi=en", () => {
    expect(EXPECTED_NEW).toHaveLength(36);
    const viKeys = Object.keys(STRINGS.vi)
      .filter((k) => k.startsWith("indicator."))
      .sort();
    const enKeys = Object.keys(STRINGS.en)
      .filter((k) => k.startsWith("indicator."))
      .sort();
    expect(enKeys, "lech tap indicator.").toEqual(viKeys);
    expect(viKeys).toEqual(EXPECTED_NEW.map(([k]) => k).sort());
    for (const [key] of EXPECTED_NEW) {
      for (const lang of ["vi", "en"] as const) {
        const value = STRINGS[lang][key];
        expect(value, `${lang}.${key} phai ton tai`).toBeDefined();
        expect(value?.trim().length, `${lang}.${key} khong duoc rong`).toBeGreaterThan(0);
      }
    }
  });

  it("moi key indicator.* khop nguyen van R5 (vi+en)", () => {
    for (const [key, vi, en] of EXPECTED_NEW) {
      expect(STRINGS.vi[key], `vi.${key}`).toBe(vi);
      expect(STRINGS.en[key], `en.${key}`).toBe(en);
    }
  });

  it("4 key settings.* dung lai khop nguyen van (vi+en)", () => {
    for (const [key, vi, en] of EXPECTED_REUSED) {
      expect(STRINGS.vi[key], `vi.${key}`).toBe(vi);
      expect(STRINGS.en[key], `en.${key}`).toBe(en);
    }
  });
});

describe("IndicatorSettings — tab Tham so hien nhan dich, an 4 key (R5 §1–§2)", () => {
  beforeEach(() => {
    prime("order-block", { displacementAtr: 1.5 });
  });
  afterEach(restore);

  it("Order Block: nhan dich thay key tho, khong con key tho lam label", () => {
    const html = render();
    expect(html).toContain("Biên độ phá vỡ tối thiểu (lần ATR)");
    expect(html).toContain("Mặc định: 1.5");
    expect(html).toContain("Lưu tham số");
    expect(html).not.toContain(">displacementAtr</label>");
  });

  it("PSAR: 3 key viet tat deu co nhan dich", () => {
    prime("psar", { af: 0.02, step: 0.02, max: 0.2 });
    const html = render();
    expect(html).toContain(">Hệ số tăng tốc AF</label>");
    expect(html).toContain(">Bước tăng AF</label>");
    expect(html).toContain(">AF tối đa</label>");
    expect(html).not.toContain(">af</label>");
    expect(html).not.toContain(">step</label>");
    expect(html).not.toContain(">max</label>");
  });

  it("Stochastic: nhan smooth la 'Chu kỳ làm chậm' (R5 sua so voi de xuat R4)", () => {
    prime("stochastic", {
      kPeriod: 14,
      dPeriod: 3,
      smooth: 3,
      overbought: 80,
      oversold: 20,
    });
    const html = render();
    expect(html).toContain(">Chu kỳ làm chậm (số nến)</label>");
    expect(html).not.toContain(">smooth</label>");
  });

  it("Pivot/VWAP/AI: khong con tham so chinh duoc -> dong trong, khong render key an", () => {
    prime("pivot", { type: "classic", timeframe: "daily" });
    let html = render();
    expect(html).toContain("Chỉ báo này không có tham số chỉnh được.");
    expect(html).not.toContain('id="param-type"');
    expect(html).not.toContain('id="param-timeframe"');
    expect(html).toContain("Lưu tham số");

    prime("vwap", { session: "UTC" });
    html = render();
    expect(html).toContain("Chỉ báo này không có tham số chỉnh được.");
    expect(html).not.toContain('id="param-session"');

    prime("ai-trend", { modelVersion: "v1" });
    html = render();
    expect(html).toContain("Chỉ báo này không có tham số chỉnh được.");
    expect(html).not.toContain('id="param-modelVersion"');
  });

  it("khung dialog vi: tab + nut Dong dung key dung lai, aria-label modal dung key moi", () => {
    const html = render();
    expect(html).toContain(">Tham số</button>");
    expect(html).toContain(">Hiển thị</button>");
    expect(html).toContain(">Ngưỡng</button>");
    expect(html).toContain(">Đóng</button>");
    expect(html).toContain('aria-label="Cài đặt Order Block / Vùng cung–cầu"');
  });

  it("tab Hien thi vi: nhan + ghi chu dung key moi", () => {
    const html = render("display");
    expect(html).toContain("Màu đường chính");
    expect(html).toContain("Độ dày đường");
    expect(html).toContain("Màu + độ dày lưu riêng ở chỉ báo (không nằm trong params).");
    expect(html).toContain('aria-label="Màu #');
  });
});

describe("IndicatorSettings — tab Nguong hien nhan dich (R5 §3)", () => {
  beforeEach(() => {
    prime("rsi", { period: 14, overbought: 70, oversold: 30, signalMa: 9 });
  });
  afterEach(restore);

  it("RSI: nguong hien nhan dich + gia tri, khong con key tho", () => {
    const html = render("thresholds");
    expect(html).toContain("Quá mua:");
    expect(html).toContain("<strong>70</strong>");
    expect(html).toContain("Quá bán:");
    expect(html).toContain("<strong>30</strong>");
    expect(html).not.toContain("overbought:");
    expect(html).not.toContain("oversold:");
    expect(html).toContain("Tab này chỉ hiển thị ngưỡng trong params — sửa ngưỡng ở tab Tham số.");

    prime("adx", { period: 14, threshold: 20 });
    const adxHtml = render("thresholds");
    expect(adxHtml).toContain("Ngưỡng ADX:");
    expect(adxHtml).toContain("<strong>20</strong>");
    expect(adxHtml).not.toContain("threshold:");
  });

  it("chi bao khong co nguong: dong trong dich, khong liet ke key tieng Anh", () => {
    prime("obv", {});
    const html = render("thresholds");
    expect(html).toContain("Chỉ báo này không có ngưỡng (Quá mua / Quá bán / Ngưỡng ADX).");
    expect(html).not.toContain("overbought / oversold / threshold");
  });
});

describe("IndicatorSettings — EN (R5 §1–§4)", () => {
  beforeEach(() => {
    prime("order-block", { displacementAtr: 1.5 }, "en");
  });
  afterEach(restore);

  it("Order Block EN: nhan + khung deu tieng Anh, khong con key tho lam label", () => {
    const html = render();
    expect(html).toContain("Minimum breakout size (× ATR)");
    expect(html).toContain("Default: 1.5");
    expect(html).toContain("Save parameters");
    expect(html).toContain(">Parameters</button>");
    expect(html).toContain(">Display</button>");
    expect(html).toContain(">Thresholds</button>");
    expect(html).toContain(">Close</button>");
    expect(html).toContain('aria-label="Settings for Order Block / Vùng cung–cầu"');
    expect(html).not.toContain(">displacementAtr</label>");
  });

  it("RSI EN: tab Nguong + dong trong dich", () => {
    prime("rsi", { period: 14, overbought: 70, oversold: 30, signalMa: 9 }, "en");
    const html = render("thresholds");
    expect(html).toContain("Overbought:");
    expect(html).toContain("Oversold:");
    expect(html).toContain(
      "This tab only displays the thresholds stored in the parameters — edit thresholds in the Parameters tab.",
    );

    prime("adx", { period: 14, threshold: 20 }, "en");
    const adxHtml = render("thresholds");
    expect(adxHtml).toContain("ADX threshold:");
    expect(adxHtml).toContain("<strong>20</strong>");
  });

  it("Pivot EN: dong trong + tab Hien thi dich", () => {
    prime("pivot", { type: "classic", timeframe: "daily" }, "en");
    expect(render()).toContain("This indicator has no editable parameters.");
    const displayHtml = render("display");
    expect(displayHtml).toContain("Main line color");
    expect(displayHtml).toContain("Line width");
    expect(displayHtml).toContain(
      "Color and line width are saved separately on the indicator (not in the parameters).",
    );
    expect(displayHtml).toContain('aria-label="Color #');
  });
});

describe("parseIndicatorParams — giu nguyen key an khi luu (R5 §2)", () => {
  it("4 key an co dung trong danh sach an", () => {
    expect([...HIDDEN_PARAM_KEYS].sort()).toEqual(
      ["modelVersion", "session", "timeframe", "type"].sort(),
    );
    for (const key of ["modelVersion", "type", "timeframe", "session"]) {
      expect(isHiddenParamKey(key)).toBe(true);
    }
    expect(isHiddenParamKey("period")).toBe(false);
    expect(paramLabelKey("period")).toBe("indicator.param.period");
  });

  it("round-trip: key an khong co trong draft van con nguyen sau khi luu", () => {
    expect(
      parseIndicatorParams(
        { type: "classic", timeframe: "daily" },
        {},
        {
          type: "classic",
          timeframe: "daily",
        },
      ),
    ).toEqual({ ok: true, params: { type: "classic", timeframe: "daily" } });
    expect(parseIndicatorParams({ modelVersion: "v1" }, {}, { modelVersion: "v1" })).toEqual({
      ok: true,
      params: { modelVersion: "v1" },
    });
    expect(parseIndicatorParams({ session: "UTC" }, {}, { session: "UTC" })).toEqual({
      ok: true,
      params: { session: "UTC" },
    });
  });

  it("key an trong draft bi bo qua — gia tri lay tu currentParams, khong lay draft", () => {
    expect(
      parseIndicatorParams(
        { type: "classic", timeframe: "daily" },
        { type: "weird", timeframe: "weekly" },
        { type: "classic", timeframe: "daily" },
      ),
    ).toEqual({ ok: true, params: { type: "classic", timeframe: "daily" } });
  });

  it("so hop le parse thanh so; so sai/rong tra loi dung key", () => {
    expect(
      parseIndicatorParams(
        { displacementAtr: 1.5 },
        { displacementAtr: "2" },
        { displacementAtr: 1.5 },
      ),
    ).toEqual({ ok: true, params: { displacementAtr: 2 } });
    expect(
      parseIndicatorParams(
        { displacementAtr: 1.5 },
        { displacementAtr: "abc" },
        { displacementAtr: 1.5 },
      ),
    ).toEqual({ ok: false, key: "displacementAtr", reason: "number" });
    expect(
      parseIndicatorParams(
        { displacementAtr: 1.5 },
        { displacementAtr: "" },
        { displacementAtr: 1.5 },
      ),
    ).toEqual({ ok: false, key: "displacementAtr", reason: "number" });
    expect(
      parseIndicatorParams(
        { displacementAtr: 1.5 },
        { displacementAtr: "  " },
        { displacementAtr: 1.5 },
      ),
    ).toEqual({ ok: false, key: "displacementAtr", reason: "number" });
  });
});

describe("parseIndicatorParams — validate gia tri khi luu (phong thu man hinh den)", () => {
  it("period 0/am/thap phan/NaN bi tu choi (integer >= 1); period hop le duoc luu", () => {
    for (const raw of ["0", "-5", "1.5", "NaN"]) {
      const result = parseIndicatorParams({ period: 20 }, { period: raw }, { period: 20 });
      expect(result.ok).toBe(false);
      if (!result.ok && raw !== "NaN") {
        expect(result).toMatchObject({ key: "period", reason: "integer", min: 1 });
      }
    }
    expect(parseIndicatorParams({ period: 20 }, { period: "1" }, { period: 20 })).toEqual({
      ok: true,
      params: { period: 1 },
    });
    expect(parseIndicatorParams({ period: 20 }, { period: "14" }, { period: 20 })).toEqual({
      ok: true,
      params: { period: 14 },
    });
  });

  it("cac key chu ky khac cung la so nguyen >= 1; fractal >= 3", () => {
    for (const key of [
      "atrPeriod",
      "kPeriod",
      "dPeriod",
      "smooth",
      "fast",
      "slow",
      "signal",
      "signalMa",
    ]) {
      const result = parseIndicatorParams({ [key]: 10 }, { [key]: "0" }, { [key]: 10 });
      expect(result).toMatchObject({ ok: false, key, reason: "integer", min: 1 });
    }
    expect(parseIndicatorParams({ fractal: 5 }, { fractal: "2" }, { fractal: 5 })).toMatchObject({
      ok: false,
      key: "fractal",
      reason: "integer",
      min: 3,
    });
    expect(parseIndicatorParams({ fractal: 5 }, { fractal: "3" }, { fractal: 5 })).toEqual({
      ok: true,
      params: { fractal: 3 },
    });
  });

  it("he so thap phan: multiplier/displacementAtr/step/max > 0; af/stdDev >= 0", () => {
    for (const key of ["multiplier", "displacementAtr", "step", "max"]) {
      expect(parseIndicatorParams({ [key]: 1 }, { [key]: "0" }, { [key]: 1 })).toMatchObject({
        ok: false,
        key,
        reason: "positive",
      });
      expect(parseIndicatorParams({ [key]: 1 }, { [key]: "-0.5" }, { [key]: 1 })).toMatchObject({
        ok: false,
        key,
        reason: "positive",
      });
    }
    expect(
      parseIndicatorParams({ multiplier: 3 }, { multiplier: "2.5" }, { multiplier: 3 }),
    ).toEqual({ ok: true, params: { multiplier: 2.5 } });
    for (const key of ["af", "stdDev"]) {
      expect(parseIndicatorParams({ [key]: 0.02 }, { [key]: "-1" }, { [key]: 0.02 })).toMatchObject(
        {
          ok: false,
          key,
          reason: "nonNegative",
        },
      );
      expect(parseIndicatorParams({ [key]: 0.02 }, { [key]: "0" }, { [key]: 0.02 })).toEqual({
        ok: true,
        params: { [key]: 0 },
      });
    }
  });

  it("nguong overbought/oversold trong 0-100 va overbought > oversold", () => {
    const defaults = { period: 14, overbought: 70, oversold: 30 };
    expect(
      parseIndicatorParams(defaults, { period: "14", overbought: "101", oversold: "30" }, defaults),
    ).toMatchObject({ ok: false, key: "overbought", reason: "range", min: 0, max: 100 });
    expect(
      parseIndicatorParams(defaults, { period: "14", overbought: "70", oversold: "-1" }, defaults),
    ).toMatchObject({ ok: false, key: "oversold", reason: "range", min: 0, max: 100 });
    expect(
      parseIndicatorParams(defaults, { period: "14", overbought: "30", oversold: "70" }, defaults),
    ).toMatchObject({ ok: false, key: "overbought", reason: "thresholdOrder" });
    expect(
      parseIndicatorParams(defaults, { period: "14", overbought: "70", oversold: "30" }, defaults),
    ).toEqual({ ok: true, params: { period: 14, overbought: 70, oversold: 30 } });
  });

  it("key so khong co rang buoc rieng (threshold ADX) chi can huu han", () => {
    expect(parseIndicatorParams({ threshold: 20 }, { threshold: "-5" }, { threshold: 20 })).toEqual(
      { ok: true, params: { threshold: -5 } },
    );
    expect(
      parseIndicatorParams({ threshold: 20 }, { threshold: "abc" }, { threshold: 20 }),
    ).toMatchObject({ ok: false, key: "threshold", reason: "number" });
  });
});
