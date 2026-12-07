/**
 * TauriMt5ServerPort — Mt5ServerPort chay tren desktop that (S3, ADR-0052 §2.1).
 *
 * Glue mong giua LocalTransport va Rust TCP server: gui qua invoke
 * `mt5_send`, nhan dong qua listen `mt5-message`, theo doi trang thai
 * qua listen `mt5-status`. KHONG chua logic giao dich — chi chuyen dong.
 *
 * Rust server + 4 commands chua co o PR A (PR B) — goi send() luc nay
 * se reject "command not found" tu Tauri (dung nhu ky vong); port nay
 * duoc noi day du o PR B/C. invoke/listen tiem duoc qua opts de test
 * trong Node (khong import @tauri-apps/api o top-level — tranh loi
 * khi chay test Node / SSR).
 */

import type { Mt5ServerPort } from "@goldpulse/providers/src/mt5/local-transport.js";

/** Payload event `mt5-status` tu Rust (xem thiet ke §1.5). */
export interface Mt5StatusPayload {
  connected: boolean;
  eaVersion: string | null;
  accountLogin: string | null;
  lastPingAtMs: number | null;
  reason: string | null;
}

export type TauriInvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

export type TauriListenFn = <T>(
  event: string,
  handler: (event: { payload: T }) => void,
) => Promise<() => void>;

export interface TauriMt5ServerPortOptions {
  invokeFn?: TauriInvokeFn;
  listenFn?: TauriListenFn;
}

/**
 * Trang thai mac dinh: chua noi (server chua start). start() dang ky
 * listen 1 lan (idempotent) — goi truoc khi dung LocalTransport.
 */
export class TauriMt5ServerPort implements Mt5ServerPort {
  private readonly invokeFn: TauriInvokeFn | undefined;
  private readonly listenFn: TauriListenFn | undefined;
  private readonly lineListeners = new Set<(line: string) => void>();
  private readonly statusListeners = new Set<(status: Mt5StatusPayload) => void>();
  private readonly unlistens: Array<() => void> = [];
  private started = false;
  private connected = false;
  private lastStatus: Mt5StatusPayload | null = null;

  constructor(opts: TauriMt5ServerPortOptions = {}) {
    this.invokeFn = opts.invokeFn;
    this.listenFn = opts.listenFn;
  }

  /** Dang ky listen mt5-message + mt5-status (goi 1 lan; goi lai la no-op). */
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const listen = this.listenFn ?? (await import("@tauri-apps/api/event")).listen;
    const unlistenMessage = await listen<{ line: string }>("mt5-message", (event) => {
      for (const cb of [...this.lineListeners]) {
        cb(event.payload.line);
      }
    });
    this.unlistens.push(unlistenMessage);
    const unlistenStatus = await listen<Mt5StatusPayload>("mt5-status", (event) => {
      this.lastStatus = event.payload;
      this.connected = event.payload.connected;
      for (const cb of [...this.statusListeners]) {
        cb({ ...event.payload });
      }
    });
    this.unlistens.push(unlistenStatus);
  }

  /** Huy cac listen da dang ky (dung khi huy port). */
  stop(): void {
    for (const unlisten of this.unlistens) {
      unlisten();
    }
    this.unlistens.length = 0;
    this.started = false;
    this.connected = false;
  }

  async send(line: string): Promise<void> {
    const invoke = this.invokeFn ?? (await import("@tauri-apps/api/core")).invoke;
    try {
      await invoke("mt5_send", { message: line });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("EA_NOT_CONNECTED")) {
        throw new Error("EA_NOT_CONNECTED");
      }
      throw error;
    }
  }

  onLine(cb: (line: string) => void): () => void {
    this.lineListeners.add(cb);
    return () => {
      this.lineListeners.delete(cb);
    };
  }

  /**
   * S3 PR C: dang ky nhan event `mt5-status` (Mt5LiveService dung de
   * cap nhat trang thai EA / ghi diagnostic khi EA ngat).
   */
  onStatus(cb: (status: Mt5StatusPayload) => void): () => void {
    this.statusListeners.add(cb);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  isConnected(): boolean {
    return this.connected;
  }

  /** Trang thai EA cuoi cung nhan duoc (null khi chua co event nao). */
  getLastStatus(): Mt5StatusPayload | null {
    return this.lastStatus === null ? null : { ...this.lastStatus };
  }
}
