import type { AlertChannel, AlertRule } from "./types.js";
import type { AlertLogEntry } from "./log.js";

/**
 * Thong ke canh bao — Giai doan 5, FR-16 (doc §8, §11; ADR-0017).
 *
 * Module THUAN, khong import React/Tauri, chay duoc trong Node:
 * `computeAlertStats(entries, rules?)` nhan mang AlertLogEntry da ghi
 * va tra object thong ke. Chi tinh tren du lieu da ghi — KHONG bia so
 * lieu, KHONG uoc luong, KHONG doc nen gia.
 *
 * Dinh nghia (xem ADR-0017):
 * - % huy = CANCEL / PRE * 100; % xac nhan = CONFIRM / PRE * 100.
 *   Mau so la so tin hieu Som (PRE), vi moi chu ky canh bao bat dau
 *   bang 1 PRE roi moi CONFIRM hoac CANCEL. PRE + CONFIRM + CANCEL
 *   khong nhat thiet bang nhau (cooldown, het phien giua chung).
 * - Ty le gui thanh cong theo kenh = so event co kenh do trong
 *   deliveredChannels / so event ma rule cua no cau hinh kenh do.
 *   Chi kenh markDelivered that (Dispatcher GĐ4) moi duoc tinh la
 *   delivered; kenh khong co sender hoac gui loi khong tinh.
 *   Khong co bang rule thi mau so khong xac dinh duoc -> null.
 * - % dung huong sau N nen KHONG tinh o day (can du lieu nen sau khi
 *   canh bao kich hoat — thuoc backtest, nhom khac).
 */

export const ALERT_CHANNELS: readonly AlertChannel[] = ["popup", "sound", "toast", "telegram"];

/** Nhom chua xac dinh duoc (entry cu thieu truong + khong co bang rule). */
export const UNKNOWN_GROUP = "unknown";

/** Ty le phan tram 0–100 (lam tron 1 chu so thap phan), null khi mau so = 0. */
export type Rate = number | null;

export interface StageCounts {
  pre: number;
  confirmed: number;
  cancelled: number;
}

export interface RuleStats extends StageCounts {
  ruleId: string;
  ruleName: string;
  total: number;
  cancelRate: Rate;
  confirmRate: Rate;
}

export interface ChannelStats {
  channel: AlertChannel;
  /** So event ma rule cau hinh kenh nay (mau so). */
  attempted: number;
  /** So event co kenh nay trong deliveredChannels (chi kenh gui that). */
  delivered: number;
  deliveryRate: Rate;
}

export interface SymbolStats extends StageCounts {
  symbol: string;
  total: number;
}

export interface TimeframeStats extends StageCounts {
  timeframe: string;
  total: number;
}

export interface AlertStats {
  total: number;
  byStage: StageCounts;
  cancelRate: Rate;
  confirmRate: Rate;
  byRule: RuleStats[];
  byChannel: ChannelStats[];
  bySymbol: SymbolStats[];
  byTimeframe: TimeframeStats[];
}

/** Ty le phan tram lam tron 1 chu so thap phan; null khi mau so = 0. */
export function rate(numerator: number, denominator: number): Rate {
  if (denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function emptyCounts(): StageCounts {
  return { pre: 0, confirmed: 0, cancelled: 0 };
}

function bump(counts: StageCounts, stage: AlertLogEntry["stage"]): void {
  if (stage === "PRE") counts.pre += 1;
  else if (stage === "CONFIRM") counts.confirmed += 1;
  else counts.cancelled += 1;
}

function byTotalDesc<T extends { total: number }>(a: T, b: T): number {
  return b.total - a.total;
}

function byKeyAsc<T extends { symbol: string } | { timeframe: string }>(
  key: "symbol" | "timeframe",
) {
  return (a: T, b: T): number => {
    const ka = (a as Record<string, string>)[key] ?? "";
    const kb = (b as Record<string, string>)[key] ?? "";
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  };
}

/**
 * Tong hop thong ke tu cac AlertLogEntry da ghi.
 *
 * @param entries Mang entry (thuong lay tu AlertLog.list()).
 * @param rules Bang rule tuy chon: dung de lay ten rule, symbol/timeframe
 *   fallback cho entry cu (truoc GD5, chua denormalize timeframe), va
 *   xac dinh mau so ty le gui theo kenh (rule.channels). Khong co rules
 *   thi deliveryRate = null va ten rule mac dinh la ruleId.
 */
export function computeAlertStats(
  entries: readonly AlertLogEntry[],
  rules?: readonly AlertRule[],
): AlertStats {
  const ruleById = new Map<string, AlertRule>();
  if (rules !== undefined) {
    for (const r of rules) ruleById.set(r.id, r);
  }

  const byStage = emptyCounts();
  const ruleMap = new Map<string, RuleStats>();
  const channelMap = new Map<AlertChannel, ChannelStats>();
  for (const ch of ALERT_CHANNELS) {
    channelMap.set(ch, { channel: ch, attempted: 0, delivered: 0, deliveryRate: null });
  }
  const symbolMap = new Map<string, SymbolStats>();
  const timeframeMap = new Map<string, TimeframeStats>();

  for (const entry of entries) {
    bump(byStage, entry.stage);
    const rule = ruleById.get(entry.ruleId);

    let rs = ruleMap.get(entry.ruleId);
    if (rs === undefined) {
      rs = {
        ruleId: entry.ruleId,
        ruleName: rule?.name ?? entry.ruleId,
        total: 0,
        ...emptyCounts(),
        cancelRate: null,
        confirmRate: null,
      };
      ruleMap.set(entry.ruleId, rs);
    }
    rs.total += 1;
    bump(rs, entry.stage);

    // Ty le gui theo kenh: mau so = rule cau hinh kenh; tu so = kenh
    // co mat trong deliveredChannels (chi kenh gui that, GĐ4).
    if (rule !== undefined) {
      for (const ch of rule.channels) {
        const cs = channelMap.get(ch);
        if (cs === undefined) continue;
        cs.attempted += 1;
        if (entry.deliveredChannels.includes(ch)) cs.delivered += 1;
      }
    }
    // Kenh delivered nhung rule khong cau hinh (rule da xoa / doi):
    // van dem vao delivered de khong mat du lieu, khong dem attempted.
    for (const ch of entry.deliveredChannels) {
      const cs = channelMap.get(ch);
      if (cs === undefined) continue;
      const configured = rule?.channels.includes(ch) ?? false;
      if (!configured) cs.delivered += 1;
    }

    const symbol = entry.symbol ?? rule?.symbol ?? UNKNOWN_GROUP;
    let ss = symbolMap.get(symbol);
    if (ss === undefined) {
      ss = { symbol, total: 0, ...emptyCounts() };
      symbolMap.set(symbol, ss);
    }
    ss.total += 1;
    bump(ss, entry.stage);

    const timeframe = entry.timeframe ?? rule?.timeframe ?? UNKNOWN_GROUP;
    let ts = timeframeMap.get(timeframe);
    if (ts === undefined) {
      ts = { timeframe, total: 0, ...emptyCounts() };
      timeframeMap.set(timeframe, ts);
    }
    ts.total += 1;
    bump(ts, entry.stage);
  }

  const byRule: RuleStats[] = [...ruleMap.values()]
    .map((rs) => ({
      ruleId: rs.ruleId,
      ruleName: rs.ruleName,
      total: rs.total,
      pre: rs.pre,
      confirmed: rs.confirmed,
      cancelled: rs.cancelled,
      cancelRate: rate(rs.cancelled, rs.pre),
      confirmRate: rate(rs.confirmed, rs.pre),
    }))
    .sort((a, b) => byTotalDesc(a, b) || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0));

  const byChannel: ChannelStats[] = ALERT_CHANNELS.map((ch) => {
    const cs = channelMap.get(ch);
    if (cs === undefined) throw new Error(`Kenh khong co trong ban do: ${ch}`);
    return { ...cs, deliveryRate: rate(cs.delivered, cs.attempted) };
  });

  const bySymbol: SymbolStats[] = [...symbolMap.values()].sort(
    (a, b) => byTotalDesc(a, b) || byKeyAsc<SymbolStats>("symbol")(a, b),
  );
  const byTimeframe: TimeframeStats[] = [...timeframeMap.values()].sort(
    (a, b) => byTotalDesc(a, b) || byKeyAsc<TimeframeStats>("timeframe")(a, b),
  );

  return {
    total: entries.length,
    byStage,
    cancelRate: rate(byStage.cancelled, byStage.pre),
    confirmRate: rate(byStage.confirmed, byStage.pre),
    byRule,
    byChannel,
    bySymbol,
    byTimeframe,
  };
}
