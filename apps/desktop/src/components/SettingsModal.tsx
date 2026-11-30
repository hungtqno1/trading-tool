import { useCallback, useEffect, useState } from "react";
import { useAppStore } from "../store.js";
import { useT } from "../i18n.js";
import { getEngine } from "../engine/engine.js";
import {
  getCredentialStore,
  getCredentialStorageStatus,
  type CredentialStorageStatus,
} from "../credentials/tauriCredentialStore.js";
import type { CredentialId } from "@goldpulse/providers/src/credentials.js";
import {
  CREDENTIAL_FIELD_DEFS,
  CREDENTIAL_GROUPS,
  canCheckConnection,
  clearCheckResultForField,
  fieldDef,
  isEscapeKey,
  maskSecret,
  savedWhereNote,
  storageNote,
  validateFieldValue,
} from "../settings/settingsLogic.js";
import { testProviderConnection, type ConnectionCheckResult } from "../settings/connectionCheck.js";
import { UpdateSettingsSection } from "../updater/UpdateSettingsSection.js";

/**
 * Màn Cài đặt — Giai đoạn 5, nhóm D (FR-20, NFR-08).
 *
 * - Nhập/xem/xóa key cho 8 nhóm (Twelve Data, AllTick, OANDA,
 *   MarketAux, FRED, goldApi.dev, CoinGecko Demo, Telegram).
 * - Secret chỉ hiển thị dạng masked (4 ký tự cuối); định danh
 *   (OANDA accountID, Telegram chatId) hiển thị đủ để đối chiếu.
 * - Nút Lưu báo rõ đã lưu ở đâu (Credential Manager / phiên).
 * - Nút "Kiểm tra kết nối" chỉ gọi mạng khi đã nhập đủ key của nhóm.
 * - Bản web artifact demo: toàn bộ ô nhập bị vô hiệu hóa, không cho
 *   nhập/lưu key thật.
 * - Không phải khuyến nghị đầu tư; v1.0 chỉ phân tích + cảnh báo.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

export function SettingsModal() {
  const t = useT();
  const { settingsOpen, closeSettings, setNotice } = useAppStore();
  const [status, setStatus] = useState<CredentialStorageStatus | null>(null);
  const [configured, setConfigured] = useState<Partial<Record<CredentialId, boolean>>>({});
  const [masked, setMasked] = useState<Partial<Record<CredentialId, string>>>({});
  const [identifiers, setIdentifiers] = useState<Partial<Record<CredentialId, string>>>({});
  const [inputs, setInputs] = useState<Partial<Record<CredentialId, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<CredentialId, string>>>({});
  const [saving, setSaving] = useState<CredentialId | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [results, setResults] = useState<Partial<Record<string, ConnectionCheckResult>>>({});

  const refresh = useCallback(async (): Promise<void> => {
    const store = getCredentialStore();
    const nextConfigured: Partial<Record<CredentialId, boolean>> = {};
    const nextMasked: Partial<Record<CredentialId, string>> = {};
    const nextIdentifiers: Partial<Record<CredentialId, string>> = {};
    for (const def of CREDENTIAL_FIELD_DEFS) {
      const has = await store.has(def.id);
      nextConfigured[def.id] = has;
      if (!has) continue;
      if (def.secret) {
        // Chỉ giữ bản masked trong state — không giữ giá trị đầy đủ.
        nextMasked[def.id] = maskSecret(await store.get(def.id));
      } else {
        nextIdentifiers[def.id] = (await store.get(def.id)) ?? "";
      }
    }
    setConfigured(nextConfigured);
    setMasked(nextMasked);
    setIdentifiers(nextIdentifiers);
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    void (async () => {
      setStatus(await getCredentialStorageStatus());
      await refresh();
    })();
  }, [settingsOpen, refresh]);

  // Hotfix CSP/Settings: phím Esc đóng modal (luôn có cách thoát ngoài nút Đóng).
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isEscapeKey(e.key)) closeSettings();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsOpen, closeSettings]);

  if (!settingsOpen) return null;

  const demo = status?.demo === true;
  // Chưa xác minh xong backend thì khóa ô nhập (mặc định an toàn).
  const disabled = demo || status === null;

  function setInput(id: CredentialId, value: string): void {
    setInputs((prev) => ({ ...prev, [id]: value }));
  }

  async function handleSave(id: CredentialId): Promise<void> {
    const value = inputs[id] ?? "";
    const error = validateFieldValue(id, value);
    if (error !== null) {
      setFieldErrors((prev) => ({ ...prev, [id]: error }));
      return;
    }
    setSaving(id);
    try {
      await getCredentialStore().set(id, value);
      setFieldErrors((prev) => ({ ...prev, [id]: undefined }));
      setInput(id, "");
      // Key đã đổi → kết quả "Kiểm tra kết nối" cũ của nhóm không còn đúng.
      setResults((prev) => clearCheckResultForField(prev, id));
      await refresh();
      const st = status ?? { kind: "session" as const, demo: false, backendVerified: false };
      setNotice(`${fieldDef(id).label}: ${savedWhereNote(st.kind, st.demo)}`);
      if (id === "twelvedata") {
        // Vàng live: báo engine kiểm tra lại key để mở nguồn live.
        try {
          await getEngine().refreshCredentialStatus();
        } catch {
          /* engine chưa tạo (web artifact) — bỏ qua */
        }
      }
    } catch {
      setFieldErrors((prev) => ({ ...prev, [id]: "Không lưu được key — thử lại" }));
    } finally {
      setSaving(null);
    }
  }

  async function handleDelete(id: CredentialId): Promise<void> {
    const label = fieldDef(id).label;
    if (!window.confirm(`${tx(t, "settings.deleteConfirm", "Xóa key này?")} (${label})`)) {
      return;
    }
    await getCredentialStore().delete(id);
    // Key đã xóa → kết quả "Kiểm tra kết nối" cũ của nhóm không còn đúng.
    setResults((prev) => clearCheckResultForField(prev, id));
    await refresh();
    setNotice(`Đã xóa ${label}`);
    if (id === "twelvedata") {
      try {
        await getEngine().refreshCredentialStatus();
      } catch {
        /* engine chưa tạo — bỏ qua */
      }
    }
  }

  async function handleCheck(provider: string): Promise<void> {
    const gate = canCheckConnection(provider, configured);
    if (!gate.ok) {
      setResults((prev) => ({ ...prev, [provider]: { ok: false, reason: gate.reason } }));
      return;
    }
    setChecking(provider);
    try {
      const result = await testProviderConnection(provider, getCredentialStore());
      setResults((prev) => ({ ...prev, [provider]: result }));
    } finally {
      setChecking(null);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={tx(t, "settings.screenTitle", "Cài đặt")}
      onClick={(e) => {
        // Hotfix CSP/Settings: bấm ra ngoài backdrop đóng modal.
        if (e.target === e.currentTarget) closeSettings();
      }}
    >
      <div className="modal gp-settings-modal">
        <div className="gp-settings-head">
          <h2>{tx(t, "settings.screenTitle", "Cài đặt")}</h2>
          <button
            type="button"
            className="gp-settings-close"
            aria-label={tx(t, "settings.close", "Đóng")}
            onClick={closeSettings}
          >
            ×
          </button>
        </div>
        <div className="gp-settings-body">
          {status && (
            <div
              className={
                demo
                  ? "gp-settings-banner gp-settings-banner--demo"
                  : status.kind === "credential-manager"
                    ? "gp-settings-banner gp-settings-banner--ok"
                    : "gp-settings-banner gp-settings-banner--session"
              }
            >
              {storageNote(status.kind, status.demo)}
            </div>
          )}
          <div className="gp-modal-section">
            <strong>{tx(t, "settings.apiKeys", "API key — nguồn dữ liệu & Telegram")}</strong>
            {CREDENTIAL_GROUPS.map((group) => {
              const result = results[group.provider];
              return (
                <div key={group.provider} className="gp-settings-group">
                  <strong>{group.provider}</strong>
                  {group.fieldIds.map((id) => {
                    const def = fieldDef(id);
                    const isConfigured = configured[id] === true;
                    return (
                      <div key={id} className="gp-settings-field">
                        <label htmlFor={`gp-settings-${id}`}>{def.label}</label>
                        <span className="gp-settings-hint">{def.hint}</span>
                        <span className="gp-settings-masked">
                          {isConfigured
                            ? def.secret
                              ? `${masked[id] ?? "••••"} — ${tx(t, "settings.configured", "Đã lưu")}`
                              : `${identifiers[id] ?? ""} — ${tx(t, "settings.configured", "Đã lưu")}`
                            : tx(t, "settings.notConfigured", "Chưa nhập")}
                        </span>
                        <div className="gp-settings-row">
                          <input
                            id={`gp-settings-${id}`}
                            type={def.secret ? "password" : "text"}
                            autoComplete="off"
                            spellCheck={false}
                            placeholder={def.placeholder}
                            disabled={disabled || saving === id}
                            value={inputs[id] ?? ""}
                            onChange={(e) => setInput(id, e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") void handleSave(id);
                            }}
                          />
                          <button
                            disabled={disabled || saving === id}
                            onClick={() => void handleSave(id)}
                          >
                            {tx(t, "settings.save", "Lưu")}
                          </button>
                          {isConfigured && (
                            <button disabled={disabled} onClick={() => void handleDelete(id)}>
                              {tx(t, "settings.delete", "Xóa")}
                            </button>
                          )}
                        </div>
                        {fieldErrors[id] && (
                          <span className="gp-settings-result--err">{fieldErrors[id]}</span>
                        )}
                      </div>
                    );
                  })}
                  <div className="gp-settings-row">
                    <button
                      disabled={disabled || checking !== null}
                      onClick={() => void handleCheck(group.provider)}
                    >
                      {checking === group.provider
                        ? tx(t, "settings.checking", "Đang kiểm tra…")
                        : tx(t, "settings.testConnection", "Kiểm tra kết nối")}
                    </button>
                    {result && (
                      <span
                        className={result.ok ? "gp-settings-result--ok" : "gp-settings-result--err"}
                      >
                        {result.ok ? result.detail : result.reason}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {/* Cap nhat phan mem (FR-21, GĐ6 nhom B): kiem tra + cai ban moi tu GitHub Releases. */}
          <UpdateSettingsSection />
          <p className="gp-modal-note">
            {tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")} v1.0 chỉ phân tích + cảnh báo,
            không đặt lệnh thật.
          </p>
          <div className="gp-modal-section">
            <strong>{tx(t, "settings.helpTitle", "Trợ giúp — Hướng dẫn sử dụng")}</strong>
            <p className="gp-modal-note">
              {tx(
                t,
                "settings.helpText",
                "Hướng dẫn đầy đủ (cài đặt, nhập key, cảnh báo, backtest, xử lý sự cố) nằm trong mã nguồn dự án:",
              )}
            </p>
            <p className="gp-modal-note">
              <code>docs/huong-dan-su-dung.md</code>
              {` · `}
              <code>docs/user-guide.md</code>
            </p>
          </div>
        </div>
        <div className="gp-settings-actions">
          <button onClick={closeSettings}>{tx(t, "settings.close", "Đóng")}</button>
        </div>
      </div>
    </div>
  );
}
