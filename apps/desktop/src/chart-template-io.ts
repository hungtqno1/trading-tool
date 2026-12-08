import { getIndicator } from "@goldpulse/indicators";
import type { ActiveIndicator, ChartCellState, LayoutMode } from "./store.js";
import { loadTemplates, storeTemplates, type SavedTemplate } from "./shortcuts.js";

/**
 * FR-11 (GĐ5, nhóm C): xuất / nhập template chart dạng JSON.
 *
 * TÁI DÙNG cơ chế GĐ3 thay vì làm song song (xem ADR-0019):
 * - Kiểu dữ liệu là SavedTemplate của GĐ3 (shortcuts.ts): { name, layout, cells }.
 * - Nơi lưu trong app vẫn là localStorage key goldpulse.templates.v1
 *   qua loadTemplates()/storeTemplates().
 * - File JSON chỉ thêm envelope { kind, version, createdAt } để nhận
 *   diện loại file + versioning khi chia sẻ file giữa các máy.
 * - Nút "Lưu template" (Ctrl+S) của GĐ3 không đổi.
 *
 * Validate lúc nhập (không import một nửa): layout, cell, chỉ báo đều
 * kiểm tra trước khi trả về; defId chỉ báo phải tồn tại trong registry
 * (getIndicator), tham số phải là số/chuỗi, lineWidth 1|2|3.
 *
 * Định dạng file:
 *   {
 *     "kind": "goldpulse.chart-template",
 *     "version": 1,
 *     "name": "Template 14:30",
 *     "createdAt": "2026-11-30T...",   // tùy chọn
 *     "layout": 1 | 2 | 4,
 *     "cells": [ ChartCellState, ... ] // 1..4 cell, id "c1".."c4"
 *   }
 */

export const CHART_TEMPLATE_KIND = "goldpulse.chart-template";
export const CHART_TEMPLATE_VERSION = 1;

const CELL_IDS: readonly string[] = ["c1", "c2", "c3", "c4"];
const CANDLE_TYPES: readonly string[] = ["candles", "heikin-ashi", "line"];

function fail(msg: string): never {
  throw new Error(`Template không hợp lệ: ${msg}`);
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

/** "M<n>" (1–1440 phút) | "H1" | "H4" | "D1". */
function isValidTimeframe(tf: string): boolean {
  if (tf === "H1" || tf === "H4" || tf === "D1") return true;
  const m = /^M(\d+)$/.exec(tf);
  if (!m) return false;
  const n = Number(m[1]);
  return Number.isInteger(n) && n >= 1 && n <= 1440;
}

function validateIndicator(v: unknown, where: string): ActiveIndicator {
  if (!isRecord(v)) fail(`${where} phải là object`);
  const instanceId = reqNonEmptyString(v.instanceId, `${where}.instanceId`);
  const defId = reqNonEmptyString(v.defId, `${where}.defId`);
  if (!getIndicator(defId)) {
    fail(`${where}: không có chỉ báo "${defId}" trong thư viện (đã đổi tên hoặc chưa cài)`);
  }
  if (!isRecord(v.params)) fail(`${where}.params phải là object`);
  const params: Record<string, number | string> = {};
  for (const [k, val] of Object.entries(v.params)) {
    if (typeof val !== "string" && (typeof val !== "number" || !Number.isFinite(val))) {
      fail(`${where}.params.${k} phải là số hoặc chuỗi`);
    }
    params[k] = val;
  }
  const color = reqNonEmptyString(v.color, `${where}.color`);
  if (v.lineWidth !== 1 && v.lineWidth !== 2 && v.lineWidth !== 3) {
    fail(`${where}.lineWidth phải là 1, 2 hoặc 3 (nhận được ${JSON.stringify(v.lineWidth)})`);
  }
  if (typeof v.visible !== "boolean") {
    fail(`${where}.visible phải là boolean`);
  }
  return { instanceId, defId, params, color, lineWidth: v.lineWidth, visible: v.visible };
}

function validateCell(v: unknown, i: number): ChartCellState {
  const where = `cells[${i}]`;
  if (!isRecord(v)) fail(`${where} phải là object`);
  const id = reqNonEmptyString(v.id, `${where}.id`);
  if (!CELL_IDS.includes(id)) {
    fail(`${where}.id phải là một trong: ${CELL_IDS.join(", ")} (nhận được "${id}")`);
  }
  const symbol = reqNonEmptyString(v.symbol, `${where}.symbol`);
  const timeframe = reqNonEmptyString(v.timeframe, `${where}.timeframe`);
  if (!isValidTimeframe(timeframe)) {
    fail(`${where}.timeframe không hợp lệ: "${timeframe}" (dạng M<n> 1–1440, H1, H4 hoặc D1)`);
  }
  if (typeof v.candleType !== "string" || !CANDLE_TYPES.includes(v.candleType)) {
    fail(
      `${where}.candleType phải là một trong: ${CANDLE_TYPES.join(", ")} (nhận được ${JSON.stringify(v.candleType)})`,
    );
  }
  if (!Array.isArray(v.indicators)) fail(`${where}.indicators phải là mảng`);
  const indicators = v.indicators.map((ind, j) =>
    validateIndicator(ind, `${where}.indicators[${j}]`),
  );
  return {
    id,
    symbol,
    timeframe,
    candleType: v.candleType as ChartCellState["candleType"],
    indicators,
    // TPO: overlay la view-model runtime, KHONG luu vao template.
    planOverlay: null,
  };
}

function validateTemplateShape(tpl: unknown): SavedTemplate {
  if (!isRecord(tpl)) fail("template phải là object");
  const name = reqNonEmptyString(tpl.name, "name");
  if (tpl.layout !== 1 && tpl.layout !== 2 && tpl.layout !== 4) {
    fail(`trường "layout" phải là 1, 2 hoặc 4 (nhận được ${JSON.stringify(tpl.layout)})`);
  }
  const layout = tpl.layout as LayoutMode;
  if (!Array.isArray(tpl.cells) || tpl.cells.length === 0 || tpl.cells.length > 4) {
    fail(`trường "cells" phải là mảng 1–4 cell`);
  }
  const cells = tpl.cells.map((c, i) => validateCell(c, i));
  const cellIds = new Set<string>();
  for (const c of cells) {
    if (cellIds.has(c.id)) fail(`trùng id cell "${c.id}"`);
    cellIds.add(c.id);
  }
  const instanceIds = new Set<string>();
  for (const c of cells) {
    for (const ind of c.indicators) {
      if (instanceIds.has(ind.instanceId)) {
        fail(`trùng instanceId chỉ báo "${ind.instanceId}"`);
      }
      instanceIds.add(ind.instanceId);
    }
  }
  return { name, layout, cells };
}

/** Serialize template GĐ3 thành JSON file (có envelope kind/version). */
export function serializeChartTemplate(tpl: SavedTemplate): string {
  const valid = validateTemplateShape(tpl);
  return JSON.stringify(
    {
      kind: CHART_TEMPLATE_KIND,
      version: CHART_TEMPLATE_VERSION,
      name: valid.name,
      createdAt: new Date().toISOString(),
      layout: valid.layout,
      cells: valid.cells,
    },
    null,
    2,
  );
}

/**
 * Parse + validate JSON template. Throw Error tiếng Việt rõ ràng khi:
 * JSON sai cú pháp, sai kind, version không hỗ trợ, thiếu/sai trường,
 * chỉ báo không tồn tại, trùng id. Không trả về template một nửa.
 */
export function parseChartTemplate(text: string): SavedTemplate {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    fail(`file không phải JSON hợp lệ (${detail})`);
  }
  if (!isRecord(parsed)) fail("nội dung file phải là một object JSON");
  if (parsed.kind !== CHART_TEMPLATE_KIND) {
    fail(
      `không phải file template chart GoldPulse (kind phải là "${CHART_TEMPLATE_KIND}", nhận được ${JSON.stringify(parsed.kind)})`,
    );
  }
  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    fail(`trường "version" phải là số nguyên (nhận được ${JSON.stringify(parsed.version)})`);
  }
  if (parsed.version > CHART_TEMPLATE_VERSION) {
    fail(
      `phiên bản template v${parsed.version} chưa được hỗ trợ (app hiện hỗ trợ v${CHART_TEMPLATE_VERSION}) — cập nhật app rồi nhập lại`,
    );
  }
  if (parsed.version < CHART_TEMPLATE_VERSION) {
    fail(
      `phiên bản template v${parsed.version} đã cũ và không còn được hỗ trợ (app hiện dùng v${CHART_TEMPLATE_VERSION})`,
    );
  }
  if (parsed.createdAt !== undefined) {
    if (typeof parsed.createdAt !== "string" || Number.isNaN(Date.parse(parsed.createdAt))) {
      fail(`trường "createdAt" phải là chuỗi ngày giờ ISO 8601 hợp lệ`);
    }
  }
  return validateTemplateShape(parsed);
}

/** Bản không throw của parseChartTemplate — tiện cho UI báo lỗi qua notice. */
export function tryParseChartTemplate(
  text: string,
): { ok: true; template: SavedTemplate } | { ok: false; error: string } {
  try {
    return { ok: true, template: parseChartTemplate(text) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Lưu template vào danh sách GĐ3 (localStorage, upsert theo tên).
 * Tra false khi không ghi được localStorage.
 */
export function upsertSavedTemplate(tpl: SavedTemplate): boolean {
  const all = loadTemplates();
  const idx = all.findIndex((t) => t.name === tpl.name);
  if (idx >= 0) all[idx] = tpl;
  else all.push(tpl);
  return storeTemplates(all);
}

/** Tên file tải về cho template, đã bỏ dấu/ký tự lạ. */
export function chartTemplateFileName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `goldpulse-template-${slug || "template"}.json`;
}
