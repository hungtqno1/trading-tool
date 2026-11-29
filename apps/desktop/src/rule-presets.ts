import { parseRulePreset, serializeRulePreset, type RulePreset } from "@goldpulse/alerts";

/**
 * Danh sách preset quy tắc đã lưu (GĐ5 nhóm C, FR-11).
 *
 * Lưu localStorage, key riêng với rule đang chạy (ALERT_RULES_KEY):
 * preset là "khuôn mẫu" để áp dụng/xuất file, còn rule trong store là
 * bản đang chạy. Mục hỏng trong danh sách được bỏ qua thay vì làm hỏng
 * cả danh sách. Chỉ lưu rule + metadata — KHÔNG lưu key/token.
 */
export const RULE_PRESETS_KEY = "goldpulse.rule-presets.v1";

export type { RulePreset };

/** Đọc các preset đã lưu; file hỏng hoặc mục hỏng thì bỏ qua, trả rỗng. */
export function loadRulePresets(): RulePreset[] {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(RULE_PRESETS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: RulePreset[] = [];
    for (const item of parsed) {
      try {
        out.push(parseRulePreset(JSON.stringify(item)));
      } catch {
        /* bỏ mục hỏng, giữ các preset còn lại */
      }
    }
    return out;
  } catch {
    return [];
  }
}

function storeRulePresets(list: RulePreset[]): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    const plain = list.map((p) => JSON.parse(serializeRulePreset(p)) as unknown);
    localStorage.setItem(RULE_PRESETS_KEY, JSON.stringify(plain));
    return true;
  } catch {
    return false;
  }
}

/** Lưu preset (upsert theo tên). Trả false khi không ghi được localStorage. */
export function saveRulePreset(preset: RulePreset): boolean {
  const all = loadRulePresets();
  const idx = all.findIndex((p) => p.name === preset.name);
  if (idx >= 0) all[idx] = preset;
  else all.push(preset);
  return storeRulePresets(all);
}

/** Xóa preset theo tên. Trả false khi không tìm thấy hoặc không lưu được. */
export function deleteRulePreset(name: string): boolean {
  const all = loadRulePresets();
  const kept = all.filter((p) => p.name !== name);
  if (kept.length === all.length) return false;
  return storeRulePresets(kept);
}
