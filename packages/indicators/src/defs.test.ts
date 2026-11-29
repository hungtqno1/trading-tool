import { describe, expect, it } from "vitest";
import { INDICATOR_DEFS, getDef } from "./defs.js";
import { INDICATOR_REGISTRY } from "./registry.js";

/**
 * Nhat quan giua defs (cong thuc) va registry (metadata). Cac vong lap
 * dung do dai thuc cua danh sach — khong hard-code so luong chi bao
 * (dac ta muc 7: danh sach mo cho chi bao AI sau GD2).
 */
describe("INDICATOR_DEFS — nhat quan voi registry", () => {
  it("cung id, cung thu tu voi registry", () => {
    expect(INDICATOR_DEFS.map((d) => d.id)).toEqual(INDICATOR_REGISTRY.map((m) => m.id));
    expect(new Set(INDICATOR_DEFS.map((d) => d.id)).size).toBe(INDICATOR_DEFS.length);
  });

  it("moi def: outputs keys khop registry, warmup(defaults) khop registry", () => {
    for (const def of INDICATOR_DEFS) {
      const meta = INDICATOR_REGISTRY.find((m) => m.id === def.id);
      expect(meta).toBeDefined();
      expect(def.outputs.map((o) => o.key)).toEqual(meta?.outputs.map((o) => o.key));
      expect(def.outputs.map((o) => o.type)).toEqual(meta?.outputs.map((o) => o.type));
      expect(def.placement).toBe(meta?.placement);
      expect(def.name).toBe(meta?.name);
      expect(def.defaults).toEqual(meta?.defaults);
      // warmup(p) voi tham so mac dinh phai bang warmup trong registry.
      const w = def.warmup(def.defaults);
      expect(w).toBe(meta?.warmup);
    }
  });

  it("getDef tim theo id, tra undefined khi khong co", () => {
    for (const def of INDICATOR_DEFS) {
      expect(getDef(def.id)).toBe(def);
    }
    expect(getDef("khong-ton-tai")).toBeUndefined();
  });

  it("moi def tao duoc state co update/commit", () => {
    for (const def of INDICATOR_DEFS) {
      const state = def.create(def.defaults);
      expect(typeof state.update).toBe("function");
      expect(typeof state.commit).toBe("function");
    }
  });
});
