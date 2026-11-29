import { describe, expect, it, vi } from "vitest";
import { createStatusSubject } from "./base.js";

describe("createStatusSubject", () => {
  it("emit den moi subscriber; unsubscribe dung nhan", () => {
    const { status$, emit, current } = createStatusSubject("down");
    expect(current()).toBe("down");
    const fn = vi.fn();
    const off = status$.subscribe(fn);
    emit("connected");
    expect(fn).toHaveBeenCalledWith("connected");
    expect(current()).toBe("connected");
    off();
    emit("down");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
