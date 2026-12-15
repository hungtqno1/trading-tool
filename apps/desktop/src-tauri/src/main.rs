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
//! Giai doan 6 (nhom B): tu cap nhat qua GitHub Releases (FR-21,
//! ADR-0023) — plugin `tauri_plugin_updater` dang ky o main(), cau hinh
//! endpoint + pubkey trong tauri.conf.json (plugins.updater). Pubkey
//! that CHUA CO (placeholder) — updater chua chay end-to-end cho toi
//! khi nguoi dung tao khoa + co release that da ky (xem
//! docs/release-flow.md). Rust chua bien dich tren VM nay (khong co
//! cargo) — CI Windows kiem chung.
//! Giai doan 6 (nhom C): lenh db_read/db_write doc/ghi file SQLite
//! goldpulse.db (doc muc 10, ADR-0024). Frontend KHONG tu ghi file:
//! sql.js giu DB trong bo nho, export toan bo anh DB roi gui qua
//! db_write; Rust chi doc/ghi bytes, khong hieu SQL. Rust chua bien
//! dich tren VM nay (khong co cargo) — CI Windows kiem chung, xem
//! ADR-0016.
//! HOTFIX #2 (CORS — ADR-0031): lenh http_fetch goi HTTP tu phia Rust
//! (reqwest) de vuot CORS cua AllTick/FRED — webview chan fetch toi
//! 2 host nay vi thieu Access-Control-Allow-Origin. Chi 16 host trong
//! CSP connect-src duoc phep, timeout 10s, khong log URL/key.
//! Lat tray (ADR-0051): plugin single-instance (lan mo thu 2 focus cua
//! so dang chay thay vi khoi dong tien trinh moi — moi tien trinh tao
//! 1 tray icon rieng) + set icon tray ro rang (truoc day builder khong
//! goi .icon() nen Shell_NotifyIcon dang ky slot khong co anh — o trang
//! trong popup hidden bar; xem ADR-0051). Rust chua bien dich tren VM
//! nay (khong co cargo) — CI Windows kiem chung, xem ADR-0016.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// S3 (ADR-0052 §1): Rust TCP server noi EA MT5 local (127.0.0.1:17342).
mod mt5_server;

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

/// LIC-HARD lat 1 (ADR-0058, D-LIC-04, O-LIC-4): fingerprint may — SHA-256
/// cua MachineGuid (HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid).
/// Dinh danh tho KHONG BAO GIO roi khoi Rust — chi hash (hex) duoc tra ve.
/// Chon MachineGuid thay vi UUID phan cung (SMBIOS/WMI): on dinh qua cai
/// lai app + cap nhat Windows; chi doi khi cai lai HDH/sysprep hoac doi
/// phan cung; doc duoc bang user thuong, khong can WMI/COM.
/// Doc that bai -> Err (fail-closed: frontend bao loi thay vi dung
/// fingerprint ao doi moi lan mo app).
#[tauri::command]
fn machine_fingerprint() -> Result<String, String> {
    use sha2::{Digest, Sha256};
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;
    let guid = RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey("SOFTWARE\\Microsoft\\Cryptography")
        .and_then(|key| key.get_value::<String, _>("MachineGuid"))
        .map_err(|_| "machine id unavailable".to_string())?;
    let guid = guid.trim();
    if guid.is_empty() {
        return Err("machine id unavailable".to_string());
    }
    let mut hasher = Sha256::new();
    hasher.update(guid.as_bytes());
    let hash = hasher.finalize();
    let hex: String = hash.iter().map(|b| format!("{b:02x}")).collect();
    Ok(hex)
}

/// Dung menu tray moi voi so canh bao dang chay hien tai (GD5, nhom D).
/// Handler on_menu_event gan tren TrayIcon nen van nhan su kien theo id
/// sau khi doi menu. Khong co tray (vd. chay headless) thi no-op.
#[tauri::command]
fn set_tray_alert_count(app: AppHandle, count: u32, lang: Option<String>) -> Result<(), String> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    // Bug 2 (v0.2.1): menu tray song ngu theo ngon ngu app; mac dinh
    // tieng Viet khi frontend cu khong truyen lang. Menu luc khoi dong
    // (setup) van tieng Viet, dong bo lan dau sau khi mo app se dich lai.
    let en = lang.as_deref() == Some("en");
    let show_hide = MenuItemBuilder::new(if en { "Show / Hide" } else { "Hiển thị / Ẩn" })
        .id("show-hide")
        .build(&app)
        .map_err(|_| "tray menu build failed".to_string())?;
    let alert_count = MenuItemBuilder::new(if en {
        format!("Running alerts: {count}")
    } else {
        format!("Cảnh báo đang chạy: {count}")
    })
    .id("alert-count")
    .build(&app)
    .map_err(|_| "tray menu build failed".to_string())?;
    let quit = MenuItemBuilder::new(if en { "Quit" } else { "Thoát" })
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

/// Duong dan file SQLite ben (doc muc 10): %APPDATA%\GoldPulse\goldpulse.db.
/// Dung bien APPDATA de khop dung doc — khong dung app_data_dir()
/// (no tra %APPDATA%\<identifier> = com.goldpulse.desktop). Khong co
/// APPDATA (ngoai Windows) thi dung app_data_dir() cua Tauri.
fn db_path(app: &AppHandle) -> std::path::PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return std::path::PathBuf::from(appdata)
            .join("GoldPulse")
            .join("goldpulse.db");
    }
    app.path()
        .app_data_dir()
        .unwrap_or_default()
        .join("goldpulse.db")
}

/// Doc toan bo file goldpulse.db; tra None khi chua co file (lan chay dau).
/// Loi tra ve KHONG bao gom noi dung file.
#[tauri::command]
fn db_read(app: AppHandle) -> Result<Option<Vec<u8>>, String> {
    let path = db_path(&app);
    match std::fs::read(&path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err("db read failed".to_string()),
    }
}

/// Ghi de toan bo file goldpulse.db bang anh DB frontend gui len.
/// Tao thu muc cha neu chua co. Frontend goi debounce + flush luc dong
/// app (apps/desktop/src/engine/sqlite-store.ts) de han che ghi file lon.
#[tauri::command]
fn db_write(app: AppHandle, bytes: Vec<u8>) -> Result<(), String> {
    let path = db_path(&app);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "db write failed".to_string())?;
    }
    std::fs::write(&path, bytes).map_err(|_| "db write failed".to_string())
}

// ---------------------------------------------------------------------------
// HOTFIX #2 — http_fetch: goi HTTP tu phia Rust de vuot CORS (ADR-0031).
//
// AllTick (quote.alltick.co) va FRED (api.stlouisfed.org) KHONG tra
// header Access-Control-Allow-Origin nen WebView2 chan moi fetch tu
// frontend toi 2 host nay (da kiem chung bang curl co Origin);
// MarketAux + Binance vision CO ACAO:* nen fetch trinh duyet van
// duoc. Frontend (connectionCheck.ts) route "Kiem tra ket noi" qua
// lenh nay khi chay trong Tauri that, giu fetch trinh duyet lam
// fallback cho ban web demo.
// ---------------------------------------------------------------------------

/// Host duoc phep — phai khop 16 host trong CSP connect-src
/// (tauri.conf.json co 17 origin vi quote.alltick.co co ca https
/// + wss) va TAURI_HTTP_ALLOWED_HOSTS o
/// apps/desktop/src/settings/tauriHttp.ts. Them host moi phai sua ca
/// ba cho; test csp.test.ts + tauriHttp.test.ts bat lech.
const HTTP_FETCH_ALLOWED_HOSTS: [&str; 17] = [
    "api.twelvedata.com",
    "ws.twelvedata.com",
    "quote.alltick.co",
    "api-fxpractice.oanda.com",
    "stream-fxpractice.oanda.com",
    "api-fxtrade.oanda.com",
    "stream-fxtrade.oanda.com",
    "api.marketaux.com",
    "api.stlouisfed.org",
    "goldapi.dev",
    "api.coingecko.com",
    "api.telegram.org",
    "data-api.binance.vision",
    "data-stream.binance.vision",
    "fapi.binance.com",
    "api.frankfurter.dev",
    "api.fxmacrodata.com",
];

/// Timeout 1 lan goi (khop DEFAULT_TIMEOUT_MS o connectionCheck.ts).
const HTTP_FETCH_TIMEOUT_SECS: u64 = 10;

/// Gioi han body tra ve — cac lan kiem tra ket noi tra JSON nho;
/// vuot qua thi coi nhu loi (khong dua MB vao bo nho webview).
const HTTP_FETCH_MAX_BODY_BYTES: usize = 1_048_576;

/// Chi GET/POST — cac provider chi dung 2 method nay.
fn http_fetch_allowed_method(method: &str) -> bool {
    method.eq_ignore_ascii_case("get") || method.eq_ignore_ascii_case("post")
}

/// Kiem tra URL truoc khi goi mang: chi https, khong userinfo, khong
/// port la, host nam trong allowlist. Loi tra ve KHONG bao gom URL
/// (URL co the chua key).
fn http_fetch_allowed_url(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw).map_err(|_| "invalid url".to_string())?;
    if url.scheme() != "https" {
        return Err("only https allowed".to_string());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("url with credentials not allowed".to_string());
    }
    if let Some(port) = url.port() {
        if port != 443 {
            return Err("non-standard port not allowed".to_string());
        }
    }
    let Some(host) = url.host_str() else {
        return Err("missing host".to_string());
    };
    if !HTTP_FETCH_ALLOWED_HOSTS.contains(&host) {
        return Err("host not allowed".to_string());
    }
    Ok(url)
}

#[derive(serde::Deserialize)]
struct HttpFetchRequest {
    method: String,
    url: String,
    #[serde(default)]
    headers: Vec<(String, String)>,
    #[serde(default)]
    body: Option<String>,
}

#[derive(serde::Serialize)]
struct HttpFetchResponse {
    status: u16,
    body: String,
}

/// Goi HTTP tu phia Rust (khong chiu CORS). Loi tra ve la chuoi chung
/// chung — KHONG bao gom URL (URL co the chua key). Log chi ghi host
/// + status, khong query.
#[tauri::command]
async fn http_fetch(req: HttpFetchRequest) -> Result<HttpFetchResponse, String> {
    if !http_fetch_allowed_method(&req.method) {
        return Err("method not allowed".to_string());
    }
    let url = http_fetch_allowed_url(&req.url)?;
    let host = url.host_str().unwrap_or("").to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(HTTP_FETCH_TIMEOUT_SECS))
        .build()
        .map_err(|_| "http client init failed".to_string())?;
    let mut request = client.request(
        req.method
            .to_ascii_uppercase()
            .parse()
            .map_err(|_| "method not allowed".to_string())?,
        url,
    );
    for (name, value) in &req.headers {
        let lower = name.to_ascii_lowercase();
        if lower == "host" || lower == "origin" || lower == "referer" {
            continue;
        }
        request = request.header(name.as_str(), value.as_str());
    }
    if let Some(body) = req.body {
        request = request.body(body);
    }
    let resp = request
        .send()
        .await
        .map_err(|_| "http request failed".to_string())?;
    let status = resp.status().as_u16();
    let bytes = resp
        .bytes()
        .await
        .map_err(|_| "http response read failed".to_string())?;
    if bytes.len() > HTTP_FETCH_MAX_BODY_BYTES {
        return Err("http response too large".to_string());
    }
    eprintln!("[http_fetch] {host} -> {status}");
    Ok(HttpFetchResponse {
        status,
        body: String::from_utf8_lossy(&bytes).into_owned(),
    })
}

#[cfg(test)]
mod http_fetch_tests {
    use super::*;

    #[test]
    fn allowed_hosts_accepted() {
        for host in HTTP_FETCH_ALLOWED_HOSTS {
            assert!(
                http_fetch_allowed_url(&format!("https://{host}/ping")).is_ok(),
                "{host}"
            );
        }
    }

    #[test]
    fn disallowed_urls_rejected() {
        for raw in [
            "http://api.twelvedata.com/ping",
            "https://api.twelvedata.com.evil.com/ping",
            "https://evilapi.twelvedata.com/ping",
            "https://example.com/ping",
            "https://api.twelvedata.com:8443/ping",
            "https://user:pass@api.twelvedata.com/ping",
            "not a url",
        ] {
            assert!(http_fetch_allowed_url(raw).is_err(), "{raw}");
        }
    }

    #[test]
    fn only_get_post_allowed() {
        assert!(http_fetch_allowed_method("GET"));
        assert!(http_fetch_allowed_method("post"));
        assert!(!http_fetch_allowed_method("PUT"));
        assert!(!http_fetch_allowed_method("DELETE"));
    }
}

#[cfg(test)]
mod machine_fingerprint_tests {
    use super::*;

    #[test]
    fn fingerprint_is_stable_64_hex() {
        // Chay tren Windows CI: MachineGuid luon co san. Hash phai on
        // dinh (goi 2 lan tra cung gia tri) + dung dang SHA-256 hex.
        let first = machine_fingerprint().expect("MachineGuid phai doc duoc tren Windows");
        let second = machine_fingerprint().expect("goi lan 2");
        assert_eq!(first, second);
        assert_eq!(first.len(), 64);
        assert!(
            first.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()),
            "{first}"
        );
    }
}

/// Lam sach ten file xuat: chi lay basename (bo moi thanh phan
/// thu muc / hoac \), bo ky tu khong hop le tren Windows, bat
/// buoc duoi .json. Ten rong/dotfile -> "export.json".
fn sanitize_export_filename(filename: &str) -> String {
    let base = filename
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();
    let cleaned: String = base
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') && !c.is_control())
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').trim().to_string();
    if cleaned.is_empty() {
        return "export.json".to_string();
    }
    if cleaned.to_ascii_lowercase().ends_with(".json") {
        cleaned
    } else {
        format!("{cleaned}.json")
    }
}

/// Ghi file xuat (.json) vao thu muc Downloads cua nguoi dung va
/// tra duong dan day du de UI hien thi (Blob download trong
/// webview khong cho biet file nam o dau — Founder khong tim
/// thay file chan doan 15/12).
#[tauri::command]
fn save_export_file(app: AppHandle, filename: String, content: String) -> Result<String, String> {
    let dir = app
        .path()
        .download_dir()
        .map_err(|_| "export failed: no Downloads folder".to_string())?;
    std::fs::create_dir_all(&dir).map_err(|_| "export failed".to_string())?;
    let dest = dir.join(sanitize_export_filename(&filename));
    std::fs::write(&dest, content).map_err(|_| "export failed".to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

#[cfg(test)]
mod export_tests {
    use super::sanitize_export_filename;

    #[test]
    fn keeps_plain_json_name() {
        assert_eq!(
            sanitize_export_filename("goldpulse-diagnostics-2026.json"),
            "goldpulse-diagnostics-2026.json"
        );
    }

    #[test]
    fn strips_directory_components() {
        assert_eq!(sanitize_export_filename("../../etc/passwd.json"), "passwd.json");
        assert_eq!(sanitize_export_filename(r"C:\Users\x\a.json"), "a.json");
    }

    #[test]
    fn appends_json_extension_and_rejects_empty() {
        assert_eq!(sanitize_export_filename("preset"), "preset.json");
        assert_eq!(sanitize_export_filename(""), "export.json");
        assert_eq!(sanitize_export_filename(".."), "export.json");
    }
}

fn main() {
    tauri::Builder::default()
        // Chi 1 tien trinh (lat tray, ADR-0051): dang ky DAU TIEN, truoc
        // moi plugin khac (theo tai lieu chinh thuc). Lan mo thu 2: plugin
        // chan tien trinh moi, goi callback nay tren tien trinh dang chay
        // — hien + focus cua so "main" (cua so an xuong tray khi dong, nen
        // chi show/set_focus chua du neu cua so dang minimize — them
        // unminimize). Khong co cua so "main" thi khong lam gi (khong
        // panic). Plugin khong co JS API nen khong can them quyen vao
        // capabilities/default.json.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_notification::init())
        // Tu cap nhat (GĐ6, nhom B — FR-21, ADR-0023): plugin updater
        // doc cau hinh plugins.updater trong tauri.conf.json (endpoint
        // GitHub Releases + pubkey minisign). Frontend goi qua
        // @tauri-apps/plugin-updater (apps/desktop/src/updater/).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            credential_backend,
            credential_get,
            credential_set,
            credential_delete,
            credential_has,
            machine_fingerprint,
            set_tray_alert_count,
            db_read,
            db_write,
            http_fetch,
            // S3 (ADR-0052 §1.5): MT5 TCP server + export EA.
            mt5_server::mt5_start_server,
            mt5_server::mt5_stop_server,
            mt5_server::mt5_send,
            mt5_server::mt5_export_ea,
            save_export_file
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
            // Icon tray (lat tray, ADR-0051): BAT BUOC goi .icon() — truoc
            // day builder khong set icon nen tray-icon dang ky slot
            // Shell_NotifyIcon khong co anh (o trang trong popup hidden
            // bar, du asset goc da duc). Icon rieng cho tray:
            // icons/tray-icon.png — nen vang dac + glyph xanh navy (dao
            // mau tu icon app), doc duoc ca nen sang lan nen toi; icon
            // app goc (icon.png/icon.ico) khong doi. Nap that bai thi
            // dung icon mac dinh cua app (van hon khong co icon).
            let mut tray_builder = TrayIconBuilder::with_id(TRAY_ID)
                .menu(&menu)
                .tooltip("GoldPulse Desktop");
            if let Ok(icon) =
                tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon.png"))
            {
                tray_builder = tray_builder.icon(icon);
            } else if let Some(icon) = app.default_window_icon() {
                // C-01 (R7 QC PR #27): icon.clone() tren &Image tra &Image,
                // nhung TrayIconBuilder::icon() can Image owned (E0308) —
                // phai clone gia tri: (*icon).clone().
                tray_builder = tray_builder.icon((*icon).clone());
            }
            let _tray = tray_builder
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
