import { describe, expect, it } from "vitest";
import {
  RULE_PRESET_KIND,
  RULE_PRESET_VERSION,
  createDefaultRulePreset,
  parseRulePreset,
  rulePresetFileName,
  serializeRulePreset,
  tryParseRulePreset,
  type RulePreset,
} from "./preset-io.js";
import { createPriceRule, createTrendMomentumRules } from "./presets.js";
import type { AlertRule } from "./types.js";

function makePreset(overrides: Partial<RulePreset> = {}): RulePreset {
  return {
    name: "Test preset",
    description: "Mô tả test",
    createdAt: "2026-11-30T02:00:00.000Z",
    rules: createTrendMomentumRules("XAUUSD", "M9"),
    ...overrides,
  };
}

function rawJson(overrides: Record<string, unknown>): string {
  return JSON.stringify({
    kind: RULE_PRESET_KIND,
    version: RULE_PRESET_VERSION,
    name: "Test preset",
    createdAt: "2026-11-30T02:00:00.000Z",
    rules: createTrendMomentumRules("XAUUSD", "M9"),
    ...overrides,
  });
}

describe("serializeRulePreset / parseRulePreset — round-trip", () => {
  it("export rồi import lại giống hệt (preset mẫu 2 rule)", () => {
    const preset = makePreset();
    const parsed = parseRulePreset(serializeRulePreset(preset));
    expect(parsed).toEqual(preset);
  });

  it("preset 1 rule (cảnh báo giá) round-trip giống hệt", () => {
    const preset = makePreset({
      name: "Giá vàng",
      rules: [createPriceRule("XAUUSD", "M9", 3650, "above")],
    });
    expect(parseRulePreset(serializeRulePreset(preset))).toEqual(preset);
  });

  it("rule thiếu trường mặc định được điền khi parse (enabled/leadTime/cooldown)", () => {
    const rule = createTrendMomentumRules("XAUUSD", "M9")[0] as AlertRule;
    const bare = {
      id: rule.id,
      name: rule.name,
      symbol: rule.symbol,
      timeframe: rule.timeframe,
      side: rule.side,
      logic: rule.logic,
      conditions: rule.conditions,
      channels: rule.channels,
    };
    const parsed = parseRulePreset(rawJson({ rules: [bare] }));
    expect(parsed.rules[0]).toMatchObject({
      enabled: true,
      leadTimeSec: 60,
      stabilitySec: 3,
      cooldownBars: 1,
      // V11-4a: mac dinh moi cung duoc dien khi parse.
      preMode: "window",
      minReactionSec: 10,
    });
  });

  it("thiếu description/createdAt vẫn parse được (createdAt điền giờ hiện tại)", () => {
    const obj = JSON.parse(rawJson({})) as Record<string, unknown>;
    delete obj.description;
    delete obj.createdAt;
    const parsed = parseRulePreset(JSON.stringify(obj));
    expect(parsed.description).toBeUndefined();
    expect(Number.isNaN(Date.parse(parsed.createdAt))).toBe(false);
  });

  it("trường thừa ngoài schema được bỏ qua (tương thích xuôi)", () => {
    const parsed = parseRulePreset(rawJson({ appVersion: "0.2.0", extra: { a: 1 } }));
    expect(parsed.name).toBe("Test preset");
    expect(parsed.rules).toHaveLength(2);
  });

  it("JSON xuất ra có kind/version đúng và thụt dòng", () => {
    const json = serializeRulePreset(makePreset());
    expect(json).toContain(`"kind": "${RULE_PRESET_KIND}"`);
    expect(json).toContain(`"version": ${RULE_PRESET_VERSION}`);
    expect(json).toContain("\n  ");
  });
});

describe("parseRulePreset — JSON lỗi báo rõ bằng tiếng Việt, không crash", () => {
  it("JSON sai cú pháp", () => {
    expect(() => parseRulePreset("{khong phai json")).toThrow(/không phải JSON hợp lệ/);
  });

  it("nội dung không phải object", () => {
    expect(() => parseRulePreset("[1, 2]")).toThrow(/phải là một object JSON/);
    expect(() => parseRulePreset("42")).toThrow(/phải là một object JSON/);
  });

  it("sai kind", () => {
    expect(() => parseRulePreset(rawJson({ kind: "goldpulse.chart-template" }))).toThrow(
      /không phải file preset quy tắc GoldPulse/,
    );
    expect(() => parseRulePreset(rawJson({ kind: undefined }))).toThrow(
      /không phải file preset quy tắc GoldPulse/,
    );
  });

  it("version lạ: v2 (mới hơn) và v0 (cũ hơn) đều bị từ chối với thông điệp khác nhau", () => {
    expect(() => parseRulePreset(rawJson({ version: 2 }))).toThrow(
      /phiên bản preset v2 chưa được hỗ trợ/,
    );
    expect(() => parseRulePreset(rawJson({ version: 0 }))).toThrow(/phiên bản preset v0 đã cũ/);
    expect(() => parseRulePreset(rawJson({ version: "1" }))).toThrow(/"version" phải là số nguyên/);
  });

  it("thiếu tên / tên rỗng / tên sai kiểu", () => {
    expect(() => parseRulePreset(rawJson({ name: undefined }))).toThrow(
      /"name" phải là chuỗi không rỗng/,
    );
    expect(() => parseRulePreset(rawJson({ name: "   " }))).toThrow(
      /"name" phải là chuỗi không rỗng/,
    );
    expect(() => parseRulePreset(rawJson({ name: 123 }))).toThrow(
      /"name" phải là chuỗi không rỗng/,
    );
  });

  it("description sai kiểu, createdAt sai định dạng", () => {
    expect(() => parseRulePreset(rawJson({ description: 5 }))).toThrow(
      /"description" phải là chuỗi/,
    );
    expect(() => parseRulePreset(rawJson({ createdAt: "hom qua" }))).toThrow(
      /"createdAt" phải là chuỗi ngày giờ ISO 8601/,
    );
  });

  it("rules thiếu / rỗng / không phải mảng", () => {
    expect(() => parseRulePreset(rawJson({ rules: undefined }))).toThrow(
      /"rules" phải là mảng có ít nhất 1 quy tắc/,
    );
    expect(() => parseRulePreset(rawJson({ rules: [] }))).toThrow(
      /"rules" phải là mảng có ít nhất 1 quy tắc/,
    );
    expect(() => parseRulePreset(rawJson({ rules: "abc" }))).toThrow(
      /"rules" phải là mảng có ít nhất 1 quy tắc/,
    );
  });

  it("rule không hợp lệ: thiếu trường, sai toán tử, sai kênh — chỉ rõ vị trí rules[i]", () => {
    const badOp = createTrendMomentumRules("XAUUSD", "M9");
    (badOp[0]!.conditions[0] as { op: string }).op = "turnUp";
    expect(() => parseRulePreset(rawJson({ rules: badOp }))).toThrow(
      /rules\[0\] không hợp lệ.*conditions\[0\]\.op/,
    );

    const missingField = createTrendMomentumRules("XAUUSD", "M9");
    const { symbol: _symbol, ...noSymbol } = missingField[1] as AlertRule & {
      symbol?: string;
    };
    void _symbol;
    expect(() => parseRulePreset(rawJson({ rules: [noSymbol] }))).toThrow(
      /rules\[0\] không hợp lệ.*symbol/,
    );

    const badChannel = createTrendMomentumRules("XAUUSD", "M9");
    (badChannel[0] as { channels: string[] }).channels = ["sms"];
    expect(() => parseRulePreset(rawJson({ rules: badChannel }))).toThrow(
      /rules\[0\] không hợp lệ.*channels/,
    );
  });

  it("trùng id rule trong cùng preset bị từ chối, không import một nửa", () => {
    const rules = createTrendMomentumRules("XAUUSD", "M9");
    const dup = { ...rules[1], id: rules[0]!.id };
    expect(() => parseRulePreset(rawJson({ rules: [rules[0], dup] }))).toThrow(/trùng id quy tắc/);
  });

  it("tryParseRulePreset không throw, trả { ok: false, error } tiếng Việt", () => {
    const res = tryParseRulePreset("not json");
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/không phải JSON hợp lệ/);
    expect(tryParseRulePreset(serializeRulePreset(makePreset())).ok).toBe(true);
  });
});

describe("serializeRulePreset — preset sai thì throw, không xuất file nửa vời", () => {
  it("preset rỗng rule / tên rỗng / rule sai đều throw", () => {
    expect(() => serializeRulePreset(makePreset({ rules: [] }))).toThrow(/ít nhất 1 quy tắc/);
    expect(() => serializeRulePreset(makePreset({ name: "" }))).toThrow(/không rỗng/);
    const bad = makePreset();
    (bad.rules[0] as { side: string }).side = "HOLD";
    expect(() => serializeRulePreset(bad)).toThrow(/rules\[0\] không hợp lệ/);
  });
});

describe("createDefaultRulePreset — preset mẫu mặc định", () => {
  it("có sẵn, tên đúng, 2 rule BUY/SELL, export/import được", () => {
    const preset = createDefaultRulePreset("XAUUSD", "M9");
    expect(preset.name).toBe("Xu hướng + Động lượng");
    expect(preset.rules).toHaveLength(2);
    expect(preset.rules.map((r) => r.side)).toEqual(["BUY", "SELL"]);
    expect(parseRulePreset(serializeRulePreset(preset)).rules).toHaveLength(2);
  });

  it("L-01: mo ta preset dung 'Tăng/Giảm', khong dung 'MUA/BÁN' (nhan quy tac, khong phai tin hieu quyet dinh)", () => {
    const preset = createDefaultRulePreset("XAUUSD", "M9");
    expect(preset.description).toContain("Tăng/Giảm");
    expect(preset.description).not.toContain("MUA/BÁN");
    expect(preset.description).not.toContain("BUY/SELL");
  });

  it("tên file tải về bỏ dấu, không chứa ký tự lạ", () => {
    expect(rulePresetFileName(createDefaultRulePreset("XAUUSD", "M9"))).toBe(
      "goldpulse-preset-xu-huong-dong-luong.json",
    );
    expect(rulePresetFileName(makePreset({ name: "  !!!  " }))).toBe(
      "goldpulse-preset-preset.json",
    );
  });
});
