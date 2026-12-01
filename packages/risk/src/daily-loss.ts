/**
 * Daily loss limit — GD8 S2, theo R3 §3.4 (định nghĩa chính xác).
 *
 * - Ngày tính theo Asia/Ho_Chi_Minh (UTC+7 cố định, không DST), 00:00–23:59.
 * - dailyLoss = −(tổng realized PnL hôm nay của GoldPulse)
 *             + −(phần floating âm của vị thế GoldPulse đang mở)
 *   (floating dương không trừ vào loss — chỉ phần âm mới tính).
 * - Ngưỡng = equity đầu ngày × dailyLossLimitPct.
 * - Chạm ngưỡng (dailyLoss >= ngưỡng) → RiskGate REJECT lệnh mới tới hết ngày.
 * - Chỉ tính lệnh GoldPulse (magic = 20261130): bên gọi tự lọc trước khi
 *   đưa PnL vào đây; class này không biết lệnh nào là của GoldPulse.
 * - Không cho reset tay trong ngày (R3 §3.4): resetForDay chỉ có tác dụng
 *   khi sang ngày mới; gọi lại trong cùng ngày là no-op.
 *
 * Mọi thời gian truyền vào bằng ms epoch tường minh (nowMs/tsMs) — không
 * dùng Date.now() ẩn trong logic, để test được.
 */

/** Múi giờ Việt Nam: UTC+7 cố định, không có giờ tiết kiệm ánh sáng. */
export const VN_UTC_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Trả về khóa ngày YYYY-MM-DD của 1 mốc ms theo giờ Việt Nam (UTC+7). */
export function dayKey(tsMs: number): string {
  return new Date(tsMs + VN_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

export class DailyLossTracker {
  private dayStartEquity: number;
  private readonly dailyLossLimitPct: number;
  private currentDayKey: string | null = null;
  private realizedToday = 0;
  private floatingPnl = 0;

  constructor(dayStartEquity: number, dailyLossLimitPct: number) {
    this.dayStartEquity = dayStartEquity;
    this.dailyLossLimitPct = dailyLossLimitPct;
  }

  /** Equity đầu ngày hiện tại (dùng để tính ngưỡng). */
  getDayStartEquity(): number {
    return this.dayStartEquity;
  }

  /** Ngày (YYYY-MM-DD giờ VN) mà tracker đang theo dõi, null nếu chưa có dữ liệu. */
  getCurrentDayKey(): string | null {
    return this.currentDayKey;
  }

  /** Đổi ngày (nếu tsMs thuộc ngày mới): xóa realized/floating cũ. */
  private rolloverIfNewDay(tsMs: number): void {
    const key = dayKey(tsMs);
    if (this.currentDayKey === null) {
      this.currentDayKey = key;
      return;
    }
    if (key !== this.currentDayKey) {
      this.currentDayKey = key;
      this.realizedToday = 0;
      this.floatingPnl = 0;
    }
  }

  /**
   * Ghi 1 khoản PnL đã chốt (dương = lãi, âm = lỗ) vào ngày của tsMs.
   * Nếu tsMs thuộc ngày mới thì tự reset số liệu ngày cũ trước khi ghi.
   * Lưu ý: khi sang ngày mới bằng đường này, equity đầu ngày KHÔNG tự đổi
   * (không biết equity lúc 00:00) — bên gọi dùng resetForDay(tsMs, equity)
   * khi mở app / lúc 00:00 để cập nhật equity đầu ngày mới.
   */
  recordRealized(pnl: number, tsMs: number): void {
    this.rolloverIfNewDay(tsMs);
    this.realizedToday += pnl;
  }

  /** Cập nhật PnL đang nổi (floating) của các vị thế GoldPulse đang mở. */
  setFloating(floatingPnl: number): void {
    this.floatingPnl = floatingPnl;
  }

  /**
   * Lỗ trong ngày theo công thức R3 §3.4: −(realized) + −(phần floating âm).
   * Trả về số >= 0 trong các trường hợp thông thường; nếu lãi realized lớn
   * hơn lỗ floating thì có thể âm (tức đang lãi ròng) — isLimitHit vẫn false.
   */
  dailyLoss(): number {
    const floatingLoss = this.floatingPnl < 0 ? -this.floatingPnl : 0;
    return -this.realizedToday + floatingLoss;
  }

  /** Ngưỡng lỗ ngày = equity đầu ngày × dailyLossLimitPct. */
  limitAmount(): number {
    return this.dayStartEquity * this.dailyLossLimitPct;
  }

  /** true khi đã chạm (hoặc vượt) ngưỡng lỗ ngày. */
  isLimitHit(): boolean {
    return this.dailyLoss() >= this.limitAmount();
  }

  /**
   * Chuyển sang ngày mới: xóa realized/floating cũ, cập nhật equity đầu ngày.
   * Gọi lúc 00:00 (nếu app đang chạy) hoặc lúc mở app lần đầu trong ngày mới.
   * Nếu tsMs vẫn cùng ngày đang theo dõi thì không làm gì (không cho reset
   * tay trong ngày để "gỡ" giới hạn sau khi thua — R3 §3.4).
   */
  resetForDay(tsMs: number, equityAtDayStart: number): void {
    const key = dayKey(tsMs);
    if (this.currentDayKey !== null && key === this.currentDayKey) {
      return;
    }
    this.currentDayKey = key;
    this.realizedToday = 0;
    this.floatingPnl = 0;
    this.dayStartEquity = equityAtDayStart;
  }
}
