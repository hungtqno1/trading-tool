/**
 * Barrel @goldpulse/licensing — ADM-HIDE (ADR-0059; LIC-HARD lát 1
 * ADR-0058; GD7 ADR-0028).
 * Export plans/features, entitlement (canUse), license key ngắn,
 * license đã ký Ed25519, mã máy, store interfaces + store bộ nhớ.
 * Không import React/Tauri/node:fs — an toàn cho
 * build browser (Vite) lẫn test Node.
 *
 * ADM-HIDE: audit log Admin đã xóa cùng tài khoản Admin (không còn
 * sự kiện bypass nào để log — ADR-0028 L4 đóng theo cách này).
 */
export * from "./plans.js";
export * from "./entitlement.js";
export * from "./key.js";
export * from "./signedLicense.js";
export * from "./machine.js";
export * from "./store.js";
