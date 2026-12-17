//! MT5 local TCP server — S3 (ADR-0052 §1).
//!
//! Rust is a dumb pipe: listen on loopback, hold ONE EA connection,
//! forward JSON lines EA <-> frontend, heartbeat + session token.
//! NO trading logic here (timeout 5s, retcode mapping, UNKNOWN live in
//! TypeScript — LocalTransport). Rust only checks the frame
//! (`protocol` + `auth`) and never parses order content (except HELLO
//! metadata for the `mt5-status` event).
//!
//! Wire format (both directions): JSON-lines, 1 message = 1 line,
//! envelope `{ protocol: 1, id, type, auth, payload }` (see
//! `packages/providers/src/mt5/protocol.ts`). EA sends PING/HELLO/BYE
//! as full envelopes too — uniform framing, and TS `parseMt5Line`
//! accepts them. Rust -> EA control lines keep the shapes from the
//! design: PONG `{protocol:1,type:"PONG",serverTime}` and ERROR
//! `{protocol:1,type:"ERROR",code,message}`.
//!
//! Session file — DEVIATION from the design, forced by the MQL5 file
//! sandbox (verified against MQL5 Reference "File Functions",
//! mql5.com/en/docs/files): pure MQL5 `FileOpen` can only reach
//! `<terminal>\MQL5\Files` or the shared folder with `FILE_COMMON`
//! (`%APPDATA%\MetaQuotes\Terminal\Common\Files`); "Work with files
//! from other directories is prohibited". The design path
//! `%APPDATA%\GoldPulse\mt5-session.json` is UNREACHABLE from the EA
//! without a DLL (forbidden by §6.1). Rust therefore writes the
//! session file to the Common Files folder
//! (`%APPDATA%\MetaQuotes\Terminal\Common\Files\GoldPulse-mt5-session.json`),
//! which the EA reads with `FILE_COMMON`. Same security boundary:
//! both paths are under the current user's %APPDATA% (user-only).
//! The EA checks the `port` in the file matches its configured port
//! before connecting (multi-terminal guard). The exported .mq5 file
//! still goes to `%APPDATA%\GoldPulse\` per the design (the user
//! copies it by hand — no EA read involved).
//!
//! Rust does NOT compile on this VM (no cargo — ADR-0016); CI
//! Windows/Linux is the mandatory gate for this module.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex, OnceLock,
};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{path::BaseDirectory, AppHandle, Emitter, Manager};

/// Default TCP port (loopback only) — configurable in MT5 Settings.
pub const MT5_DEFAULT_PORT: u16 = 17342;

/// Max JSON line length (bytes, excluding the trailing newline).
/// Longer lines are a framing violation: close the connection.
pub const MT5_MAX_LINE_BYTES: usize = 64 * 1024;

/// Silence (ms) after the last valid EA line before the server drops
/// the connection with HEARTBEAT_TIMEOUT. EA PINGs every 5s.
#[cfg(not(test))]
pub const MT5_HEARTBEAT_TIMEOUT_MS: u64 = 15_000;
/// Tests use a short timeout so the CI run stays fast (design §1.5).
#[cfg(test)]
pub const MT5_HEARTBEAT_TIMEOUT_MS: u64 = 200;

/// How long the reader thread waits for socket data before re-checking
/// the heartbeat / shutdown flag.
const READ_TIMEOUT_MS: u64 = 500;

/// Min gap between connected-status emits triggered by EA PINGs.
/// PINGs arrive every 5s; emitting a fresh `mt5-status` (with the
/// updated `lastPingAtMs`) on PING keeps the TS checklist heartbeat
/// fresh — without it `lastPingAtMs` froze at HELLO and the checklist
/// went red 15s after connect while the EA was still connected
/// (Founder screenshot 2026-12-15). 4s < 5s PING cadence so every
/// PING emits, but a flooding EA cannot emit more than ~1 status/4s.
/// Only PING triggers this; other lines never emit heartbeat status.
#[cfg(not(test))]
const MT5_HEARTBEAT_STATUS_MIN_GAP_MS: u64 = 4_000;
/// Tests use a short gap so the PING-status test stays fast.
#[cfg(test)]
const MT5_HEARTBEAT_STATUS_MIN_GAP_MS: u64 = 50;

/// True when a PING may emit a connected status now (throttle).
fn should_emit_heartbeat_status(last_emit_at_ms: Option<u64>, now: u64) -> bool {
    match last_emit_at_ms {
        None => true,
        Some(last) => now.saturating_sub(last) >= MT5_HEARTBEAT_STATUS_MIN_GAP_MS,
    }
}

/// Session file name inside the MT5 Common Files folder (see module docs).
pub const MT5_SESSION_FILE_NAME: &str = "GoldPulse-mt5-session.json";

/// EA source file name (repo `mt5-ea/`, bundled as a Tauri resource).
pub const MT5_EA_FILE_NAME: &str = "GoldPulseBridge.mq5";

/// Milliseconds since the Unix epoch (serverTime in PONG, createdAt).
fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// `mt5-message` event payload (design §1.5).
#[derive(Clone, serde::Serialize)]
pub struct Mt5MessageEvent {
    pub line: String,
}

/// `mt5-status` event payload (design §1.5). Field names are camelCase
/// to match `Mt5StatusPayload` in `apps/desktop/src/engine/mt5-port.ts`
/// (`accountLogin` is a string there, so the numeric MT5 login is
/// stringified here).
#[derive(Clone, serde::Serialize)]
pub struct Mt5StatusEvent {
    pub connected: bool,
    #[serde(rename = "eaVersion")]
    pub ea_version: Option<String>,
    #[serde(rename = "accountLogin")]
    pub account_login: Option<String>,
    #[serde(rename = "lastPingAtMs")]
    pub last_ping_at_ms: Option<u64>,
    pub reason: Option<String>,
}

impl Mt5StatusEvent {
    fn disconnected(reason: &str, last_ping_at_ms: Option<u64>) -> Self {
        Self {
            connected: false,
            ea_version: None,
            account_login: None,
            last_ping_at_ms,
            reason: Some(reason.to_string()),
        }
    }
}

/// Sink for `mt5-message` / `mt5-status` events. Production emits via
/// Tauri; tests record into memory. Keeps the server testable without
/// an AppHandle (CI Linux runs these tests).
pub trait Mt5EventSink: Send + Sync {
    fn emit_message(&self, line: &str);
    fn emit_status(&self, status: &Mt5StatusEvent);
}

/// Tauri-backed sink (production).
struct TauriEventSink {
    app: AppHandle,
}

impl TauriEventSink {
    fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

impl Mt5EventSink for TauriEventSink {
    fn emit_message(&self, line: &str) {
        let _ = self
            .app
            .emit("mt5-message", Mt5MessageEvent { line: line.to_string() });
    }

    fn emit_status(&self, status: &Mt5StatusEvent) {
        let _ = self.app.emit("mt5-status", status);
    }
}

/// Mutable server state (one Mutex — all helpers take it briefly and
/// never call back into the server while holding it).
struct State {
    running: bool,
    port: u16,
    token: String,
    /// Cloned write handle for the current EA connection (`mt5_send`).
    /// `None` = no EA connected.
    writer: Option<TcpStream>,
    /// Set by `stop()`; the accept loop polls it.
    shutdown: Arc<AtomicBool>,
    ea_version: Option<String>,
    account_login: Option<String>,
    last_ping_at_ms: Option<u64>,
    /// When the last connected `mt5-status` was emitted (HELLO or a
    /// PING heartbeat refresh) — throttles PING-triggered emits.
    last_status_emit_at_ms: Option<u64>,
    local_addr: Option<std::net::SocketAddr>,
    sink: Option<Arc<dyn Mt5EventSink>>,
    session_path: PathBuf,
}

impl State {
    fn new() -> Self {
        Self {
            running: false,
            port: 0,
            token: String::new(),
            writer: None,
            shutdown: Arc::new(AtomicBool::new(false)),
            ea_version: None,
            account_login: None,
            last_ping_at_ms: None,
            last_status_emit_at_ms: None,
            local_addr: None,
            sink: None,
            session_path: PathBuf::new(),
        }
    }
}

/// The MT5 TCP server. One global instance serves the Tauri commands
/// (see `server()`); tests build local instances instead.
pub struct Mt5Server {
    state: Mutex<State>,
    /// S3 PR C (E7): serialize ALL socket writes. `send()` used to
    /// clone the writer under the state lock and write OUTSIDE it, so
    /// two concurrent `mt5_send` calls could interleave bytes on the
    /// socket (corrupted framing -> timeout -> UNKNOWN). Lock order
    /// everywhere: write_lock FIRST, then the state lock — never the
    /// reverse — so no deadlock with `mark_disconnected` (state lock
    /// only) or `stop()` (write lock first, then state lock).
    write_lock: Mutex<()>,
}

impl Mt5Server {
    pub fn new() -> Self {
        Self { state: Mutex::new(State::new()), write_lock: Mutex::new(()) }
    }

    /// Start the listener. Already running -> no-op, return the current
    /// port (design §1.5). `port == 0` binds an OS-chosen port (tests
    /// only — the Tauri command rejects 0). Writes the session file
    /// before accepting. Returns the bound port.
    pub fn start(
        self: &Arc<Self>,
        sink: Arc<dyn Mt5EventSink>,
        token: String,
        port: u16,
        session_path: PathBuf,
    ) -> Result<u16, String> {
        if token.trim().is_empty() {
            return Err("invalid token".to_string());
        }
        let mut st = self.state.lock().map_err(|_| "mt5 lock failed".to_string())?;
        if st.running {
            return Ok(st.port);
        }
        let listener = TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("mt5 bind failed: {e}"))?;
        let actual_port = listener
            .local_addr()
            .map_err(|_| "mt5 bind failed".to_string())?
            .port();
        write_session_file(&session_path, &token, actual_port)?;
        listener
            .set_nonblocking(true)
            .map_err(|_| "mt5 bind failed".to_string())?;
        st.running = true;
        st.port = actual_port;
        st.token = token;
        st.local_addr = listener.local_addr().ok();
        st.sink = Some(sink);
        st.session_path = session_path;
        let shutdown = Arc::new(AtomicBool::new(false));
        st.shutdown = shutdown.clone();
        drop(st);
        let server = Arc::clone(self);
        std::thread::spawn(move || accept_loop(server, listener, shutdown));
        // Emit server-started status (design §1.5: emit on start/stop).
        if let Some(sink) = self.sink() {
            sink.emit_status(&Mt5StatusEvent {
                connected: false,
                ea_version: None,
                account_login: None,
                last_ping_at_ms: None,
                reason: Some("SERVER_STARTED".to_string()),
            });
        }
        Ok(actual_port)
    }

    /// Stop the listener + EA connection, delete the session file.
    /// No-op when not running. Sends BYE first if an EA is connected
    /// (best effort, no wait — design §1.2). Takes the write lock
    /// FIRST (E7) so the BYE bytes cannot interleave with a
    /// concurrent `send()`.
    pub fn stop(&self) {
        let _write = match self.write_lock.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let (writer, sink, session_path) = {
            let mut st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return,
            };
            if !st.running {
                return;
            }
            st.running = false;
            st.shutdown.store(true, Ordering::Relaxed);
            let writer = st.writer.take();
            st.ea_version = None;
            st.account_login = None;
            st.last_ping_at_ms = None;
            st.last_status_emit_at_ms = None;
            (writer, st.sink.clone(), st.session_path.clone())
        };
        if let Some(mut w) = writer {
            // Best-effort BYE before closing (ignore errors — shutting down).
            let _ = w.set_write_timeout(Some(Duration::from_millis(100)));
            let _ = w.write_all(b"{\"protocol\":1,\"type\":\"BYE\"}\n");
            let _ = w.shutdown(Shutdown::Both);
        }
        if !session_path.as_os_str().is_empty() {
            let _ = std::fs::remove_file(&session_path);
        }
        if let Some(sink) = sink {
            sink.emit_status(&Mt5StatusEvent::disconnected("SERVER_STOPPED", None));
        }
    }

    /// Send one JSON line to the EA (design §1.5 `mt5_send`). The line
    /// must be a single line of valid JSON — Rust does not inspect the
    /// order content. No EA connected (or the socket is dead) ->
    /// `Err("EA_NOT_CONNECTED")` — the exact string
    /// `TauriMt5ServerPort.send()` matches on (it maps to UNKNOWN).
    /// E7: the whole write runs under the write lock, so concurrent
    /// sends cannot interleave bytes on the socket.
    pub fn send(&self, message: String) -> Result<(), String> {
        if message.contains('\n') || message.contains('\r') {
            return Err("message must be a single line".to_string());
        }
        if serde_json::from_str::<serde_json::Value>(&message).is_err() {
            return Err("message must be valid JSON".to_string());
        }
        let _write = self.write_lock.lock().map_err(|_| "mt5 lock failed".to_string())?;
        let writer = {
            let st = self.state.lock().map_err(|_| "mt5 lock failed".to_string())?;
            match st.writer.as_ref() {
                Some(w) => w.try_clone().map_err(|_| "EA_NOT_CONNECTED".to_string())?,
                None => return Err("EA_NOT_CONNECTED".to_string()),
            }
        };
        let mut writer = writer;
        let ok = writer
            .write_all(message.as_bytes())
            .and_then(|_| writer.write_all(b"\n"))
            .and_then(|_| writer.flush())
            .is_ok();
        if !ok {
            // Socket dead: drop the connection (emits disconnected).
            self.mark_disconnected("WRITE_FAILED");
            return Err("EA_NOT_CONNECTED".to_string());
        }
        Ok(())
    }

    /// Bound port while running, else 0.
    pub fn port(&self) -> u16 {
        self.state.lock().map(|st| if st.running { st.port } else { 0 }).unwrap_or(0)
    }

    /// Local socket address of the listener (tests assert loopback).
    #[cfg(test)]
    pub fn local_addr(&self) -> Option<std::net::SocketAddr> {
        self.state.lock().ok().and_then(|st| st.local_addr)
    }

    fn sink(&self) -> Option<Arc<dyn Mt5EventSink>> {
        self.state.lock().ok().and_then(|st| st.sink.clone())
    }

    /// Drop the EA connection (if any) and emit one disconnected
    /// status. No-op when already disconnected — callers can invoke it
    /// from any thread/reader path without double-emitting.
    fn mark_disconnected(&self, reason: &str) {
        // Take the writer + capture the sink first (no-op when already
        // disconnected). Emit the status BEFORE shutting the socket
        // down: an observer that sees the socket close must already
        // find the status recorded. The old order (shutdown first,
        // emit after) let a fast observer see EOF before the
        // HEARTBEAT_TIMEOUT status landed in the sink — the
        // heartbeat-timeout test asserts exactly this (CI run
        // #47745308881: socket closed, no HEARTBEAT_TIMEOUT status).
        let (writer, sink, last_ping) = {
            let mut st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return,
            };
            if st.writer.is_none() {
                return;
            }
            let writer = st.writer.take();
            st.ea_version = None;
            st.account_login = None;
            st.last_status_emit_at_ms = None;
            let last_ping = st.last_ping_at_ms;
            (writer, st.sink.clone(), last_ping)
        };
        if let Some(sink) = sink {
            sink.emit_status(&Mt5StatusEvent::disconnected(reason, last_ping));
        }
        if let Some(w) = writer {
            let _ = w.shutdown(Shutdown::Both);
        }
    }

    /// Update `lastPingAtMs` to now (any valid EA line proves liveness).
    fn note_activity(&self) {
        if let Ok(mut st) = self.state.lock() {
            st.last_ping_at_ms = Some(now_ms());
        }
    }

    /// Emit a connected `mt5-status` with the current EA metadata +
    /// `lastPingAtMs`. HELLO forces it; PING refreshes it throttled
    /// (see `MT5_HEARTBEAT_STATUS_MIN_GAP_MS`) so the TS checklist
    /// heartbeat stays fresh while the EA is connected. No-op before
    /// HELLO (no account yet) or when disconnected. The state lock is
    /// released before emitting (sink must not run under the lock).
    fn emit_connected_status(&self, force: bool) {
        let now = now_ms();
        let (status, sink) = {
            let mut st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return,
            };
            if st.writer.is_none() || st.account_login.is_none() {
                return;
            }
            if !force && !should_emit_heartbeat_status(st.last_status_emit_at_ms, now) {
                return;
            }
            st.last_status_emit_at_ms = Some(now);
            (
                Mt5StatusEvent {
                    connected: true,
                    ea_version: st.ea_version.clone(),
                    account_login: st.account_login.clone(),
                    last_ping_at_ms: st.last_ping_at_ms,
                    reason: None,
                },
                st.sink.clone(),
            )
        };
        if let Some(sink) = sink {
            sink.emit_status(&status);
        }
    }

    /// True when the EA has been silent longer than the heartbeat
    /// timeout. Called by the reader thread on read timeouts; closes
    /// the connection on timeout.
    fn check_heartbeat_timeout(&self) -> bool {
        let silent_for = {
            let st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return false,
            };
            match st.last_ping_at_ms {
                Some(last) => now_ms().saturating_sub(last),
                None => 0,
            }
        };
        if silent_for > MT5_HEARTBEAT_TIMEOUT_MS {
            self.mark_disconnected("HEARTBEAT_TIMEOUT");
            return true;
        }
        false
    }

    /// Write one control line to the EA (PONG / ERROR). Best effort.
    /// E7: takes the write lock like `send()` (same lock order).
    fn send_to_ea(&self, line: &str) {
        let _write = match self.write_lock.lock() {
            Ok(g) => g,
            Err(_) => return,
        };
        let writer = {
            let st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return,
            };
            match st.writer.as_ref() {
                Some(w) => w.try_clone().ok(),
                None => None,
            }
        };
        if let Some(mut w) = writer {
            let _ = w.write_all(line.as_bytes());
            let _ = w.write_all(b"\n");
            let _ = w.flush();
        }
    }
}

/// Accept loop: one EA connection at a time. A second connection gets
/// one `ALREADY_CONNECTED` error line and is closed immediately (the
/// old connection is never replaced — avoids account mix-ups).
fn accept_loop(server: Arc<Mt5Server>, listener: TcpListener, shutdown: Arc<AtomicBool>) {
    loop {
        if shutdown.load(Ordering::Relaxed) {
            break;
        }
        match listener.accept() {
            Ok((stream, _addr)) => {
                server.on_accept(stream);
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
    }
}

impl Mt5Server {
    fn on_accept(self: &Arc<Self>, stream: TcpStream) {
        // The listener is nonblocking (accept polling); on Windows an
        // accepted socket inherits that, which would make
        // set_read_timeout ineffective and spin the reader thread
        // (busy loop: read_line returns WouldBlock at once, so the
        // 200ms test heartbeat timeout fires after ~200ms instead of
        // after the 500ms read timeout — and the reader burns CPU in
        // production while the EA is silent). Force blocking mode.
        let _ = stream.set_nonblocking(false);
        let _ = stream.set_nodelay(true);
        let _ = stream.set_read_timeout(Some(Duration::from_millis(READ_TIMEOUT_MS)));
        let token = {
            let mut st = match self.state.lock() {
                Ok(st) => st,
                Err(_) => return,
            };
            if st.writer.is_some() {
                drop(st);
                let line = error_line("ALREADY_CONNECTED", "another EA is already connected");
                let mut s = stream;
                let _ = s.write_all(line.as_bytes());
                let _ = s.write_all(b"\n");
                let _ = s.flush();
                return;
            }
            match stream.try_clone() {
                Ok(writer) => {
                    st.writer = Some(writer);
                    st.last_ping_at_ms = Some(now_ms());
                    st.last_status_emit_at_ms = None;
                    st.token.clone()
                }
                Err(_) => return,
            }
        };
        let server = Arc::clone(self);
        std::thread::spawn(move || connection_loop(server, stream, token));
    }
}

/// Read loop for one EA connection. Returns when the connection ends
/// (EOF, socket error, oversize line, frame violation, heartbeat
/// timeout, or server stop). The final `mark_disconnected` only emits
/// if the connection was still marked connected (no double emit).
fn connection_loop(server: Arc<Mt5Server>, stream: TcpStream, token: String) {
    let mut reader = BufReader::new(stream);
    // NOTE: `line` is NOT cleared per iteration — a read timeout may
    // leave a partial line in it (TCP can split one line across
    // segments); the next read completes it. The accumulated length
    // is checked on every read, so an oversize line is still caught.
    let mut line = String::new();
    loop {
        // Cap each read at MAX+1 bytes: a line longer than the cap
        // comes back without a trailing newline.
        let n = match (&mut reader)
            .by_ref()
            .take((MT5_MAX_LINE_BYTES + 1) as u64)
            .read_line(&mut line)
        {
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => {
                if line.len() > MT5_MAX_LINE_BYTES {
                    server.mark_disconnected("LINE_TOO_LONG");
                    break;
                }
                if server.check_heartbeat_timeout() {
                    break;
                }
                // Also exit promptly when the server stopped (the socket
                // is shut down by stop(), so this is a fallback only).
                if !server.is_running() {
                    break;
                }
                continue;
            }
            Err(_) => break,
        };
        if n == 0 {
            // EOF: process a trailing partial line (if any), then end.
            if !line.is_empty() && line.len() <= MT5_MAX_LINE_BYTES {
                let content = line.trim_end_matches(['\r', '\n']).to_string();
                if !content.is_empty() {
                    server.handle_line(&content, &token);
                }
            }
            break;
        }
        if !line.ends_with('\n') {
            // No newline yet: the line arrived in pieces (keep
            // accumulating) or it is over the cap (take() truncated it).
            if line.len() > MT5_MAX_LINE_BYTES {
                server.mark_disconnected("LINE_TOO_LONG");
                break;
            }
            continue;
        }
        let content = line.trim_end_matches(['\r', '\n']).to_string();
        line.clear();
        if content.is_empty() {
            continue;
        }
        if !server.handle_line(&content, &token) {
            break;
        }
    }
    server.mark_disconnected("EA_DISCONNECTED");
}

impl Mt5Server {
    fn is_running(&self) -> bool {
        self.state.lock().map(|st| st.running).unwrap_or(false)
    }

    /// Handle one validated-framing line from the EA.
    /// Returns false when the connection must close after this line.
    fn handle_line(&self, line: &str, token: &str) -> bool {
        let value: serde_json::Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                self.mark_disconnected("BAD_FRAME");
                return false;
            }
        };
        if value.get("protocol").and_then(|v| v.as_u64()) != Some(1) {
            self.send_to_ea(&error_line("VERSION_MISMATCH", "protocol must be 1"));
            self.mark_disconnected("VERSION_MISMATCH");
            return false;
        }
        if value.get("auth").and_then(|v| v.as_str()) != Some(token) {
            self.send_to_ea(&error_line("AUTH_FAILED", "auth token mismatch"));
            self.mark_disconnected("AUTH_FAILED");
            return false;
        }
        // Valid frame: any valid line proves the EA is alive.
        self.note_activity();
        let msg_type = value.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match msg_type {
            "PING" => {
                // Answer directly; PING never goes up to TS as a
                // message. It does refresh the connected status
                // (throttled) so `lastPingAtMs` in TS tracks the
                // heartbeat instead of freezing at HELLO.
                let pong = format!(
                    "{{\"protocol\":1,\"type\":\"PONG\",\"serverTime\":{}}}",
                    now_ms()
                );
                self.send_to_ea(&pong);
                self.emit_connected_status(false);
                true
            }
            "HELLO" => {
                // Extract EA metadata for the status event, then forward
                // the raw line (TS routes by id/type; the status event
                // is what the UI uses for "EA connected").
                let (ea_version, account_login) = parse_hello(&value);
                {
                    let mut st = match self.state.lock() {
                        Ok(st) => st,
                        Err(_) => return false,
                    };
                    st.ea_version = ea_version;
                    st.account_login = account_login;
                }
                self.emit_connected_status(true);
                if let Some(sink) = self.sink() {
                    sink.emit_message(line);
                }
                true
            }
            "BYE" => {
                // EA is going away: forward the line, then close.
                if let Some(sink) = self.sink() {
                    sink.emit_message(line);
                }
                self.mark_disconnected("EA_DISCONNECTED");
                false
            }
            _ => {
                if let Some(sink) = self.sink() {
                    sink.emit_message(line);
                }
                true
            }
        }
    }
}

/// `{"protocol":1,"type":"ERROR","code":"...","message":"..."}` —
/// the control-line shape from the design (§1.2/§1.4). The token is
/// never included. Sent to the EA socket only (never to TS).
fn error_line(code: &str, message: &str) -> String {
    serde_json::json!({
        "protocol": 1,
        "type": "ERROR",
        "code": code,
        "message": message,
    })
    .to_string()
}

/// Pull `eaVersion` / `accountLogin` out of a HELLO payload.
/// `accountLogin` is a JSON number in the protocol — stringified here
/// because the TS `Mt5StatusPayload` types it as `string | null`.
fn parse_hello(value: &serde_json::Value) -> (Option<String>, Option<String>) {
    let payload = value.get("payload");
    let ea_version = payload
        .and_then(|p| p.get("eaVersion"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let account_login = payload
        .and_then(|p| p.get("accountLogin"))
        .and_then(|v| v.as_u64())
        .map(|n| n.to_string());
    (ea_version, account_login)
}

// ---------------------------------------------------------------------------
// Paths (follow the db_path() pattern in main.rs: %APPDATA%\GoldPulse on
// Windows, app_data_dir() elsewhere).
// ---------------------------------------------------------------------------

/// `%APPDATA%\GoldPulse` (or the Tauri app data dir off Windows).
fn goldpulse_dir(app: &AppHandle) -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("GoldPulse");
    }
    app.path().app_data_dir().unwrap_or_default()
}

/// Session file path — see the module docs (MQL5 sandbox deviation):
/// `%APPDATA%\MetaQuotes\Terminal\Common\Files\GoldPulse-mt5-session.json`
/// on Windows (EA reads it with FILE_COMMON), app data dir elsewhere.
fn session_file_path(app: &AppHandle) -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata)
            .join("MetaQuotes")
            .join("Terminal")
            .join("Common")
            .join("Files")
            .join(MT5_SESSION_FILE_NAME);
    }
    app.path()
        .app_data_dir()
        .unwrap_or_default()
        .join("mt5-session.json")
}

/// Write `{token, port, createdAt}` (token verbatim — the frontend
/// generates it; the EA reads it back). Creates parent dirs. The token
/// is never logged. Overwrites any previous session (old token dies).
fn write_session_file(path: &PathBuf, token: &str, port: u16) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "mt5 session write failed".to_string())?;
    }
    let content = serde_json::json!({
        "token": token,
        "port": port,
        "createdAt": now_ms(),
    })
    .to_string();
    std::fs::write(path, content).map_err(|_| "mt5 session write failed".to_string())
}

/// Resolve the bundled EA file (Tauri resource, declared in
/// `tauri.conf.json` bundle.resources). The declared path is
/// `../../../mt5-ea/GoldPulseBridge.mq5`; Tauri v2 packages each
/// `..` segment as `_up_`, so the file lands at
/// `_up_/_up_/_up_/mt5-ea/GoldPulseBridge.mq5` in the resource dir.
/// Keep the flat (`GoldPulseBridge.mq5`) and nested (`mt5-ea/...`)
/// candidates too, in case another bundler layout is used — try all,
/// and FAIL LOUDLY if none exists (a wrong resource path must not
/// fail silently).
fn ea_resource_path(app: &AppHandle) -> Result<PathBuf, String> {
    let candidates = [
        MT5_EA_FILE_NAME.to_string(),
        format!("mt5-ea/{MT5_EA_FILE_NAME}"),
        format!("_up_/_up_/_up_/mt5-ea/{MT5_EA_FILE_NAME}"),
    ];
    for name in &candidates {
        if let Ok(p) = app.path().resolve(name, BaseDirectory::Resource) {
            if p.exists() {
                return Ok(p);
            }
        }
    }
    Err("ea resource not found".to_string())
}

// ---------------------------------------------------------------------------
// Tauri commands (design §1.5) + the single global server instance.
// ---------------------------------------------------------------------------

static SERVER: OnceLock<Arc<Mt5Server>> = OnceLock::new();

fn server() -> Arc<Mt5Server> {
    Arc::clone(SERVER.get_or_init(|| Arc::new(Mt5Server::new())))
}

#[derive(serde::Serialize)]
pub struct Mt5StartServerResponse {
    pub port: u16,
}

#[derive(serde::Serialize)]
pub struct Mt5ExportEaResponse {
    pub path: String,
}

/// Start the MT5 TCP server (frontend generates the 32-byte token via
/// `crypto.getRandomValues` and passes it in — no new Rust crate).
/// Already running -> no-op, returns the current port. Writes the
/// session file for the EA. Server runs only when the user enables MT5
/// in Settings (default OFF — the frontend simply does not call this).
#[tauri::command]
pub fn mt5_start_server(app: AppHandle, token: String, port: u16) -> Result<Mt5StartServerResponse, String> {
    if port == 0 {
        return Err("invalid port".to_string());
    }
    let sink: Arc<dyn Mt5EventSink> = Arc::new(TauriEventSink::new(app.clone()));
    let session_path = session_file_path(&app);
    let bound = server().start(sink, token, port, session_path)?;
    Ok(Mt5StartServerResponse { port: bound })
}

/// Stop the server + EA connection, delete the session file.
#[tauri::command]
pub fn mt5_stop_server() -> Result<(), String> {
    server().stop();
    Ok(())
}

/// Send one JSON line to the EA. No EA connected -> "EA_NOT_CONNECTED".
#[tauri::command]
pub fn mt5_send(message: String) -> Result<(), String> {
    server().send(message)
}

/// Copy the bundled EA file to `%APPDATA%\GoldPulse\GoldPulseBridge.mq5`
/// (overwrite) and return the path for the UI. The user copies it into
/// `MQL5/Experts/` by hand — the app never writes into the MT5 folder.
#[tauri::command]
pub fn mt5_export_ea(app: AppHandle) -> Result<Mt5ExportEaResponse, String> {
    let source = ea_resource_path(&app)?;
    let dest = goldpulse_dir(&app).join(MT5_EA_FILE_NAME);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "ea export failed".to_string())?;
    }
    std::fs::copy(&source, &dest).map_err(|_| "ea export failed".to_string())?;
    Ok(Mt5ExportEaResponse {
        path: dest.to_string_lossy().into_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read as _;

    /// Recording sink for tests (in-memory instead of Tauri emit).
    struct RecordingSink {
        messages: Mutex<Vec<String>>,
        statuses: Mutex<Vec<Mt5StatusEvent>>,
    }

    impl RecordingSink {
        fn new() -> Arc<Self> {
            Arc::new(Self {
                messages: Mutex::new(Vec::new()),
                statuses: Mutex::new(Vec::new()),
            })
        }

        fn messages(&self) -> Vec<String> {
            self.messages.lock().unwrap().clone()
        }

        fn statuses(&self) -> Vec<Mt5StatusEvent> {
            self.statuses.lock().unwrap().clone()
        }
    }

    impl Mt5EventSink for RecordingSink {
        fn emit_message(&self, line: &str) {
            self.messages.lock().unwrap().push(line.to_string());
        }

        fn emit_status(&self, status: &Mt5StatusEvent) {
            self.statuses.lock().unwrap().push(status.clone());
        }
    }

    /// Minimal TCP test client (raw socket, like a fake EA).
    struct TestClient {
        stream: TcpStream,
        reader: BufReader<TcpStream>,
    }

    impl TestClient {
        fn connect(port: u16) -> Self {
            let stream = TcpStream::connect(("127.0.0.1", port)).expect("connect test client");
            stream
                .set_read_timeout(Some(Duration::from_millis(3000)))
                .unwrap();
            let reader = BufReader::new(stream.try_clone().expect("clone client stream"));
            Self { stream, reader }
        }

        fn send_line(&mut self, line: &str) {
            self.stream.write_all(line.as_bytes()).unwrap();
            self.stream.write_all(b"\n").unwrap();
            self.stream.flush().unwrap();
        }

        /// Read one line (None on timeout/EOF). Timeout is 3s.
        fn read_line(&mut self) -> Option<String> {
            let mut s = String::new();
            match self.reader.read_line(&mut s) {
                Ok(0) => None,
                Ok(_) => Some(s.trim_end_matches(['\r', '\n']).to_string()),
                Err(_) => None,
            }
        }

        /// True once the server closed the socket (EOF readable).
        fn is_closed(&mut self) -> bool {
            let mut buf = [0u8; 1];
            match self.reader.read(&mut buf) {
                Ok(0) => true,
                Ok(_) => false,
                Err(_) => false,
            }
        }
    }

    fn temp_session_path(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gp-mt5-test-{}-{name}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        dir.join("mt5-session.json")
    }

    fn cleanup(path: &PathBuf) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::remove_dir_all(parent);
        }
    }

    fn start_test_server(name: &str) -> (Arc<Mt5Server>, Arc<RecordingSink>, PathBuf, u16) {
        let server = Arc::new(Mt5Server::new());
        let sink = RecordingSink::new();
        let session_path = temp_session_path(name);
        let port = server
            .start(sink.clone(), "tok-test-32byte-session".to_string(), 0, session_path.clone())
            .expect("start test server");
        assert!(port != 0, "expected an OS-assigned port");
        (server, sink, session_path, port)
    }

    fn envelope(id: &str, msg_type: &str, auth: &str, payload: &str) -> String {
        format!(
            "{{\"protocol\":1,\"id\":\"{id}\",\"type\":\"{msg_type}\",\"auth\":\"{auth}\",\"payload\":{payload}}}"
        )
    }

    #[test]
    fn binds_loopback_only() {
        let (server, _sink, session_path, port) = start_test_server("loopback");
        let addr = server.local_addr().expect("local addr");
        assert!(addr.ip().is_loopback(), "must bind loopback, got {addr}");
        // A client can connect on loopback.
        let _client = TestClient::connect(port);
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn session_file_written_with_token_and_port() {
        let (server, _sink, session_path, port) = start_test_server("session");
        let content = std::fs::read_to_string(&session_path).expect("session file exists");
        let value: serde_json::Value = serde_json::from_str(&content).expect("session is JSON");
        assert_eq!(value.get("token").and_then(|v| v.as_str()), Some("tok-test-32byte-session"));
        assert_eq!(value.get("port").and_then(|v| v.as_u64()), Some(port as u64));
        assert!(value.get("createdAt").and_then(|v| v.as_u64()).is_some());
        server.stop();
        assert!(!session_path.exists(), "stop() deletes the session file");
        cleanup(&session_path);
    }

    #[test]
    fn start_twice_is_noop_same_port() {
        let (server, _sink, session_path, port) = start_test_server("twice");
        let sink2 = RecordingSink::new();
        let port2 = server
            .start(sink2, "other-token".to_string(), 0, session_path.clone())
            .expect("second start");
        assert_eq!(port2, port, "already running -> current port");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn send_without_ea_rejected() {
        let (server, _sink, session_path, _port) = start_test_server("noea");
        let err = server.send("{\"protocol\":1}".to_string()).unwrap_err();
        assert_eq!(err, "EA_NOT_CONNECTED");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn ping_pong_and_send_to_ea() {
        let (server, sink, session_path, port) = start_test_server("ping");
        let mut client = TestClient::connect(port);
        client.send_line(&envelope("ping-1", "PING", "tok-test-32byte-session", "{}"));
        let pong = client.read_line().expect("PONG line");
        let value: serde_json::Value = serde_json::from_str(&pong).expect("PONG is JSON");
        assert_eq!(value.get("type").and_then(|v| v.as_str()), Some("PONG"));
        assert!(
            value.get("serverTime").and_then(|v| v.as_u64()).unwrap_or(0) > 0,
            "PONG carries serverTime"
        );
        // PING is answered by Rust, never forwarded to TS.
        assert!(sink.messages().is_empty(), "PING must not be forwarded");
        // mt5_send reaches the EA socket.
        server
            .send("{\"protocol\":1,\"id\":\"r1\",\"type\":\"GET_ACCOUNT\",\"auth\":\"tok-test-32byte-session\",\"payload\":{}}".to_string())
            .expect("send to connected EA");
        let forwarded = client.read_line().expect("EA receives the line");
        assert!(forwarded.contains("GET_ACCOUNT"), "{forwarded}");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn hello_forwards_and_emits_status() {
        let (server, sink, session_path, port) = start_test_server("hello");
        let mut client = TestClient::connect(port);
        let hello = envelope(
            "hello-1",
            "HELLO",
            "tok-test-32byte-session",
            "{\"eaVersion\":\"1.0.0\",\"accountLogin\":123456,\"terminalBuild\":4567,\"port\":17342}",
        );
        client.send_line(&hello);
        // The raw HELLO line is forwarded to TS.
        let mut forwarded: Vec<String> = Vec::new();
        for _ in 0..50 {
            forwarded = sink.messages();
            if !forwarded.is_empty() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(forwarded.len(), 1);
        assert!(forwarded[0].contains("\"HELLO\""), "{}", forwarded[0]);
        // The status event carries the EA metadata (login as string).
        let statuses = sink.statuses();
        let connected = statuses
            .iter()
            .find(|s| s.connected)
            .expect("connected status after HELLO");
        assert_eq!(connected.ea_version.as_deref(), Some("1.0.0"));
        assert_eq!(connected.account_login.as_deref(), Some("123456"));
        assert!(connected.last_ping_at_ms.is_some());
        assert!(connected.reason.is_none());
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn heartbeat_status_throttle() {
        // No prior emit -> emit; inside the gap -> skip; at/after -> emit.
        assert!(should_emit_heartbeat_status(None, 1_000));
        assert!(!should_emit_heartbeat_status(Some(1_000), 1_000));
        assert!(!should_emit_heartbeat_status(
            Some(1_000),
            1_000 + MT5_HEARTBEAT_STATUS_MIN_GAP_MS - 1
        ));
        assert!(should_emit_heartbeat_status(
            Some(1_000),
            1_000 + MT5_HEARTBEAT_STATUS_MIN_GAP_MS
        ));
    }

    #[test]
    fn ping_after_hello_refreshes_connected_status() {
        // Regression 2026-12-15: lastPingAtMs froze at HELLO, so the
        // TS checklist heartbeat went red 15s after connect. A PING
        // must emit a fresh connected status with a newer lastPing.
        let (server, sink, session_path, port) = start_test_server("ping-status");
        let mut client = TestClient::connect(port);
        client.send_line(&envelope(
            "hello-1",
            "HELLO",
            "tok-test-32byte-session",
            "{\"eaVersion\":\"1.0.0\",\"accountLogin\":123456,\"terminalBuild\":4567,\"port\":17342}",
        ));
        let mut hello_ping = None;
        for _ in 0..50 {
            if let Some(s) = sink.statuses().iter().find(|s| s.connected) {
                hello_ping = s.last_ping_at_ms;
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let hello_ping = hello_ping.expect("connected status after HELLO");
        // Past the throttle gap (50ms in tests), still inside the
        // 200ms test heartbeat timeout.
        std::thread::sleep(Duration::from_millis(80));
        client.send_line(&envelope("ping-1", "PING", "tok-test-32byte-session", "{}"));
        let pong = client.read_line().expect("PONG line");
        assert!(pong.contains("\"PONG\""), "{pong}");
        let mut refreshed = None;
        for _ in 0..50 {
            let connected: Vec<_> =
                sink.statuses().into_iter().filter(|s| s.connected).collect();
            if connected.len() >= 2 {
                refreshed = connected.last().cloned();
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let refreshed = refreshed.expect("PING emits a fresh connected status");
        assert_eq!(refreshed.account_login.as_deref(), Some("123456"));
        assert_eq!(refreshed.ea_version.as_deref(), Some("1.0.0"));
        assert!(
            refreshed.last_ping_at_ms.unwrap_or(0) > hello_ping,
            "lastPingAtMs must advance on PING: {:?} vs {hello_ping}",
            refreshed.last_ping_at_ms
        );
        // PING still never forwarded as a message (only HELLO was).
        assert_eq!(sink.messages().len(), 1);
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn wrong_auth_closes_and_is_not_forwarded() {
        let (server, sink, session_path, port) = start_test_server("auth");
        let mut client = TestClient::connect(port);
        client.send_line(&envelope("x-1", "PING", "wrong-token", "{}"));
        let line = client.read_line().expect("ERROR line");
        let value: serde_json::Value = serde_json::from_str(&line).expect("ERROR is JSON");
        assert_eq!(value.get("type").and_then(|v| v.as_str()), Some("ERROR"));
        assert_eq!(
            value.get("code").and_then(|v| v.as_str()),
            Some("AUTH_FAILED")
        );
        // Connection closed by the server afterwards.
        assert!(client.is_closed() || client.read_line().is_none(), "socket closed");
        assert!(sink.messages().is_empty(), "bad-auth line never forwarded");
        assert!(
            sink.statuses().iter().any(|s| !s.connected && s.reason.as_deref() == Some("AUTH_FAILED")),
            "AUTH_FAILED status emitted"
        );
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn wrong_protocol_version_closes() {
        let (server, _sink, session_path, port) = start_test_server("version");
        let mut client = TestClient::connect(port);
        client.send_line("{\"protocol\":2,\"id\":\"v1\",\"type\":\"PING\",\"auth\":\"tok-test-32byte-session\",\"payload\":{}}");
        let line = client.read_line().expect("ERROR line");
        assert!(line.contains("VERSION_MISMATCH"), "{line}");
        assert!(client.is_closed() || client.read_line().is_none(), "socket closed");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn oversize_line_closes_connection() {
        let (server, sink, session_path, port) = start_test_server("oversize");
        let mut client = TestClient::connect(port);
        // 70KB of payload inside a valid-looking envelope: over the cap.
        let big = "x".repeat(70_000);
        client.send_line(&format!(
            "{{\"protocol\":1,\"id\":\"big\",\"type\":\"PING\",\"auth\":\"tok-test-32byte-session\",\"payload\":{{\"pad\":\"{big}\"}}}}"
        ));
        // Server closes without answering.
        assert!(client.is_closed() || client.read_line().is_none(), "socket closed");
        assert!(sink.messages().is_empty(), "oversize line never forwarded");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn second_connection_gets_already_connected() {
        let (server, _sink, session_path, port) = start_test_server("second");
        let mut first = TestClient::connect(port);
        first.send_line(&envelope("h1", "HELLO", "tok-test-32byte-session", "{\"eaVersion\":\"1.0.0\",\"accountLogin\":1,\"terminalBuild\":1,\"port\":17342}"));
        // Give the server a moment to register the first connection.
        std::thread::sleep(Duration::from_millis(100));
        let mut second = TestClient::connect(port);
        let line = second.read_line().expect("ERROR line");
        assert!(line.contains("ALREADY_CONNECTED"), "{line}");
        assert!(second.is_closed() || second.read_line().is_none(), "second socket closed");
        // First connection still works.
        first.send_line(&envelope("ping-2", "PING", "tok-test-32byte-session", "{}"));
        let pong = first.read_line().expect("PONG on first connection");
        assert!(pong.contains("PONG"), "{pong}");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn heartbeat_timeout_closes_silent_connection() {
        // cfg(test) heartbeat timeout is 200ms — the test waits for the
        // close (read timeout is 500ms, so allow a few seconds).
        let (server, sink, session_path, port) = start_test_server("heartbeat");
        let mut client = TestClient::connect(port);
        client.send_line(&envelope(
            "h1",
            "HELLO",
            "tok-test-32byte-session",
            "{\"eaVersion\":\"1.0.0\",\"accountLogin\":1,\"terminalBuild\":1,\"port\":17342}",
        ));
        // Stay silent: no PING, no further lines.
        let mut closed = false;
        for _ in 0..50 {
            if client.is_closed() {
                closed = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        assert!(closed, "silent connection must be closed by heartbeat timeout");
        let timeout_status = sink
            .statuses()
            .into_iter()
            .find(|s| !s.connected && s.reason.as_deref() == Some("HEARTBEAT_TIMEOUT"));
        assert!(timeout_status.is_some(), "HEARTBEAT_TIMEOUT status emitted");
        server.stop();
        cleanup(&session_path);
    }

    #[test]
    fn concurrent_sends_arrive_intact() {
        // E7 (S3 PR C): 8 threads x 25 sends dong thoi — moi dong toi
        // EA phai la JSON hop le, du 200 dong, khong dong nao xen byte.
        // (Truoc E7, 2 write_all dong thoi co the xen nhau tren socket.)
        let (server, _sink, session_path, port) = start_test_server("concurrent-send");
        let mut client = TestClient::connect(port);
        client.send_line(&envelope(
            "h1",
            "HELLO",
            "tok-test-32byte-session",
            "{\"eaVersion\":\"1.0.0\",\"accountLogin\":1,\"terminalBuild\":1,\"port\":17342}",
        ));
        // Dong bo (G8 — chi sua TEST, khong doi code lock production):
        // cho server accept + xu ly xong 1 dong truoc khi spawn sender.
        // PONG chi tra ve sau khi on_accept da set writer, nen moi
        // send() sau diem nay deu thay writer. Khong co diem nay,
        // sender co the goi send() truoc khi accept xong -> panic
        // EA_NOT_CONNECTED (CI do — race, khong phai loi lock).
        client.send_line(&envelope("ping-sync", "PING", "tok-test-32byte-session", "{}"));
        let pong = client.read_line().expect("PONG line (sync point)");
        let pong_value: serde_json::Value =
            serde_json::from_str(&pong).expect("PONG is JSON");
        assert_eq!(
            pong_value.get("type").and_then(|v| v.as_str()),
            Some("PONG"),
            "sync point must be PONG, got {pong}"
        );
        let mut handles = Vec::new();
        for t in 0..8 {
            let s = Arc::clone(&server);
            handles.push(std::thread::spawn(move || {
                for i in 0..25 {
                    let id = format!("t{t}-m{i}");
                    let msg = format!(
                        "{{\"protocol\":1,\"id\":\"{id}\",\"type\":\"GET_ACCOUNT\",\"auth\":\"tok-test-32byte-session\",\"payload\":{{}}}}"
                    );
                    s.send(msg).expect("concurrent send");
                }
            }));
        }
        for h in handles {
            h.join().expect("sender thread");
        }
        let mut seen = std::collections::HashSet::new();
        for _ in 0..200 {
            let line = client.read_line().expect("EA receives all 200 lines");
            let value: serde_json::Value =
                serde_json::from_str(&line).expect("each line is valid JSON");
            let id = value
                .get("id")
                .and_then(|v| v.as_str())
                .expect("line has id")
                .to_string();
            assert!(seen.insert(id.clone()), "duplicate id {id}");
        }
        assert_eq!(seen.len(), 200, "all 200 distinct lines arrived intact");
        server.stop();
        cleanup(&session_path);
    }
}
