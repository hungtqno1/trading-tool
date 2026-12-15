import { Fragment, useCallback, useEffect, useState } from "react";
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
import { RiskSettingsSection } from "./RiskSettingsSection.js";
import { Mt5SettingsSection } from "./Mt5Settings.js";
import { saveJsonFile } from "../json-file.js";
import {
  ALL_FEATURES,
  PLAN_LABELS,
  activateLicenseKey,
  activateSignedLicense,
  formatMachineCode,
  featureStatusList,
  type LicenseState,
  type Session,
} from "@goldpulse/licensing";
import {
  clearLicenseState,
  loadLicenseState,
  loadSessionState,
  refreshStoredLicense,
  saveLicenseState,
  saveSessionState,
} from "../licensing/licenseStore.js";
import { getMachineFingerprint } from "../licensing/machineFingerprint.js";
import {
  adminNote,
  formatLicenseSummary,
  formatShortKeyMessage,
  formatVerifyMessage,
} from "../licensing/licenseUi.js";

/**
 * Màn Cài đặt — Giai đoạn 5, nhóm D (FR-20, NFR-08).
 *
 * - Nhập/xem/xóa key cho 7 nhóm (Twelve Data, AllTick,
 *   MarketAux, FRED, goldApi.dev, CoinGecko Demo, Telegram).
 *   V11-3b (D-38): OANDA đã bỏ (drop 01/12/2026, engine không dùng).
 * - V11-3b (spec §3.5): chia 2 mục "Vàng live — bắt buộc (1 key)" /
 *   "Tùy chọn" + link "Lấy key miễn phí ↗" từng nhóm; mở từ
 *   FirstRunModal/StatusBar thì cuộn tới nhóm Twelve Data.
 * - Secret chỉ hiển thị dạng masked (4 ký tự cuối); định danh
 *   (Telegram chatId) hiển thị đủ để đối chiếu.
 * - Nút Lưu báo rõ đã lưu ở đâu (Credential Manager / phiên).
 * - Nút "Kiểm tra kết nối" chỉ gọi mạng khi đã nhập đủ key của nhóm.
 * - Bản web artifact demo: toàn bộ ô nhập bị vô hiệu hóa, không cho
 *   nhập/lưu key thật.
 * - Không phải khuyến nghị đầu tư; GD8 them lenh Paper (gia lap) + RiskGate
 *   + Journal — S3 PR C them lenh Live chi cho tai khoan MT5 demo da mo khoa.
 */
function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

export function SettingsModal() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const { settingsOpen, closeSettings, setNotice } = useAppStore();
  const focusProvider = useAppStore((s) => s.settingsFocusProvider);
  const [status, setStatus] = useState<CredentialStorageStatus | null>(null);
  const [configured, setConfigured] = useState<Partial<Record<CredentialId, boolean>>>({});
  const [masked, setMasked] = useState<Partial<Record<CredentialId, string>>>({});
  const [identifiers, setIdentifiers] = useState<Partial<Record<CredentialId, string>>>({});
  const [inputs, setInputs] = useState<Partial<Record<CredentialId, string>>>({});
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<CredentialId, string>>>({});
  const [saving, setSaving] = useState<CredentialId | null>(null);
  const [checking, setChecking] = useState<string | null>(null);
  const [results, setResults] = useState<Partial<Record<string, ConnectionCheckResult>>>({});
  // Gói & License — LIC-HARD lát 1 (ADR-0058): license đã ký, KHÔNG lưu key thô.
  const [license, setLicense] = useState<LicenseState | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [licenseInput, setLicenseInput] = useState("");
  const [licenseMsg, setLicenseMsg] = useState<string | null>(null);
  const [machineHash, setMachineHash] = useState<string | null>(null);
  const [machineLoading, setMachineLoading] = useState(false);
  const [diagnosticsMsg, setDiagnosticsMsg] = useState<string | null>(null);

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
    setLicense(loadLicenseState());
    setSession(loadSessionState());
    setLicenseMsg(null);
    setLicenseInput("");
    // LIC-HARD lát 1: verify lại license đã lưu + đọc mã máy để kích hoạt.
    setMachineLoading(true);
    void refreshStoredLicense()
      .then((verified) => setLicense(verified))
      .catch(() => undefined);
    void getMachineFingerprint()
      .then((hash) => setMachineHash(hash))
      .catch(() => setMachineHash(null))
      .finally(() => setMachineLoading(false));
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

  // V11-3b (spec §3.1): mở từ FirstRunModal/StatusBar ("Nhập key vàng
  // live") thì cuộn tới nhóm Twelve Data.
  useEffect(() => {
    if (!settingsOpen || focusProvider === null) return;
    document
      .getElementById(`gp-settings-group-${focusProvider}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [settingsOpen, focusProvider]);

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

  // ---- Gói & License (LIC-HARD lát 1, ADR-0058) ----
  async function handleActivateLicense(): Promise<void> {
    const pasted = licenseInput.trim();
    if (pasted === "") {
      setLicenseMsg(t("lic.noLicenseEntered"));
      return;
    }
    // Dán nhầm key ngắn (GP-...) thì báo đúng lý do thay vì lỗi chung:
    // key v1 → "key cũ…", key v2 → "key ngắn chỉ là mã định danh…".
    if (pasted.toUpperCase().startsWith("GP-")) {
      const short = activateLicenseKey(pasted);
      if (!short.ok) setLicenseMsg(formatShortKeyMessage(short, language));
      return;
    }
    const hash = await getMachineFingerprint();
    if (hash === null) {
      setLicenseMsg(t("lic.machineUnreadable"));
      return;
    }
    const result = await activateSignedLicense(pasted, hash, Date.now());
    if (!result.ok) {
      // LIC-HARD i18n (R5 §4A): map mã lỗi verify → key lic.* theo ngôn ngữ.
      setLicenseMsg(formatVerifyMessage(result, language));
      return;
    }
    saveLicenseState(result.license);
    setLicense(result.license);
    setLicenseInput("");
    setLicenseMsg(
      t("lic.activatedPlan").replace("{plan}", PLAN_LABELS[result.license.plan]) +
        formatLicenseSummary(result.license, Date.now(), language),
    );
  }

  async function handleCopyMachineCode(): Promise<void> {
    if (machineHash === null) return;
    try {
      await navigator.clipboard.writeText(machineHash);
      setLicenseMsg(t("lic.machineCopyOk"));
    } catch {
      setLicenseMsg(t("lic.machineCopyFail"));
    }
  }

  function handleDeactivateMachine(): void {
    // Lát 1: chỉ xóa license trên máy này; suất máy được giải phóng khi
    // khách báo người bán xóa trong sổ đăng ký (chưa có máy chủ).
    clearLicenseState();
    const cleared = loadLicenseState();
    setLicense(cleared);
    setLicenseMsg(t("lic.machineDeactivated"));
  }

  function handleToggleAdmin(): void {
    const next: Session = { role: session?.role === "admin" ? "user" : "admin" };
    saveSessionState(next);
    setSession(next);
    setLicenseMsg(
      next.role === "admin"
        ? "Đã bật tài khoản Admin — toàn quyền, không bị giới hạn bởi license."
        : "Đã tắt tài khoản Admin — về tài khoản thường.",
    );
  }

  // Xuat chan doan: chi diagnostic_events (engine khu nhay cam),
  // khong settings/credential/key — dung cau chu R5 14/12.
  async function handleExportDiagnostics(): Promise<void> {
    try {
      const json = getEngine().exportDiagnosticsJson();
      const parsed = JSON.parse(json) as { events?: unknown[] };
      const count = Array.isArray(parsed.events) ? parsed.events.length : 0;
      if (count === 0) {
        setDiagnosticsMsg(t("settings.diagnosticsEmpty"));
        return;
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const filename = `goldpulse-diagnostics-${stamp}.json`;
      const path = await saveJsonFile(filename, json);
      setDiagnosticsMsg(
        t("settings.diagnosticsExported")
          .replace("{count}", String(count))
          .replace("{path}", path),
      );
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      setDiagnosticsMsg(t("settings.diagnosticsExportFailed").replace("{reason}", reason));
    }
  }
  // ---- /Gói & License ----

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
            {CREDENTIAL_GROUPS.map((group, i) => {
              const result = results[group.provider];
              // Tieu de muc "Bat buoc"/"Tuy chon" (V11-3b spec §3.5): hien 1
              // lan truoc nhom dau tien cua moi muc (nhom da sap xep san).
              const prevSection = i > 0 ? CREDENTIAL_GROUPS[i - 1]?.section : undefined;
              const sectionHeader =
                group.section !== prevSection ? (
                  <div key={`section-${group.section}`} className="gp-settings-section-title">
                    <strong>
                      {group.section === "required"
                        ? tx(t, "settings.requiredGroup", "Vàng live — bắt buộc (1 key)")
                        : tx(t, "settings.optionalGroup", "Tùy chọn")}
                    </strong>
                  </div>
                ) : null;
              return (
                <Fragment key={group.provider}>
                  {sectionHeader}
                  <div id={`gp-settings-group-${group.provider}`} className="gp-settings-group">
                    <strong>{group.provider}</strong>
                    {group.registerUrl !== undefined && (
                      <a
                        href={group.registerUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="gp-settings-register-link"
                      >
                        {tx(t, "settings.getFreeKey", "Lấy key miễn phí ↗")}
                      </a>
                    )}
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
                          className={
                            result.ok ? "gp-settings-result--ok" : "gp-settings-result--err"
                          }
                        >
                          {result.ok ? result.detail : result.reason}
                        </span>
                      )}
                    </div>
                  </div>
                </Fragment>
              );
            })}
          </div>
          {/* Goi & License (LIC-HARD lat 1, ADR-0058): license da ky Ed25519 + tai khoan Admin local.
              Key tho KHONG luu ben; Admin la cong tac local cua chu may, chua
              phai he thong dang nhap server. */}
          <div className="gp-modal-section">
            <strong>{t("lic.sectionTitle")}</strong>
            {license !== null && session !== null && (
              <>
                <p className="gp-modal-note">
                  {formatLicenseSummary(license, Date.now(), language)}
                </p>
                <p className="gp-modal-note">{adminNote(session)}</p>
                <div className="gp-settings-row">
                  <span>
                    {machineLoading
                      ? t("lic.readingMachineCode")
                      : machineHash === null
                        ? t("lic.machineUnreadableShort")
                        : `${t("lic.machineCode")}: ${formatMachineCode(machineHash)}`}
                  </span>
                  {machineHash !== null && (
                    <button disabled={demo} onClick={() => void handleCopyMachineCode()}>
                      {t("lic.copyMachineCode")}
                    </button>
                  )}
                </div>
                <p className="gp-modal-note">{t("lic.sendMachineCode")}</p>
                <div className="gp-settings-row">
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t("lic.pasteSignedLicense")}
                    disabled={demo}
                    value={licenseInput}
                    onChange={(e) => setLicenseInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleActivateLicense();
                    }}
                  />
                  <button
                    disabled={demo || licenseInput.trim() === ""}
                    onClick={() => void handleActivateLicense()}
                  >
                    {t("lic.activateLicense")}
                  </button>
                  {license.status !== "none" && (
                    <button disabled={demo} onClick={handleDeactivateMachine}>
                      {t("lic.deactivateMachine")}
                    </button>
                  )}
                </div>
                {licenseMsg !== null && (
                  <span className="gp-settings-result--ok">{licenseMsg}</span>
                )}
                <div className="gp-settings-row">
                  <button disabled={demo} onClick={handleToggleAdmin}>
                    {session.role === "admin"
                      ? "Tắt tài khoản Admin (về User)"
                      : "Bật tài khoản Admin"}
                  </button>
                  {session.role === "admin" && (
                    <span className="gp-settings-result--ok">ADMIN — toàn quyền</span>
                  )}
                </div>
                <p className="gp-modal-note">{t("lic.slice1Note")}</p>
                <div className="gp-settings-group">
                  <strong>Tính năng theo gói</strong>
                  {featureStatusList(ALL_FEATURES, license, session, Date.now()).map((s) => (
                    <div key={s.feature} className="gp-settings-field">
                      <span>
                        {s.allowed ? "[Mở] " : "[Khóa] "}
                        {s.label} — cần gói {PLAN_LABELS[s.requiredPlan]}
                      </span>
                      <span className="gp-settings-hint">{s.reason}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          {/* Rủi ro & Lệnh Paper (GD8, ADR-0033): policy Paper/Live + tài khoản Paper + kill switch. */}
          <RiskSettingsSection />
          {/* MT5 Live (S3 PR C, ADR-0052 §5.3): server/EA, checklist, map symbol, mo khoa live, mode. */}
          <Mt5SettingsSection />
          {/* Cap nhat phan mem (FR-21, GĐ6 nhom B): kiem tra + cai ban moi tu GitHub Releases. */}
          <UpdateSettingsSection />
          <p className="gp-modal-note">
            {tx(t, "disclaimer", "Không phải khuyến nghị đầu tư.")} Chế độ Paper chỉ mô phỏng, không
            đặt lệnh thật. Lệnh Live chỉ gửi tới tài khoản MT5 demo đã mở khóa (S3) — tài khoản tiền
            thật bị chặn cứng.
          </p>
          <div className="gp-modal-section">
            <div className="gp-settings-row">
              <button onClick={handleExportDiagnostics}>{t("settings.diagnosticsExport")}</button>
              {diagnosticsMsg !== null && (
                <span className="gp-settings-result--ok">{diagnosticsMsg}</span>
              )}
            </div>
            <p className="gp-modal-note">{t("settings.diagnosticsHint")}</p>
          </div>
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
          {/* V11-6 §2.2: disclaimer day du + pham vi dung thu noi bo (About/Settings). */}
          <div className="gp-modal-section">
            <strong>{t("disclaimer.aboutTitle")}</strong>
            <p className="gp-disclaimer">{t("disclaimer.full")}</p>
            <p className="gp-modal-note">{t("disclaimer.internalTrial")}</p>
          </div>
        </div>
        <div className="gp-settings-actions">
          <button onClick={closeSettings}>{tx(t, "settings.close", "Đóng")}</button>
        </div>
      </div>
    </div>
  );
}
