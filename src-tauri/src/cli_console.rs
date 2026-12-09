//! Windows console attach for `--cli`.
//!
//! Release builds are the Windows subsystem, so a parent `cmd` does not hand
//! them a stdout handle. When a shim (or any parent) already passed a pipe,
//! leave that handle alone. Otherwise attach to the parent console and point
//! stdout / stderr at `CONOUT$`. Ctrl+C is delivered only after `AttachConsole`.

use std::io::{self, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;

use windows_sys::Win32::Foundation::{GENERIC_READ, GENERIC_WRITE, HANDLE, INVALID_HANDLE_VALUE};
use windows_sys::Win32::Storage::FileSystem::{
    CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
};
use windows_sys::Win32::System::Console::{
    AllocConsole, AttachConsole, GetStdHandle, SetConsoleCtrlHandler, SetStdHandle,
    ATTACH_PARENT_PROCESS, CTRL_BREAK_EVENT, CTRL_C_EVENT, CTRL_CLOSE_EVENT, CTRL_LOGOFF_EVENT,
    CTRL_SHUTDOWN_EVENT, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE,
};

use crate::cli_ctrl::{ctrl_action, CtrlAction, CtrlEvent};

const GRACE_SECS: u64 = 90;
const FORCE_MSG: &str =
    "\n再次收到中断：立即退出（没有切回原节点，请到代理软件里确认当前节点）。\n";

static SIGNALS: AtomicUsize = AtomicUsize::new(0);
static INSTALLED: AtomicBool = AtomicBool::new(false);

pub fn abort_requested() -> bool {
    SIGNALS.load(Ordering::SeqCst) > 0
}

fn event_of(ctrl: u32) -> CtrlEvent {
    match ctrl {
        CTRL_C_EVENT => CtrlEvent::C,
        CTRL_BREAK_EVENT => CtrlEvent::Break,
        CTRL_CLOSE_EVENT | CTRL_LOGOFF_EVENT | CTRL_SHUTDOWN_EVENT => CtrlEvent::Close,
        _ => CtrlEvent::Other,
    }
}

unsafe extern "system" fn on_ctrl(ctrl: u32) -> i32 {
    let event = event_of(ctrl);
    if matches!(event, CtrlEvent::Other) {
        return 0;
    }
    let prev = SIGNALS.fetch_add(1, Ordering::SeqCst);
    match ctrl_action(event, prev) {
        CtrlAction::ForceExit => {
            eprint!("{FORCE_MSG}");
            let _ = io::stderr().flush();
            std::process::exit(130);
        }
        CtrlAction::Graceful | CtrlAction::Ignore => 1,
    }
}

/// Install the handler and the 90s watchdog once. Safe to call again.
pub fn install_ctrl_handler() {
    if INSTALLED.swap(true, Ordering::SeqCst) {
        return;
    }
    // SAFETY: `on_ctrl` is `extern "system"`, only uses atomics / stdio / exit,
    // and stays alive for the process. `TRUE` (1) adds the handler.
    let ok = unsafe { SetConsoleCtrlHandler(Some(on_ctrl), 1) };
    if ok == 0 {
        eprintln!("cli: 安装控制台中断处理失败，Ctrl+C 将直接结束进程");
    }
    std::thread::spawn(|| {
        while !abort_requested() {
            std::thread::sleep(Duration::from_millis(100));
        }
        eprintln!(
            "收到中断信号：正在停止（切换过节点的会先切回原节点，最多等 {GRACE_SECS} 秒；再按一次 Ctrl+C 立即退出，不切回）…"
        );
        std::thread::sleep(Duration::from_secs(GRACE_SECS));
        eprintln!("等待切回超时（{GRACE_SECS} 秒），强制退出。请到代理软件里确认当前节点。");
        std::process::exit(130);
    });
}

fn handle_usable(h: HANDLE) -> bool {
    !h.is_null() && h != INVALID_HANDLE_VALUE
}

fn open_conout() -> Option<HANDLE> {
    let name: Vec<u16> = "CONOUT$\0".encode_utf16().collect();
    // SAFETY: `name` is a NUL-terminated wide string. The returned handle is
    // stored with `SetStdHandle` and owned by the process for the rest of its life.
    let h = unsafe {
        CreateFileW(
            name.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_ATTRIBUTE_NORMAL,
            std::ptr::null_mut(),
        )
    };
    handle_usable(h).then_some(h)
}

fn ensure_std(which: u32) {
    // SAFETY: `which` is STD_OUTPUT_HANDLE or STD_ERROR_HANDLE.
    let current = unsafe { GetStdHandle(which) };
    if handle_usable(current) {
        return;
    }
    if let Some(h) = open_conout() {
        // SAFETY: `h` is a live `CONOUT$` handle from `CreateFileW`.
        unsafe { SetStdHandle(which, h) };
    }
}

/// Call once, before any Rust stdout use, and only in CLI mode.
pub fn prepare() {
    // SAFETY: reading the process standard handles. No handle is closed here.
    let out_ok = handle_usable(unsafe { GetStdHandle(STD_OUTPUT_HANDLE) });
    let err_ok = handle_usable(unsafe { GetStdHandle(STD_ERROR_HANDLE) });
    if !out_ok || !err_ok {
        // SAFETY: attaching the process to an existing console, or allocating one
        // when there is no parent console (Explorer). Neither call frees a handle.
        let attached = unsafe { AttachConsole(ATTACH_PARENT_PROCESS) } != 0;
        if !attached {
            unsafe { AllocConsole() };
        }
        if !out_ok {
            ensure_std(STD_OUTPUT_HANDLE);
        }
        if !err_ok {
            ensure_std(STD_ERROR_HANDLE);
        }
    } else {
        // Inherited pipes stay in place. Attach only so Ctrl+C reaches this process.
        unsafe { AttachConsole(ATTACH_PARENT_PROCESS) };
    }
    install_ctrl_handler();
}
