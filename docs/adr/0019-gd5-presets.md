# ADR-0019 — GĐ5 Presets (FR-11): lưu / xuất / nhập preset quy tắc + template chart bằng JSON

Ngày: 2026-11-30 · Trạng thái: Chấp nhận · Phạm vi: `packages/alerts/src`
(`preset-io.ts`), `apps/desktop/src` (`chart-template-io.ts`,
`rule-presets.ts`, `json-file.ts`, `TopBar.tsx`, `RightPanel.tsx`,
`i18n.ts`, `chrome.css`, `shortcuts.ts` — chỉ export thêm
`storeTemplates`) · Tài liệu thiết kế: FR-11 (§11), mục 7–8

> **Không phải khuyến nghị đầu tư.**

## Bối cảnh

FR-11 yêu cầu preset chiến lược (bộ chỉ báo + quy tắc) lưu, xuất, nhập
bằng file JSON. GĐ4 đã có preset mẫu "Xu hướng + Động lượng"
(`createTrendMomentumRules`, ADR-0012) và kho rule
(`RuleStore.toJSON/fromJSON`), nhưng chỉ lưu trong app qua localStorage,
chưa có định dạng file chia sẻ được. GĐ3 đã có template chart lưu qua
localStorage (`shortcuts.ts`: `SavedTemplate`, key
`goldpulse.templates.v1`, nút Lưu Ctrl+S, menu Template ở TopBar) nhưng
chưa xuất/nhập file.

Nhiệm vụ nhóm C (GĐ5): preset quy tắc + template chart dạng JSON có
xuất/nhập file, không trùng lặp bừa bãi với cơ chế template GĐ3.

## Quyết định

### 1. Gộp hay tách với template GĐ3: TÁI DÙNG, không làm song song

- **Template chart = cùng kiểu dữ liệu GĐ3.** File JSON template chỉ
  là `SavedTemplate` (`{ name, layout, cells }`) cộng envelope
  `{ kind, version, createdAt }` để nhận diện loại file + versioning.
  Nơi lưu trong app vẫn là localStorage key `goldpulse.templates.v1`
  qua `loadTemplates()`/`storeTemplates()` của GĐ3; nút "Lưu template"
  (Ctrl+S) không đổi. Nhập file → `upsertSavedTemplate()` (ghi đè cùng
  tên) rồi `applyTemplate()` như khi bấm tên template trong menu.
- **Preset quy tắc = kiểu mới, lưu riêng.** Preset là "khuôn mẫu" để áp
  dụng/xuất file, khác với rule đang chạy trong store. Lưu localStorage
  key riêng `goldpulse.rule-presets.v1` (`rule-presets.ts`), không lẫn
  với `ALERT_RULES_KEY` (rule đang chạy). Áp dụng preset thêm rule vào
  store qua `addAlertRule()` có sẵn; rule trùng id được cấp id mới
  (`nextAlertRuleId()`) thay vì ghi đè rule đang chạy.
- **Chia code theo ranh giới package:** logic preset quy tắc (thuần,
  chạy Node) nằm ở `packages/alerts/src/preset-io.ts`; logic template
  chart nằm ở `apps/desktop/src/chart-template-io.ts` vì kiểu
  `ChartCellState` thuộc store desktop và validate `defId` cần registry
  chỉ báo (`@goldpulse/indicators`). `packages/*` không import
  React/Tauri. Helper file browser (Blob/input) nằm riêng ở
  `apps/desktop/src/json-file.ts`.

### 2. Định dạng JSON + versioning

Preset quy tắc (`kind: "goldpulse.rule-preset"`, `version: 1`):

```json
{
  "kind": "goldpulse.rule-preset",
  "version": 1,
  "name": "Xu hướng + Động lượng",
  "description": "...",
  "createdAt": "2026-11-30T02:00:00.000Z",
  "rules": [
    {
      "id": "...",
      "name": "...",
      "symbol": "XAUUSD",
      "timeframe": "M9",
      "side": "BUY",
      "logic": "AND",
      "conditions": [{ "left": "ema-cloud.fast", "op": ">", "right": "ema-cloud.slow" }],
      "channels": ["popup"],
      "...": "..."
    }
  ]
}
```

Template chart (`kind: "goldpulse.chart-template"`, `version: 1`):

```json
{
  "kind": "goldpulse.chart-template",
  "version": 1,
  "name": "Template 14:30",
  "createdAt": "2026-11-30T02:00:00.000Z",
  "layout": 2,
  "cells": [
    {
      "id": "c1",
      "symbol": "XAUUSD",
      "timeframe": "M9",
      "candleType": "candles",
      "indicators": [
        {
          "instanceId": "ind-1",
          "defId": "ema-cloud",
          "params": { "fast": 21, "slow": 55 },
          "color": "#2962FF",
          "lineWidth": 2,
          "visible": true
        }
      ]
    }
  ]
}
```

Quy tắc versioning (cả hai loại file):

- `version` phải là số nguyên; thiếu/sai kiểu → lỗi.
- `version` lớn hơn version app hỗ trợ → lỗi "chưa được hỗ trợ —
  cập nhật app rồi nhập lại" (không đoán mò field mới).
- `version` nhỏ hơn → lỗi "đã cũ và không còn được hỗ trợ" (hiện chưa
  có migrator; khi có v2 sẽ quyết định riêng).
- Trường thừa ngoài schema được **bỏ qua** (tương thích xuôi).
- `description`/`createdAt` tùy chọn; `createdAt` thiếu thì điền giờ
  hiện tại, sai định dạng thì lỗi.
- Tên file tải về: `goldpulse-preset-<tên-bỏ-dấu>.json`,
  `goldpulse-template-<tên-bỏ-dấu>.json`.

### 3. Validate lúc nhập: tất cả hoặc không gì cả

- Parse JSON lỗi, sai `kind`, sai `version`, thiếu/sai trường, rule
  không hợp lệ, trùng id rule / trùng id cell / trùng `instanceId` →
  **cả file bị từ chối**, không import một nửa. Mọi lỗi đều là `Error`
  với thông điệp **tiếng Việt** rõ ràng, chỉ rõ vị trí
  (vd. `rules[0] không hợp lệ — conditions[0].op phải là một trong: ...`).
  UI bắt lỗi qua `tryParseRulePreset`/`tryParseChartTemplate` và hiện
  qua notice (toast) — không crash app.
- Rule nhập vào đi qua `validateRule()` có sẵn (GĐ4): điền mặc định
  (`enabled=true`, `leadTimeSec=60`, `stabilitySec=3`,
  `cooldownBars=1`, `projected.withinSec=60`) khi thiếu.
- Template nhập vào kiểm tra thêm: `layout` ∈ {1, 2, 4}; 1–4 cell,
  id ∈ {c1..c4}; khung `M<n>` 1–1440 hoặc H1/H4/D1; `candleType` ∈
  {candles, heikin-ashi, line}; **`defId` chỉ báo phải tồn tại trong
  registry** (`getIndicator`) — file chứa chỉ báo đã đổi tên/bị gỡ sẽ
  bị từ chối với tên defId cụ thể, thay vì áp dụng rồi mới thiếu chỉ báo;
  tham số chỉ là số/chuỗi; `lineWidth` ∈ {1, 2, 3}.
- Preset mẫu "Xu hướng + Động lượng" có sẵn theo mặc định
  (`createDefaultRulePreset(symbol, timeframe)`), theo mã/khung của
  cell đang active, luôn đứng đầu danh sách và export được.
- Danh sách preset đã lưu: mục hỏng bị bỏ qua, giữ các preset còn lại
  (không làm hỏng cả danh sách vì 1 mục).

### 4. Giao diện (nhãn tiếng Việt + i18n tiếng Anh)

- Tab Cảnh báo (RightPanel): mục "Preset chiến lược" — ô nhập tên +
  nút lưu rule hiện tại thành preset, nút nhập preset (.json), danh
  sách preset (mẫu có sẵn + đã lưu) với Áp dụng / Xuất (.json) / Xóa
  (chỉ preset đã lưu).
- Menu Template (TopBar): thêm "Xuất template (.json)" (layout + cell
  hiện tại) và "Nhập template (.json)" (lưu vào danh sách GĐ3 + áp
  dụng ngay).
- Thông điệp lỗi import là tiếng Việt ở cả hai ngôn ngữ (theo yêu cầu
  nhiệm vụ); các nhãn nút/notice khác có đủ vi/en (`preset.*` trong
  `i18n.ts`).

### 5. Không sửa code nhóm khác

- Chỉ sửa tối thiểu: `shortcuts.ts` export thêm `storeTemplates`
  (1 dòng) để `chart-template-io.ts` dùng chung; `store.ts` **không**
  sửa (preset lưu qua module `rule-presets.ts` riêng, áp dụng qua
  `addAlertRule()` có sẵn); không chạm stats, backtest/SLTP,
  Settings, tray.

## Độ lệch so với tài liệu thiết kế

| #   | Tài liệu viết                                                                             | Thực tế trong code                                                                         | Xử lý                                                                                                                                                                                                        |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | FR-11: "Preset chiến lược (bộ chỉ báo + quy tắc)" — một preset gồm cả chỉ báo lẫn quy tắc | Tách thành 2 loại file: preset **quy tắc** và template **chart** (layout + cell + chỉ báo) | Đúng tinh thần FR-11 nhưng tách để tái dùng cơ chế GĐ3; một "chiến lược" đầy đủ = 1 template chart + 1 preset quy tắc, xuất/nhập riêng. Gộp thành 1 file chiến lược duy nhất là việc mở nếu sản phẩm yêu cầu |
| 2   | Preset mẫu dùng key `emaCloud.fast`, zone `orderBlock.buy` (mục 8)                        | Preset mẫu dùng key thật `ema-cloud.fast`, không kèm proximity (kế thừa ADR-0012)          | Giữ nguyên quyết định ADR-0012                                                                                                                                                                               |

## Việc còn mở

- File chiến lược gộp (chỉ báo + quy tắc trong 1 file JSON) nếu sản
  phẩm yêu cầu — xem "Độ lệch" #1.
- Migrator khi có format v2 (hiện v1 từ chối file v0/v2, xem §2).
- Áp dụng preset quy tắc cho mã/khung khác (hiện preset giữ nguyên
  `symbol`/`timeframe` của rule gốc; người dùng đổi sau khi áp dụng).
- Xuất/nhập file trong bản Tauri: hiện dùng Blob + `<input type=file>`
  của webview (chạy được cả Tauri lẫn web artifact); chưa dùng dialog
  file native của Tauri.
- Thông điệp lỗi import hiện chỉ tiếng Việt kể cả khi UI đang tiếng Anh
  (theo yêu cầu nhiệm vụ); nếu cần, tách thông điệp lỗi theo ngôn ngữ
  ở vòng sau.

## Kiểm chứng

- `vitest run packages/alerts/src/preset-io.test.ts
apps/desktop/src/chart-template-io.test.ts
apps/desktop/src/rule-presets.test.ts`: **35/35 pass**
  (preset-io 19, chart-template-io 11, rule-presets 5), ổn định qua 3
  lần chạy liên tiếp. Bao phủ: round-trip giống hệt, JSON sai, sai
  kind, version lạ (v0/v2), thiếu trường, sai kiểu, rule/chỉ báo không
  hợp lệ, trùng id, mục hỏng trong danh sách.
- `tsc --noEmit -p tsconfig.json` (root) và
  `tsc --noEmit -p apps/desktop/tsconfig.json`: sạch, không lỗi.
- TypeScript strict, không `any` trong file nhóm C.
- UI chưa kiểm chứng bằng tay trên app chạy (cần mở desktop/web
  artifact, thử Xuất/Nhập preset + template).
