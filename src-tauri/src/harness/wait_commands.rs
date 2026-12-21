//! Waking an `agent_wait` from the IDE: the "Check now" button, and a
//! background job that finished while the agent waits. Waits are found by
//! their tool call id, whichever session (chat, sub-agent, workflow step)
//! runs them -- see `rusty_runtime::wait_tool`.

use rusty_runtime::wait_tool::{self, WakeReason};

/// Wakes the wait running as tool call `call_id`. Without `event` it is a
/// "Check now": a timed wait ends, a wait with a check runs it at once. With
/// `event` the wait ends and tells the agent what happened. False when no
/// such wait is running (it already ended).
#[tauri::command]
pub fn harness_wake_wait(call_id: String, event: Option<String>) -> bool {
    wait_tool::wake(&call_id, reason(event))
}

fn reason(event: Option<String>) -> WakeReason {
    match event.map(|event| event.trim().to_owned()) {
        Some(event) if !event.is_empty() => WakeReason::Event(event),
        _ => WakeReason::CheckNow,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_event_means_check_now() {
        assert_eq!(reason(None), WakeReason::CheckNow);
        assert_eq!(reason(Some("  ".into())), WakeReason::CheckNow);
        assert_eq!(
            reason(Some("background job-1 finished".into())),
            WakeReason::Event("background job-1 finished".into())
        );
    }

    #[test]
    fn waking_a_wait_that_is_not_running_says_so() {
        assert!(!harness_wake_wait("no-such-call".into(), None));
    }
}
