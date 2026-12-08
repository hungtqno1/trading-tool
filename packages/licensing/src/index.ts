/**
 * Barrel @goldpulse/licensing — LIC-HARD lát 1 (ADR-0058; GD7 ADR-0028).
 * Export plans/features, entitlement (canUse), license key ngắn,
 * license đã ký Ed25519, mã máy, store interfaces + store bộ nhớ,
 * audit log Admin. Không import React/Tauri/node:fs — an toàn cho
 * build browser (Vite) lẫn test Node.
 */
export * from "./plans.js";
export * from "./entitlement.js";
export * from "./key.js";
export * from "./signedLicense.js";
export * from "./machine.js";
export * from "./store.js";
export * from "./audit.js";
