import type { AlertChannel, AlertEvent, AlertSide } from "./types.js";

/**
 * Mot dong trong nhat ky canh bao: AlertEvent + ghi chu (vd. "Đã hủy").
 * deliveredChannels ke thua tu AlertEvent — Dispatcher cap nhat sau khi
 * gui that qua cac kenh (nhom C goi markDelivered).
 *
 * symbol/side/timeframe duoc denormalize tu rule luc engine ghi log
 * (tich hop GD4; timeframe them o GD5 cho thong ke FR-16):
 * RightPanel hien ma/huong/khung truc tiep tu entry, khong can tra rule
 * theo ruleId; entry cu (persist truoc GD4/GD5) khong co cac truong nay
 * thi UI fallback ve tra rule. Tuy chon de tuong thich log cu.
 */
export interface AlertLogEntry extends AlertEvent {
  note?: string;
  symbol?: string;
  side?: AlertSide;
  timeframe?: string;
}

/**
 * Nhat ky canh bao trong bo nho (GD4, nhom B).
 * Engine ghi 1 entry cho moi lan PRE / CONFIRM / CANCEL; Dispatcher
 * (nhom C) goi markDelivered() sau khi gui de ghi dung kenh da gui that.
 * Chi luu ban sao — khong giu tham chieu toi event goc.
 */
export class AlertLog {
  private readonly entries: AlertLogEntry[] = [];

  /** Them 1 entry (ban sao), tra ve ban sao da luu. */
  add(entry: AlertLogEntry): AlertLogEntry {
    const copy: AlertLogEntry = {
      ...entry,
      deliveredChannels: [...entry.deliveredChannels],
      ...(entry.payload ? { payload: { ...entry.payload } } : {}),
      ...(entry.note !== undefined ? { note: entry.note } : {}),
    };
    this.entries.push(copy);
    return { ...copy, deliveredChannels: [...copy.deliveredChannels] };
  }

  /**
   * Ghi cac kenh da gui that cho event. Tra ve true neu tim thay event,
   * false neu khong co event voi id nay (khong throw — ghi log khong duoc
   * lam hong luong canh bao).
   */
  markDelivered(eventId: string, channels: AlertChannel[]): boolean {
    const found = this.entries.find((e) => e.id === eventId);
    if (found === undefined) return false;
    found.deliveredChannels = [...channels];
    return true;
  }

  /** Tat ca entry theo thu tu ghi (ban sao). */
  list(): AlertLogEntry[] {
    return this.entries.map((e) => ({
      ...e,
      deliveredChannels: [...e.deliveredChannels],
      ...(e.payload ? { payload: { ...e.payload } } : {}),
    }));
  }

  /** Serialize toan bo nhat ky (du lieu plain, dung de persist). */
  toJSON(): AlertLogEntry[] {
    return this.list();
  }
}

/**
 * Nhat ky uy quyen — Giai doan 6, nhom C (ADR-0024).
 *
 * Engine tao AlertEngine/Dispatcher voi 1 AlertLog co dinh luc khoi
 * dong (sync), trong khi kho SQLite chi mo duoc bat dong bo sau do.
 * SwitchableAlertLog giu nguyen tham chieu do: moi thao tac uy quyen
 * sang log dich hien tai. switchTo() sao chep toan bo entry da ghi
 * trong phien sang log moi truoc khi doi — khong mat lang le du lieu
 * ghi truoc khi SQLite mo xong (migration trong phien).
 */
export class SwitchableAlertLog extends AlertLog {
  private target: AlertLog;

  constructor(initial?: AlertLog) {
    super();
    this.target = initial ?? new AlertLog();
  }

  add(entry: AlertLogEntry): AlertLogEntry {
    return this.target.add(entry);
  }

  markDelivered(eventId: string, channels: AlertChannel[]): boolean {
    return this.target.markDelivered(eventId, channels);
  }

  list(): AlertLogEntry[] {
    return this.target.list();
  }

  toJSON(): AlertLogEntry[] {
    return this.target.toJSON();
  }

  /**
   * Doi sang log dich: sao chep toan bo entry cua log cu sang log moi
   * (theo thu tu ghi) roi moi doi dich. Doi sang chinh log hien tai
   * thi khong lam gi.
   */
  switchTo(next: AlertLog): void {
    if (next === this.target) return;
    for (const entry of this.target.list()) next.add(entry);
    this.target = next;
  }

  /** Log dich hien tai (de test / kiem tra loai kho dang dung). */
  current(): AlertLog {
    return this.target;
  }
}
