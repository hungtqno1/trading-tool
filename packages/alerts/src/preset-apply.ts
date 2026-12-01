/**
 * Hotfix #4 (01/12/2026) — ap preset khong duoc tao rule trung noi dung.
 *
 * Founder ap preset mau 2 lan -> 2 the XAUUSD BUY M9 giong het nhau:
 * handleApplyPreset cu chi tranh trung theo `id` (trung id thi cap id
 * moi va them lai), nen rule trung noi dung van duoc them.
 *
 * "Cung noi dung" o day = symbol + side + timeframe + logic +
 * conditions + channels (theo yeu cau hotfix). id, name, enabled,
 * leadTimeSec... khong tinh. Thu tu conditions la mot phan noi dung
 * hien thi nen so sanh theo thu tu; thu tu channels khong mang nghia
 * nen so sanh dang tap hop.
 */
import type { AlertChannel, AlertRule } from "./types.js";

/** Hai rule co cung noi dung (theo dinh nghia o tren) hay khong. */
export function sameRuleContent(a: AlertRule, b: AlertRule): boolean {
  if (
    a.symbol !== b.symbol ||
    a.side !== b.side ||
    a.timeframe !== b.timeframe ||
    a.logic !== b.logic
  ) {
    return false;
  }
  if (a.conditions.length !== b.conditions.length) return false;
  for (let i = 0; i < a.conditions.length; i += 1) {
    const ca = a.conditions[i];
    const cb = b.conditions[i];
    if (ca === undefined || cb === undefined) return false;
    if (ca.left !== cb.left || ca.op !== cb.op || ca.right !== cb.right) return false;
  }
  return sameChannelSet(a.channels, b.channels);
}

/** So sanh kenh dang tap hop (khong tinh thu tu). */
function sameChannelSet(a: readonly AlertChannel[], b: readonly AlertChannel[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((c, i) => c === sortedB[i]);
}

export interface PresetApplyPlan {
  /** Rule se them (da doi id moi neu trung id voi rule da co). */
  toAdd: AlertRule[];
  /** So rule bi bo qua vi trung noi dung voi rule da co. */
  skipped: number;
  /** So rule duoc cap id moi vi trung id nhung khac noi dung. */
  renamed: number;
}

/**
 * Lap ke hoach ap preset: bo qua rule trung noi dung, cap id moi cho
 * rule trung id nhung khac noi dung, giu nguyen id cho rule moi that su.
 * `nextId` do caller cung cap (desktop dung nextAlertRuleId cua store)
 * va phai tra id chua tung dung.
 */
export function planPresetApply(
  existing: readonly AlertRule[],
  incoming: readonly AlertRule[],
  nextId: () => string,
): PresetApplyPlan {
  const knownIds = new Set(existing.map((r) => r.id));
  const toAdd: AlertRule[] = [];
  let skipped = 0;
  let renamed = 0;
  for (const rule of incoming) {
    const duplicate =
      existing.some((r) => sameRuleContent(r, rule)) || toAdd.some((r) => sameRuleContent(r, rule));
    if (duplicate) {
      skipped += 1;
      continue;
    }
    if (knownIds.has(rule.id)) {
      const renamedRule = { ...rule, id: nextId() };
      toAdd.push(renamedRule);
      knownIds.add(renamedRule.id);
      renamed += 1;
    } else {
      toAdd.push(rule);
      knownIds.add(rule.id);
    }
  }
  return { toAdd, skipped, renamed };
}
