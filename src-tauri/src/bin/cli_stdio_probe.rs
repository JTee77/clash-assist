//! Windows-subsystem stand-in used by CLI shim tests.
//!
//! Not a product binary and not bundled by Tauri. It prints argv as one JSON
//! line, writes a stderr marker, and exits with `CA_PROBE_EXIT` (default 0),
//! so tests can prove the shim captures stdout from a GUI-subsystem process
//! without starting Clash or the WebView.

#![cfg_attr(windows, windows_subsystem = "windows")]

use std::io::Write;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code: i32 = std::env::var("CA_PROBE_EXIT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    let line = serde_json::to_string(&args).unwrap_or_else(|_| "[]".into());
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "{line}");
    let _ = out.flush();
    let mut err = std::io::stderr().lock();
    let _ = writeln!(err, "probe-stderr");
    let _ = err.flush();
    std::process::exit(code);
}
