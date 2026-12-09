//! Ctrl+C / break / console-close decision for the Windows CLI.
//!
//! Pure so it can be tested without a console. The Windows handler in
//! `cli_console` applies the result; macOS keeps its own `sigaction` path.
//! macOS 正式构建不引用本模块（handler 不编译），单测仍然覆盖。
#![cfg_attr(not(any(windows, test)), allow(dead_code))]

/// What the console handler should do for one event.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CtrlAction {
    /// Not a termination event. Leave the process alone.
    Ignore,
    /// First termination event: ask the hidden window to stop and switch back.
    Graceful,
    /// Second termination event: exit 130 immediately, without switching back.
    ForceExit,
}

/// Events the Windows console can deliver. `Close` also covers logoff / shutdown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CtrlEvent {
    C,
    Break,
    Close,
    Other,
}

/// Same counter rule as the macOS handler: the first C / break / close is graceful,
/// and any later one of those exits 130. Other events do not consume the counter.
pub fn ctrl_action(event: CtrlEvent, prior_signals: usize) -> CtrlAction {
    match event {
        CtrlEvent::C | CtrlEvent::Break | CtrlEvent::Close => {
            if prior_signals >= 1 {
                CtrlAction::ForceExit
            } else {
                CtrlAction::Graceful
            }
        }
        CtrlEvent::Other => CtrlAction::Ignore,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn first_signal_is_graceful_and_the_second_forces_exit() {
        for event in [CtrlEvent::C, CtrlEvent::Break, CtrlEvent::Close] {
            assert_eq!(ctrl_action(event, 0), CtrlAction::Graceful);
            assert_eq!(ctrl_action(event, 1), CtrlAction::ForceExit);
            assert_eq!(ctrl_action(event, 4), CtrlAction::ForceExit);
        }
    }

    #[test]
    fn unrelated_events_do_not_count() {
        assert_eq!(ctrl_action(CtrlEvent::Other, 0), CtrlAction::Ignore);
        assert_eq!(ctrl_action(CtrlEvent::Other, 3), CtrlAction::Ignore);
    }
}
