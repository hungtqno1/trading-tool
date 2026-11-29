//! GoldPulse Desktop — vo Tauri 2 (doc muc 5).
//! Rust CHI lam viec cua he dieu hanh (tray, notification, keyring, SQL,
//! updater). Toan bo logic nghiep vu viet bang TypeScript, chay trong Web Worker.
//! Giai doan 4 (nhom D): them system tray bang Tauri 2 core (can bat
//! feature "tray-icon" trong Cargo.toml — module tauri::tray bi gate
//! sau feature nay). Dong cua so thi an xuong tray thay vi thoat (chi khi chay
//! Tauri that). Windows toast THAT (tich hop GD4): plugin
//! tauri-plugin-notification da dang ky `.plugin(...)` + quyen
//! `notification:default` trong capabilities/default.json; frontend goi
//! qua @tauri-apps/plugin-notification. Rust chua bien dich tren VM nay
//! (khong co cargo) — CI Windows kiem chung, xem ADR-0016.
//! Giai doan 5 (nhom D): lenh credential_* luu key vao Windows Credential
//! Manager (DPAPI) qua crate `keyring` 3.x (NFR-08, FR-20, ADR-0020) +
//! lenh set_tray_alert_count cap nhat so canh bao tren menu tray theo
//! thoi gian thuc (sua ton dong GD4, ADR-0015 muc 5).
//! Auto-update thuoc Giai doan 6 (§11), khong lam o GĐ4/GĐ5.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use keyring::{Entry, Error as KeyringError};
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::TrayIconBuilder,
    AppHandle, Manager, WindowEvent,
};

/// Service name trong Windows Credential Manager — phai khop
/// CREDENTIAL_SERVICE_NAME o packages/providers/src/credentials.ts.
const CREDENTIAL_SERVICE: &str = "GoldPulse Desktop";

/// Chi 10 id nay duoc luu (khop CREDENTIAL_IDS o
/// packages/providers/src/credentials.ts); id la bi tu choi.
const CREDENTIAL_IDS: [&str; 10] = [
    "twelvedata",
    "alltick",
    "oanda",
    "oanda-account",
    "marketaux",
    "fred",
    "goldapi",
    "coingecko",
    "telegram-bot-token",
    "telegram-chat-id",
];

/// Id tray — frontend goi set_tray_alert_count tim tray theo id nay.
const TRAY_ID: &str = "main-tray";

fn credential_entry(id: &str) -> Result<Entry, String> {
    if !CREDENTIAL_IDS.contains(&id) {
        return Err("unknown credential id".to_string());
    }
    Entry::new(CREDENTIAL_SERVICE, id).map_err(|_| "credential store unavailable".to_string())
}

/// Cho frontend biet backend luu tru ben la Credential Manager.
/// Loi tra ve KHONG bao gio kem gia tri key.
#[tauri::command]
fn credential_backend() -> &'static str {
    "credential-manager"
}

/// Doc 1 key; tra None khi chua co (khong phai loi).
#[tauri::command]
fn credential_get(id: String) -> Result<Option<String>, String> {
    let entry = credential_entry(&id)?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(_) => Err("credential read failed".to_string()),
    }
}

/// Ghi 1 key (tao moi hoac ghi de). Frontend da validate; Rust kiem tra lai.
#[tauri::command]
fn credential_set(id: String, value: String) -> Result<(), String> {
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 {
        return Err("invalid credential value".to_string());
    }
    let entry = credential_entry(&id)?;
    entry
        .set_password(trimmed)
        .map_err(|_| "credential write failed".to_string())
}

/// Xoa 1 key; chua co thi coi nhu xong (khong bao loi).
#[tauri::command]
fn credential_delete(id: String) -> Result<(), String> {
    let entry = credential_entry(&id)?;
    match entry.delete_credential() {
        Ok(()) => Ok(()),
        Err(KeyringError::NoEntry) => Ok(()),
        Err(_) => Err("credential delete failed".to_string()),
    }
}

/// Chi kiem tra co key khong (man Cai dat / FirstRun dung de liet ke
/// key thieu ma khong can keo gia tri ve bo nho frontend).
#[tauri::command]
fn credential_has(id: String) -> Result<bool, String> {
    let entry = credential_entry(&id)?;
    match entry.get_password() {
        Ok(_) => Ok(true),
        Err(KeyringError::NoEntry) => Ok(false),
        Err(_) => Err("credential read failed".to_string()),
    }
}

/// Dung menu tray moi voi so canh bao dang chay hien tai (GD5, nhom D).
/// Handler on_menu_event gan tren TrayIcon nen van nhan su kien theo id
/// sau khi doi menu. Khong co tray (vd. chay headless) thi no-op.
#[tauri::command]
fn set_tray_alert_count(app: AppHandle, count: u32) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    let show_hide = MenuItemBuilder::new("Hiển thị / Ẩn")
        .id("show-hide")
        .build(&app)
        .map_err(|_| "tray menu build failed".to_string())?;
    let alert_count = MenuItemBuilder::new(format!("Cảnh báo đang chạy: {count}"))
        .id("alert-count")
        .build(&app)
        .map_err(|_| "tray menu build failed".to_string())?;
    let quit = MenuItemBuilder::new("Thoát")
        .id("quit")
        .build(&app)
        .map_err(|_| "tray menu build failed".to_string())?;
    let menu = MenuBuilder::new(&app)
        .items(&[&show_hide, &alert_count, &quit])
        .build()
        .map_err(|_| "tray menu build failed".to_string())?;
    tray.set_menu(Some(menu))
        .map_err(|_| "tray menu update failed".to_string())?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            credential_backend,
            credential_get,
            credential_set,
            credential_delete,
            credential_has,
            set_tray_alert_count
        ])
        .setup(|app| {
            // Menu tray: Hien thi/An, so canh bao dang chay, Thoat.
            // So nay duoc cap nhat theo thoi gian thuc qua lenh
            // set_tray_alert_count (frontend goi moi khi so doi) — GD5.
            let show_hide = MenuItemBuilder::new("Hiển thị / Ẩn").id("show-hide").build(app)?;
            let alert_count = MenuItemBuilder::new("Cảnh báo đang chạy: 0")
                .id("alert-count")
                .build(app)?;
            let quit = MenuItemBuilder::new("Thoát").id("quit").build(app)?;
            let menu = MenuBuilder::new(app)
                .items(&[&show_hide, &alert_count, &quit])
                .build()?;
            let _tray = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("GoldPulse Desktop")
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show-hide" => {
                        if let Some(window) = app.get_webview_window("main") {
                            if window.is_visible().unwrap_or(true) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Dong cua so thi an xuong tray thay vi thoat (chi Tauri that).
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("loi khi chay ung dung GoldPulse Desktop");
}
