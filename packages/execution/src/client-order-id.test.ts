import { describe, expect, it, vi } from "vitest";
import { createClientOrderId, randomUuid } from "./client-order-id.js";

describe("createClientOrderId", () => {
  it("dung dinh dang gp-<uuid v4>-<seq>, mac dinh seq = 1", () => {
    const id = createClientOrderId();
    expect(id).toMatch(
      /^gp-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-1$/,
    );
  });

  it("ton trong seq truyen vao", () => {
    expect(createClientOrderId(7)).toMatch(/-7$/);
    expect(createClientOrderId(42)).toMatch(/-42$/);
  });

  it("moi lan goi sinh id duy nhat", () => {
    const ids = new Set(Array.from({ length: 100 }, () => createClientOrderId()));
    expect(ids.size).toBe(100);
  });

  it("fallback khi khong co crypto.randomUUID van sinh dung dinh dang uuid v4", () => {
    vi.stubGlobal("crypto", undefined);
    try {
      expect(randomUuid()).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(createClientOrderId()).toMatch(/-1$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
