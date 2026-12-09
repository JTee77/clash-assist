//! Windows CLI shim must capture stdout from a Windows-subsystem process.
//!
//! `cargo test --lib` does not write `target/debug/cli_stdio_probe.exe`.
//! Cargo sets `CARGO_BIN_EXE_cli_stdio_probe` only while building this
//! integration test, after it has produced that binary.

#[cfg(windows)]
#[test]
fn shim_captures_windows_subsystem_stdout_and_exit_code() {
    use std::path::PathBuf;
    use std::process::{Command, Stdio};

    let raw = env!("CARGO_BIN_EXE_cli_stdio_probe");
    let probe = PathBuf::from(raw.strip_prefix(r"\\?\").unwrap_or(raw));
    let dir = std::env::temp_dir().join(format!(
        "ca-shim-stdio-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    let _ = std::fs::remove_dir_all(&dir);
    clash_assist_lib::cli_win_shim_test::install_at(&dir, &probe.display().to_string(), "")
        .expect("install shim");
    let ps1 = dir.join("clash-assist.ps1");
    // `Command::new(the.cmd)` makes cmd.exe exit 5 with empty pipes (Rust's
    // batch launcher). The .cmd only forwards to this script; run that script
    // the same way the passing quote test does. The .cmd text is checked in
    // the library unit tests.
    let out = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&ps1)
        .arg("check")
        .arg("node")
        .arg("香港 01")
        .env("CA_PROBE_EXIT", "4")
        .stdin(Stdio::null())
        .output()
        .expect("powershell shim");
    let stdout = String::from_utf8_lossy(&out.stdout);
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(
        stdout.contains("[\"--cli\",\"check\",\"node\",\"香港 01\"]")
            || stdout.contains("[\"--cli\", \"check\", \"node\", \"香港 01\"]"),
        "stdout={stdout:?} stderr={stderr:?} code={:?}",
        out.status.code()
    );
    assert!(
        stderr.contains("probe-stderr"),
        "stderr={stderr:?} stdout={stdout:?}"
    );
    assert_eq!(out.status.code(), Some(4), "stderr={stderr:?}");
    let _ = std::fs::remove_dir_all(&dir);
}
