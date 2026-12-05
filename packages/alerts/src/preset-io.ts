import { createTrendMomentumRules } from "./presets.js";
import { validateRule } from "./rules.js";
import type { AlertRule } from "./types.js";

/**
 * FR-11 (GĐ5, nhóm C): xuất / nhập preset quy tắc cảnh báo dạng JSON.
 *
 * Module thuần — không import React/Tauri/Node API, chạy được cả Node
 * (vitest) lẫn browser (Vite). Mọi lỗi đều là Error với thông điệp tiếng
 * Việt rõ ràng; KHÔNG throw lỗi JSON thô, KHÔNG import một nửa: parse
 * validate toàn bộ preset trước khi trả về, rule nào sai cũng làm cả
 * file bị từ chối.
 *
 * Định dạng file (xem docs/adr/0019-gd5-presets.md):
 *   {
 *     "kind": "goldpulse.rule-preset",
 *     "version": 1,
 *     "name": "Xu hướng + Động lượng",
 *     "description": "...",            // tùy chọn
 *     "createdAt": "2026-11-30T...",   // ISO 8601, tùy chọn (thiếu -> now)
 *     "rules": [ AlertRule, ... ]      // >= 1 rule, mỗi rule qua validateRule
 *   }
 */

/** Định danh loại file preset quy tắc. */
export const RULE_PRESET_KIND = "goldpulse.rule-preset";
/** Phiên bản định dạng duy nhất được hỗ trợ hiện tại. */
export const RULE_PRESET_VERSION = 1;

/** Preset quy tắc: tập rule + metadata (FR-11). */
export interface RulePreset {
  name: string;
  description?: string;
  createdAt: string; // ISO 8601
  rules: AlertRule[];
}

function fail(msg: string): never {
  throw new Error(`Preset không hợp lệ: ${msg}`);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function reqNonEmptyString(v: unknown, field: string): string {
  if (typeof v !== "string" || v.trim() === "") {
    fail(`trường "${field}" phải là chuỗi không rỗng`);
  }
  return v as string;
}

/**
 * Preset mẫu "Xu hướng + Động lượng" (tài liệu mục 7, JSON mẫu mục 8):
 * 2 rule Tăng/Giảm từ createTrendMomentumRules, có sẵn theo mặc định và
 * export được. Rule dùng key output thật (ema-cloud.fast, supertrend.dir,
 * rsi.value, adx.adx) — xem ADR-0012.
 */
export function createDefaultRulePreset(symbol: string, timeframe: string): RulePreset {
  return {
    name: "Xu hướng + Động lượng",
    description:
      "Preset mẫu: Dải EMA 21/55 + SuperTrend + RSI cắt MA + ADX > 20 (2 quy tắc Tăng/Giảm).",
    createdAt: new Date().toISOString(),
    rules: createTrendMomentumRules(symbol, timeframe),
  };
}

/**
 * Serialize preset thành JSON (thụt 2 khoảng trắng). Validate toàn bộ
 * rule trước khi serialize — preset chứa rule sai thì throw, không xuất
 * file nửa vời.
 */
export function serializeRulePreset(preset: RulePreset): string {
  if (!isRecord(preset)) fail("preset phải là object");
  const name = reqNonEmptyString(preset.name, "name");
  if (preset.description !== undefined && typeof preset.description !== "string") {
    fail(`trường "description" phải là chuỗi`);
  }
  if (!Array.isArray(preset.rules) || preset.rules.length === 0) {
    fail(`trường "rules" phải là mảng có ít nhất 1 quy tắc`);
  }
  const rules = preset.rules.map((r, i) => {
    try {
      return validateRule(r);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      fail(`rules[${i}] không hợp lệ — ${detail}`);
    }
  });
  const seen = new Set<string>();
  for (const r of rules) {
    if (seen.has(r.id)) fail(`trùng id quy tắc "${r.id}"`);
    seen.add(r.id);
  }
  const createdAt =
    typeof preset.createdAt === "string" && !Number.isNaN(Date.parse(preset.createdAt))
      ? preset.createdAt
      : new Date().toISOString();
  const out: Record<string, unknown> = {
    kind: RULE_PRESET_KIND,
    version: RULE_PRESET_VERSION,
    name,
    createdAt,
    rules,
  };
  if (preset.description !== undefined) out.description = preset.description;
  return JSON.stringify(out, null, 2);
}

/**
 * Parse + validate JSON preset. Throw Error tiếng Việt rõ ràng khi:
 * JSON sai cú pháp, sai kind, version không hỗ trợ, thiếu/sai trường,
 * rule không hợp lệ, trùng id rule. Không trả về preset một nửa.
 */
export function parseRulePreset(text: string): RulePreset {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`file không phải JSON hợp lệ (${detail})`);
  }
  if (!isRecord(parsed)) fail("nội dung file phải là một object JSON");
  if (parsed.kind !== RULE_PRESET_KIND) {
    fail(
      `không phải file preset quy tắc GoldPulse (kind phải là "${RULE_PRESET_KIND}", nhận được ${JSON.stringify(parsed.kind)})`,
    );
  }
  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    fail(`trường "version" phải là số nguyên (nhận được ${JSON.stringify(parsed.version)})`);
  }
  if (parsed.version > RULE_PRESET_VERSION) {
    fail(
      `phiên bản preset v${parsed.version} chưa được hỗ trợ (app hiện hỗ trợ v${RULE_PRESET_VERSION}) — cập nhật app rồi nhập lại`,
    );
  }
  if (parsed.version < RULE_PRESET_VERSION) {
    fail(
      `phiên bản preset v${parsed.version} đã cũ và không còn được hỗ trợ (app hiện dùng v${RULE_PRESET_VERSION})`,
    );
  }
  const name = reqNonEmptyString(parsed.name, "name");
  let description: string | undefined;
  if (parsed.description !== undefined) {
    if (typeof parsed.description !== "string") {
      fail(`trường "description" phải là chuỗi`);
    }
    description = parsed.description;
  }
  let createdAt = new Date().toISOString();
  if (parsed.createdAt !== undefined) {
    if (typeof parsed.createdAt !== "string" || Number.isNaN(Date.parse(parsed.createdAt))) {
      fail(`trường "createdAt" phải là chuỗi ngày giờ ISO 8601 hợp lệ`);
    }
    createdAt = parsed.createdAt;
  }
  if (!Array.isArray(parsed.rules) || parsed.rules.length === 0) {
    fail(`trường "rules" phải là mảng có ít nhất 1 quy tắc`);
  }
  const rules = parsed.rules.map((r, i) => {
    try {
      return validateRule(r);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      fail(`rules[${i}] không hợp lệ — ${detail}`);
    }
  });
  const seen = new Set<string>();
  for (const r of rules) {
    if (seen.has(r.id)) fail(`trùng id quy tắc "${r.id}"`);
    seen.add(r.id);
  }
  return { name, ...(description !== undefined ? { description } : {}), createdAt, rules };
}

/** Bản không throw của parseRulePreset — tiện cho UI báo lỗi qua notice. */
export function tryParseRulePreset(
  text: string,
): { ok: true; preset: RulePreset } | { ok: false; error: string } {
  try {
    return { ok: true, preset: parseRulePreset(text) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Tên file tải về cho preset, đã bỏ dấu/ký tự lạ. */
export function rulePresetFileName(preset: RulePreset): string {
  const slug = preset.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `goldpulse-preset-${slug || "preset"}.json`;
}
