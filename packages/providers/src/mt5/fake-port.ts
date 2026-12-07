/**
 * FakePort — cong gia lap Mt5ServerPort cho test (chi dung trong test).
 *
 * Mo phong phia Rust/EA trong bo nho: ghi lai dong da gui, phat dong
 * tu dong tra loi qua `autoRespond`, gia lap mat ket noi / loi gui.
 * KHONG export ra index chinh cua @goldpulse/providers (chi export
 * qua barrel mt5/ de test + PR sau dung).
 */

import type { Mt5Envelope } from "./protocol.js";
import { parseMt5Line } from "./protocol.js";
import type { Mt5ServerPort } from "./local-transport.js";

/** Loi gui khi EA chua noi — cung chuoi ma Rust tra (xem §1.5). */
export const EA_NOT_CONNECTED_MESSAGE = "EA_NOT_CONNECTED";

export class FakePort implements Mt5ServerPort {
  private readonly listeners = new Set<(line: string) => void>();
  private connected = true;
  private failSendWith: Error | null = null;
  private readonly sent: string[] = [];

  /**
   * Ham tu dong tra loi: nhan request da parse, tra envelope response
   * (se duoc emit lai cho transport) hoac null = khong tra loi
   * (de test timeout). Mac dinh null.
   */
  autoRespond: ((request: Mt5Envelope) => Mt5Envelope | null) | null = null;

  /** Moi dong da gui qua send(), theo thu tu. */
  get sentLines(): readonly string[] {
    return this.sent;
  }

  /** So dong da gui. */
  get sentCount(): number {
    return this.sent.length;
  }

  setConnected(connected: boolean): void {
    this.connected = connected;
  }

  setFailSend(error: Error | null): void {
    this.failSendWith = error;
  }

  async send(line: string): Promise<void> {
    if (this.failSendWith !== null) {
      const error = this.failSendWith;
      this.failSendWith = null;
      throw error;
    }
    if (!this.connected) {
      throw new Error(EA_NOT_CONNECTED_MESSAGE);
    }
    this.sent.push(line);
    const request = parseMt5Line(line);
    if (request !== null && this.autoRespond !== null) {
      const response = this.autoRespond(request);
      if (response !== null) {
        const responseLine = JSON.stringify(response);
        // Tra loi o microtask sau — transport da dang ky pending truoc
        // khi goi send() nen response khong the ve truoc pending.
        queueMicrotask(() => this.emitLine(responseLine));
      }
    }
  }

  onLine(cb: (line: string) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  isConnected(): boolean {
    return this.connected;
  }

  /** Dua 1 dong tu phia EA vao (test tu phat, hoac gia lap EA gui muon). */
  emitLine(line: string): void {
    for (const cb of [...this.listeners]) {
      cb(line);
    }
  }
}
