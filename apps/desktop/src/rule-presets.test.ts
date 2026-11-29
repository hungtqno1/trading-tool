import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrendMomentumRules } from "@goldpulse/alerts";
import type { RulePreset } from "./rule-presets.js";
import {
  RULE_PRESETS_KEY,
  deleteRulePreset,
  loadRulePresets,
  saveRulePreset,
} from "./rule-presets.js";

/** localStorage stub theo mẫu store.alerts.test.ts (GĐ4 nhóm D). */
describe("rule-presets (localStorage)", () => {
  let backing: Record<string, string>;

  beforeEach(() => {
    vi.resetModules();
    backing = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => backing[k] ?? null,
      setItem: (k: string, v: string) => {
        backing[k] = v;
      },
      removeItem: (k: string) => {
        delete backing[k];
      },
      clear: () => {
        for (const k of Object.keys(backing)) delete backing[k];
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function makePreset(name: string): RulePreset {
    return {
      name,
      createdAt: "2026-11-30T02:00:00.000Z",
      rules: createTrendMomentumRules("XAUUSD", "M9"),
    };
  }

  it("chưa có gì thì load trả rỗng; save rồi load lại giống hệt", () => {
    expect(loadRulePresets()).toEqual([]);
    expect(saveRulePreset(makePreset("A"))).toBe(true);
    const loaded = loadRulePresets();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]!.name).toBe("A");
    expect(loaded[0]!.rules).toHaveLength(2);
  });

  it("save cùng tên ghi đè (upsert), không nhân đôi", () => {
    saveRulePreset(makePreset("A"));
    saveRulePreset(makePreset("A"));
    expect(loadRulePresets()).toHaveLength(1);
  });

  it("delete xóa đúng tên; xóa tên không có trả false", () => {
    saveRulePreset(makePreset("A"));
    saveRulePreset(makePreset("B"));
    expect(deleteRulePreset("C")).toBe(false);
    expect(deleteRulePreset("A")).toBe(true);
    expect(loadRulePresets().map((p) => p.name)).toEqual(["B"]);
  });

  it("mục hỏng trong danh sách bị bỏ qua, các preset còn lại vẫn load được", () => {
    backing[RULE_PRESETS_KEY] = JSON.stringify([
      JSON.parse(
        JSON.stringify({
          kind: "goldpulse.rule-preset",
          version: 1,
          name: "Tốt",
          createdAt: "2026-11-30T02:00:00.000Z",
          rules: createTrendMomentumRules("XAUUSD", "M9"),
        }),
      ),
      { kind: "goldpulse.rule-preset", version: 99, name: "Hỏng", rules: [] },
    ]);
    expect(loadRulePresets().map((p) => p.name)).toEqual(["Tốt"]);
  });

  it("JSON hỏng toàn bộ thì load trả rỗng, không crash", () => {
    backing[RULE_PRESETS_KEY] = "{hong";
    expect(loadRulePresets()).toEqual([]);
  });
});
