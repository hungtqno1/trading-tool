import { useState } from "react";
import { isValidContractSpec, presetContractSpec, type ContractSpec } from "@goldpulse/core";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";

/**
 * Form "Thông số hợp đồng" (V11-4b §8.1, ADR-0049).
 *
 * Mo tu nut "Nhập thông số" o Trade Plan (SPEC_MISSING) hoac muc
 * contract-spec cua Decision Panel. Mot form cho 1 ma dang xem.
 *
 * - Nut "Dùng thông số mẫu" dien preset D-60 (XAUUSD/XAGUSD; source
 *   "preset", verifiedByUser = false) — khong co preset cho BTC/ETH
 *   (O-V11-4b-1: crypto nhap tay qua form).
 * - Checkbox "Tôi đã đối chiếu với broker" = verifiedByUser. Spec
 *   chi dung de tinh size khi da xac nhan + con han 7 ngay
 *   (isSpecConfirmedForSizing).
 * - Validate truoc khi luu (so duong, lot_step > 0, min <= max,
 *   currency 3 ky tu); khong hop le thi khong luu.
 * - Luu qua engine.saveContractSpec (ghi store ben + dua vao Hub);
 *   Trade Plan tinh lai size o lan Decision chay ke tiep.
 */

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

interface FieldState {
  brokerSymbol: string;
  contractSize: string;
  tickSize: string;
  tickValue: string;
  quoteCurrency: string;
  accountCurrency: string;
  volumeMin: string;
  volumeStep: string;
  volumeMax: string;
}

function fieldsOf(spec: ContractSpec | null): FieldState {
  return {
    brokerSymbol: spec?.brokerSymbol ?? "",
    contractSize: spec !== null ? String(spec.contractSize) : "",
    tickSize: spec !== null ? String(spec.tickSize) : "",
    tickValue: spec !== null ? String(spec.tickValue) : "",
    quoteCurrency: spec?.quoteCurrency ?? "USD",
    accountCurrency: spec?.accountCurrency ?? "USD",
    volumeMin: spec !== null ? String(spec.volumeMin) : "",
    volumeStep: spec !== null ? String(spec.volumeStep) : "",
    volumeMax: spec !== null ? String(spec.volumeMax) : "",
  };
}

function parsePositive(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function ContractSpecForm({ symbol, onClose }: { symbol: string; onClose: () => void }) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const [initial] = useState<ContractSpec | null>(() => getEngine().hub.contractSpec(symbol));
  const [fields, setFields] = useState<FieldState>(() => fieldsOf(initial));
  const [source, setSource] = useState<ContractSpec["source"]>(initial?.source ?? "manual");
  const [verified, setVerified] = useState(initial?.verifiedByUser ?? false);
  const [errors, setErrors] = useState<Partial<Record<keyof FieldState, string>>>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  const preset = presetContractSpec(symbol, Date.now());

  function setField(key: keyof FieldState, value: string): void {
    setFields((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function applyPreset(): void {
    if (preset === null) return;
    setFields(fieldsOf(preset));
    setSource("preset");
    setVerified(false);
    setErrors({});
  }

  function handleSave(): void {
    const nextErrors: Partial<Record<keyof FieldState, string>> = {};
    const invalid = tx(
      t,
      "contract.form.invalid",
      "Thông số chưa hợp lệ — kiểm tra lại các trường.",
    );
    if (fields.brokerSymbol.trim() === "") nextErrors.brokerSymbol = invalid;
    const contractSize = parsePositive(fields.contractSize);
    if (contractSize === null) nextErrors.contractSize = invalid;
    const tickSize = parsePositive(fields.tickSize);
    if (tickSize === null) nextErrors.tickSize = invalid;
    const tickValue = parsePositive(fields.tickValue);
    if (tickValue === null) nextErrors.tickValue = invalid;
    const volumeMin = parsePositive(fields.volumeMin);
    if (volumeMin === null) nextErrors.volumeMin = invalid;
    const volumeStep = parsePositive(fields.volumeStep);
    if (volumeStep === null) nextErrors.volumeStep = invalid;
    const volumeMax = parsePositive(fields.volumeMax);
    if (volumeMax === null) nextErrors.volumeMax = invalid;
    if (volumeMin !== null && volumeMax !== null && volumeMin > volumeMax) {
      nextErrors.volumeMin = invalid;
      nextErrors.volumeMax = invalid;
    }
    const currencyOk = (v: string): boolean => /^[A-Za-z]{3}$/.test(v.trim());
    if (!currencyOk(fields.quoteCurrency)) nextErrors.quoteCurrency = invalid;
    if (!currencyOk(fields.accountCurrency)) nextErrors.accountCurrency = invalid;

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setSaveError(null);
      return;
    }

    const spec: ContractSpec = {
      symbol,
      brokerSymbol: fields.brokerSymbol.trim(),
      tickSize: tickSize as number,
      tickValue: tickValue as number,
      contractSize: contractSize as number,
      volumeMin: volumeMin as number,
      volumeMax: volumeMax as number,
      volumeStep: volumeStep as number,
      quoteCurrency: fields.quoteCurrency.trim().toUpperCase(),
      accountCurrency: fields.accountCurrency.trim().toUpperCase(),
      source,
      verifiedByUser: verified,
      fetchedAt: Date.now(),
    };
    if (!isValidContractSpec(spec)) {
      setSaveError(invalid);
      return;
    }
    try {
      getEngine().saveContractSpec(spec);
    } catch {
      setSaveError(invalid);
      return;
    }
    onClose();
  }

  const confirmedWhen =
    initial !== null && initial.verifiedByUser
      ? new Intl.DateTimeFormat(language === "vi" ? "vi-VN" : "en-US", {
          timeZone: "Asia/Ho_Chi_Minh",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(initial.fetchedAt))
      : null;

  const field = (
    key: keyof FieldState,
    labelKey: string,
    fallback: string,
    opts?: { type?: string; step?: string; maxLength?: number; upper?: boolean },
  ): React.ReactNode => (
    <label className="gp-alert-field">
      <span>{tx(t, labelKey, fallback)}</span>
      <input
        type={opts?.type ?? "number"}
        step={opts?.step ?? "any"}
        min={opts?.type === "number" ? "0" : undefined}
        maxLength={opts?.maxLength}
        value={fields[key]}
        onChange={(e) => setField(key, opts?.upper ? e.target.value.toUpperCase() : e.target.value)}
      />
      {errors[key] !== undefined && <span className="gp-alert-error">{errors[key]}</span>}
    </label>
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tx(t, "contract.form.title", "Thông số hợp đồng")}
    >
      <div className="modal gp-alert-dialog">
        <h2>{tx(t, "contract.form.title", "Thông số hợp đồng")}</h2>
        <p>
          Mã: <strong>{symbol}</strong>
        </p>
        {source === "preset" && !verified && (
          <p className="gp-modal-note">
            {tx(
              t,
              "contract.form.presetNote",
              "Thông số mẫu — phải đối chiếu với broker. Chưa được xác nhận — khối lượng chưa hiển thị chính xác cho tới khi bạn xác nhận.",
            )}
          </p>
        )}
        {confirmedWhen !== null && initial !== null && (
          <p className="gp-modal-note">
            {tx(
              t,
              "contract.form.confirmedNote",
              "Đã xác nhận theo broker {broker} — cập nhật {when}.",
            )
              .replace("{broker}", initial.brokerSymbol)
              .replace("{when}", confirmedWhen)}
          </p>
        )}
        <div className="gp-alert-section">
          {field("brokerSymbol", "contract.form.brokerLabel", "Tên broker", {
            type: "text",
          })}
          {field("contractSize", "contract.form.contractSize", "Contract size")}
          {field("tickSize", "contract.form.tickSize", "Tick size")}
          {field("tickValue", "contract.form.tickValue", "Tick value (USD/lot)")}
          {field("quoteCurrency", "contract.form.quoteCurrency", "Đồng tiền báo giá", {
            type: "text",
            maxLength: 3,
            upper: true,
          })}
          {field("accountCurrency", "contract.form.accountCurrency", "Đồng tiền tài khoản", {
            type: "text",
            maxLength: 3,
            upper: true,
          })}
          {field("volumeMin", "contract.form.minLot", "Lot tối thiểu")}
          {field("volumeStep", "contract.form.lotStep", "Bước lot")}
          {field("volumeMax", "contract.form.maxLot", "Lot tối đa")}
        </div>
        <label className="gp-alert-field">
          <span>
            <input
              type="checkbox"
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />{" "}
            {tx(t, "contract.form.confirmBroker", "Tôi đã đối chiếu với broker")}
          </span>
        </label>
        <div className="gp-alert-row">
          <button
            type="button"

            disabled={preset === null}
            onClick={applyPreset}
            title={
              preset === null
                ? tx(t, "contract.form.noPreset", "Không có thông số mẫu cho mã này — nhập tay")
                : undefined
            }
          >
            {tx(t, "contract.form.usePreset", "Dùng thông số mẫu")}
          </button>
          <button type="button" onClick={handleSave}>
            {tx(t, "contract.form.save", "Lưu")}
          </button>
          <button type="button" onClick={onClose}>
            {tx(t, "contract.form.cancel", "Hủy")}
          </button>
        </div>
        {saveError !== null && <p className="gp-alert-error">{saveError}</p>}
      </div>
    </div>
  );
}
