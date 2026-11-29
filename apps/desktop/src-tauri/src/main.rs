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
//! Auto-update thuoc Giai doan 6 (§11), khong lam o GĐ4.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::TrayIconBuilder,
    Manager, WindowEvent,
};

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // Menu tray: Hien thi/An, so canh bao dang chay (so luc mo app —
            // frontend chua co @tauri-apps/api de cap nhat so nay khi dang
            // chay, xem ADR-0015), Thoat.
            let show_hide = MenuItemBuilder::new("Hiển thị / Ẩn").id("show-hide").build(app)?;
            let alert_count = MenuItemBuilder::new("Cảnh báo đang chạy: 0")
                .id("alert-count")
                .build(app)?;
            let quit = MenuItemBuilder::new("Thoát").id("quit").build(app)?;
            let menu = MenuBuilder::new(app)
                .items(&[&show_hide, &alert_count, &quit])
                .build()?;
            let _tray = TrayIconBuilder::new()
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
