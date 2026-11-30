/**
 * Barrel @goldpulse/licensing — GD7 Nền tảng Pro (ADR-0028).
 * Export plans/features, entitlement (canUse), license key offline,
 * store interfaces + store bộ nhớ, audit log Admin. Không import
 * React/Tauri/node:fs — an toàn cho build browser (Vite) lẫn test Node.
 */
export * from "./plans.js";
export * from "./entitlement.js";
export * from "./key.js";
export * from "./store.js";
export * from "./audit.js";
