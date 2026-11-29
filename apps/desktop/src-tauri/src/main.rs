//! GoldPulse Desktop — vo Tauri 2 (doc muc 5).
//! Rust CHI lam viec cua he dieu hanh (tray, notification, keyring, SQL,
//! updater). Toan bo logic nghiep vu viet bang TypeScript, chay trong Web Worker.
//! Giai doan 0: main toi thieu — tray / notification / keyring se them o
//! Giai doan 4 (thong bao) va Giai doan 6 (updater, dong goi).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("loi khi chay ung dung GoldPulse Desktop");
}
