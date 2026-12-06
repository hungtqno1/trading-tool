/**
 * Đồng bộ số cảnh báo đang chạy lên menu tray — Giai đoạn 5, nhóm D.
 *
 * Sửa tồn đọng GĐ4 (ADR-0015 mục 5): menu tray chỉ hiện số lúc mở app.
 * Frontend gọi Tauri command `set_tray_alert_count` mỗi khi số lượng
 * đổi (App.tsx theo dõi countRunningAlerts); Rust rebuild menu với số
 * mới (main.rs). Trên web artifact (không có Tauri) thì không làm gì.
 * Gọi lỗi (bản build cũ chưa có lệnh) thì bỏ qua lặng — không làm giả
 * số liệu, lần đổi sau sẽ thử lại.
 */

export type TrayInvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

async function defaultInvoke(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(cmd, args);
}

function isTauriRuntime(): boolean {
  try {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
  } catch {
    return false;
  }
}

export interface TraySyncOptions {
  invokeFn?: TrayInvokeFn;
  /** Tiêm cho test; mặc định đọc __TAURI_INTERNALS__ thật. */
  isTauri?: boolean;
}

/**
 * Tạo hàm đồng bộ có dedupe: chỉ invoke khi (số lượng, ngôn ngữ) khác lần
 * gửi thành công trước đó — đổi ngôn ngữ cũng rebuild menu tray (Bug 2).
 * Trả true khi đã gửi, false khi bỏ qua/lỗi.
 */
export function createTraySync(
  opts: TraySyncOptions = {},
): (count: number, lang: string) => Promise<boolean> {
  const invokeFn = opts.invokeFn ?? defaultInvoke;
  const isTauri = opts.isTauri ?? isTauriRuntime();
  let lastSent: string | null = null;
  return async (count: number, lang: string): Promise<boolean> => {
    if (!isTauri) return false;
    const key = `${count}|${lang}`;
    if (key === lastSent) return false;
    try {
      await invokeFn("set_tray_alert_count", { count, lang });
      lastSent = key;
      return true;
    } catch {
      return false;
    }
  };
}

/** Singleton dùng ở App.tsx. */
export const syncTrayAlertCount = createTraySync();
