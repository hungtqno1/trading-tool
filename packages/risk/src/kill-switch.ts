/**
 * Kill switch — GD8 S2, theo R3 §3.5.
 *
 * BẬT kill switch = dừng MỌI cảnh báo/lệnh mới (RiskGate REJECT với code
 * KILL_SWITCH_ON; AlertEngine tạm dừng đánh giá rule mới). Vị thế đang mở
 * KHÔNG tự đóng; chart/data vẫn chạy để người dùng quan sát.
 *
 * Trạng thái phải bền vững qua restart: KillSwitch đọc/ghi qua
 * KillSwitchStore ngay mỗi lần bật/tắt. Bản SQLite (bảng kill_switch_state,
 * R3 §5) sẽ do package execution viết sau, theo đúng interface này —
 * package risk KHÔNG tự viết SQLite, không import sql.js.
 *
 * Thời gian truyền tường minh (nowMs) — không dùng Date.now() ẩn trong
 * logic. Nếu bên gọi không truyền nowMs, enabledAtMs ghi null (không tự
 * đoán thời gian) — bên gọi ở production phải truyền thời gian thật.
 */

export interface KillSwitchState {
  enabled: boolean;
  /** Thời điểm bật (ms epoch), null nếu không rõ / chưa từng bật. */
  enabledAtMs: number | null;
  /** Ai bật/tắt lần cuối (user id / "admin" / "system"). */
  enabledBy: string;
  /** Lý do bật (nếu có), null khi tắt hoặc không ghi lý do. */
  reason: string | null;
}

export interface KillSwitchStore {
  load(): KillSwitchState | null;
  save(state: KillSwitchState): void;
}

export class KillSwitch {
  private readonly store: KillSwitchStore;

  constructor(store: KillSwitchStore) {
    this.store = store;
  }

  /** true khi kill switch đang BẬT (chặn mọi cảnh báo/lệnh mới). */
  isOn(): boolean {
    return this.store.load()?.enabled ?? false;
  }

  /** Trạng thái đầy đủ hiện tại, null nếu chưa từng lưu trạng thái nào. */
  getState(): KillSwitchState | null {
    return this.store.load();
  }

  /**
   * BẬT kill switch (1 click, không cần xác nhận — tình huống khẩn cấp).
   * Lưu ngay qua store để restart app vẫn nhớ trạng thái BẬT (R3 §3.5).
   */
  enable(by: string, reason?: string, nowMs?: number): void {
    this.store.save({
      enabled: true,
      enabledAtMs: nowMs ?? null,
      enabledBy: by,
      reason: reason ?? null,
    });
  }

  /**
   * TẮT kill switch (resume). Production phải yêu cầu người dùng xác nhận
   * đã kiểm tra tài khoản trước khi gọi hàm này (R3 §3.5) — hàm này chỉ
   * đổi trạng thái + ghi log qua store, không tự kiểm tra điều kiện resume.
   */
  disable(by: string, nowMs?: number): void {
    void nowMs;
    this.store.save({
      enabled: false,
      enabledAtMs: null,
      enabledBy: by,
      reason: null,
    });
  }
}

/**
 * Store kill switch trong bộ nhớ — dùng cho test và làm fallback khi chưa
 * có SQLite. Dữ liệu mất khi process tắt (chỉ bản SQLite mới bền vững).
 */
export class MemoryKillSwitchStore implements KillSwitchStore {
  private state: KillSwitchState | null = null;

  load(): KillSwitchState | null {
    return this.state === null ? null : { ...this.state };
  }

  save(state: KillSwitchState): void {
    this.state = { ...state };
  }
}
