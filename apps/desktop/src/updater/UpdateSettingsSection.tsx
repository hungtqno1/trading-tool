import { useState } from "react";
import { useT } from "../i18n.js";
import {
  APP_VERSION,
  checkForUpdate,
  discardPendingUpdate,
  installPendingUpdate,
} from "./updater.js";
import { useUpdateStore } from "./updateStore.js";

/**
 * Muc "Cap nhat phan mem" trong man Cai dat — GĐ6, nhom B (FR-21).
 *
 * - Hien phien ban hien tai, nut "Kiem tra cap nhat", trang thai lan
 *   kiem tra gan nhat.
 * - Co ban moi: hien so phien ban + ghi chu phat hanh (neu co), nut
 *   "Cap nhat ngay" (chi chay khi nguoi dung bam) va "De sau".
 * - Dang tai: hien % (khi biet tong dung luong). Cai xong tren
 *   Windows app se thoat de bo cai dat hoan tat roi mo lai ban moi.
 * - Tren web artifact: kiem tra tra `not-tauri` — hien ghi chu la
 *   tinh nang chi co trong ban desktop Windows, khong gia lap.
 * - Khong tu dong tai/cai. Loi kiem tra/cai chi hien thong bao, khong
 *   lam gian doan app. Khong phai khuyen nghi dau tu.
 */

function tx(t: (key: string) => string, key: string, fallback: string): string {
  const v = t(key);
  return v === key ? fallback : v;
}

type Busy = "check" | "install" | null;

export function UpdateSettingsSection() {
  const t = useT();
  const availableUpdate = useUpdateStore((s) => s.availableUpdate);
  const lastCheckedAt = useUpdateStore((s) => s.lastCheckedAt);
  const setAvailableUpdate = useUpdateStore((s) => s.setAvailableUpdate);
  const setLastCheckedAt = useUpdateStore((s) => s.setLastCheckedAt);
  const [busy, setBusy] = useState<Busy>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(
    null,
  );

  async function handleCheck(): Promise<void> {
    setBusy("check");
    setMessage(null);
    try {
      const result = await checkForUpdate();
      setLastCheckedAt(Date.now());
      if (result.status === "available") {
        setAvailableUpdate(result.update);
        setMessage({
          kind: "ok",
          text: `${tx(t, "update.available", "Có bản mới")} v${result.update.version}`,
        });
      } else if (result.status === "up-to-date") {
        setAvailableUpdate(null);
        setMessage({ kind: "ok", text: tx(t, "update.upToDate", "Đã dùng bản mới nhất.") });
      } else if (result.reason === "not-tauri") {
        setMessage({
          kind: "info",
          text: tx(
            t,
            "update.notAvailable",
            "Tự cập nhật chỉ có trong bản desktop Windows (Tauri).",
          ),
        });
      } else {
        setMessage({
          kind: "err",
          text: tx(
            t,
            "update.checkFailed",
            "Không kiểm tra được cập nhật — kiểm tra mạng rồi thử lại.",
          ),
        });
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleInstall(): Promise<void> {
    setBusy("install");
    setProgress(null);
    setMessage(null);
    try {
      const result = await installPendingUpdate((p) => {
        if (p.phase === "progress") setProgress(p.percent);
        if (p.phase === "finished") setProgress(100);
      });
      if (result.ok) {
        setMessage({
          kind: "ok",
          text: tx(t, "update.downloaded", "Đã tải xong — đang cài đặt, app sẽ khởi động lại."),
        });
      } else if (result.reason === "no-pending-update") {
        setMessage({
          kind: "err",
          text: tx(
            t,
            "update.checkFailed",
            "Không kiểm tra được cập nhật — kiểm tra mạng rồi thử lại.",
          ),
        });
      } else {
        setMessage({
          kind: "err",
          text: tx(t, "update.installFailed", "Cập nhật thất bại — thử lại sau."),
        });
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleDismiss(): Promise<void> {
    await discardPendingUpdate();
    setAvailableUpdate(null);
    setMessage(null);
  }

  return (
    <div className="gp-modal-section">
      <strong>{tx(t, "update.title", "Cập nhật phần mềm")}</strong>
      <div className="gp-settings-group">
        <span>
          {tx(t, "update.currentVersion", "Phiên bản hiện tại")}: v{APP_VERSION}
        </span>
        {lastCheckedAt !== null && (
          <span className="gp-settings-hint">
            {tx(t, "update.lastChecked", "Kiểm tra lần cuối")}:{" "}
            {new Date(lastCheckedAt).toLocaleString("vi-VN")}
          </span>
        )}
        {availableUpdate !== null && (
          <div>
            <span>
              {tx(t, "update.available", "Có bản mới")} v{availableUpdate.version}
              {availableUpdate.date !== null ? ` (${availableUpdate.date.slice(0, 10)})` : ""}
            </span>
            {availableUpdate.notes !== null && availableUpdate.notes !== "" && (
              <p className="gp-settings-hint">
                {tx(t, "update.notes", "Ghi chú phát hành")}: {availableUpdate.notes}
              </p>
            )}
          </div>
        )}
        <div className="gp-settings-row">
          <button disabled={busy !== null} onClick={() => void handleCheck()}>
            {busy === "check"
              ? tx(t, "update.checking", "Đang kiểm tra…")
              : tx(t, "update.check", "Kiểm tra cập nhật")}
          </button>
          {availableUpdate !== null && (
            <>
              <button disabled={busy !== null} onClick={() => void handleInstall()}>
                {busy === "install"
                  ? progress !== null
                    ? `${tx(t, "update.downloading", "Đang tải bản cập nhật…")} ${progress}%`
                    : tx(t, "update.downloading", "Đang tải bản cập nhật…")
                  : tx(t, "update.install", "Cập nhật ngay")}
              </button>
              <button disabled={busy !== null} onClick={() => void handleDismiss()}>
                {tx(t, "update.dismiss", "Để sau")}
              </button>
            </>
          )}
        </div>
        {busy === "install" && (
          <span className="gp-settings-hint">
            {tx(t, "update.installNote", "App sẽ thoát để cài đặt bản mới, rồi mở lại.")}
          </span>
        )}
        {message !== null && (
          <span
            className={
              message.kind === "err" ? "gp-settings-result--err" : "gp-settings-result--ok"
            }
          >
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}
