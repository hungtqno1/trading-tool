/**
 * Store rieng cho trang thai cap nhat (FR-21, GĐ6 nhom B).
 *
 * Tach khoi store.ts chung de nhom B khong phai sua file dung chung:
 * App.tsx kiem tra lang mot lan khi mo app roi ghi vao day;
 * UpdateSettingsSection (man Cai dat) va StatusBar doc tu day.
 * Chi giu du lieu hien thi don gian (plain data) — handle cai dat
 * that (co ham downloadAndInstall) nam trong updater.ts, khong dua
 * vao store.
 */

import { create } from "zustand";
import type { UpdateInfo } from "./updater.js";

export interface UpdateStoreState {
  /** Ban moi da tim thay (null = chua thay / da bo qua). */
  availableUpdate: UpdateInfo | null;
  /** Thoi diem kiem tra gan nhat (ms epoch), null = chua kiem tra lan nao. */
  lastCheckedAt: number | null;
  setAvailableUpdate(update: UpdateInfo | null): void;
  setLastCheckedAt(ts: number): void;
}

export const useUpdateStore = create<UpdateStoreState>()((set) => ({
  availableUpdate: null,
  lastCheckedAt: null,
  setAvailableUpdate: (availableUpdate) => set({ availableUpdate }),
  setLastCheckedAt: (lastCheckedAt) => set({ lastCheckedAt }),
}));
