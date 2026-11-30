/**
 * Audit log Admin — GD7 (R3 §6 D2, ADR-0028).
 *
 * Mọi lần Admin bypass cổng license đều phải ghi audit: thời gian,
 * tính năng được mở, lý do. Đây là log thuần trong bộ nhớ (per-phiên);
 * bảng `admin_audit` bền trong SQLite là bước hoàn thiện GD7 sau
 * (theo R3 §17 GD7), chưa có trong lát cắt này — xem ADR-0028.
 * Log này KHÔNG đồng bộ cloud, và không ghi key/token.
 */

import type { FeatureId } from "./plans.js";

/** Một mục audit: Admin đã bypass cổng license cho tính năng nào. */
export interface AdminAuditEntry {
  atMs: number;
  action: "admin-bypass-license";
  feature: FeatureId;
  detail: string;
}

/** Log audit trong bộ nhớ — append-only trong phiên. */
export interface AdminAuditLog {
  record(entry: AdminAuditEntry): void;
  list(): AdminAuditEntry[];
  clear(): void;
}

export function createAdminAuditLog(): AdminAuditLog {
  const entries: AdminAuditEntry[] = [];
  return {
    record(entry: AdminAuditEntry): void {
      entries.push({ ...entry });
    },
    list(): AdminAuditEntry[] {
      return [...entries];
    },
    clear(): void {
      entries.length = 0;
    },
  };
}

/** Tạo mục audit cho một lần Admin bypass cổng license. */
export function adminBypassEntry(feature: FeatureId, atMs: number): AdminAuditEntry {
  return {
    atMs,
    action: "admin-bypass-license",
    feature,
    detail: "Admin bypass cổng license/thanh toán (không bypass cổng an toàn/rủi ro).",
  };
}
