//! The tools of an investigation, for a skill that grants them (the
//! Reverse engineer skill): the case file, binary analysis, the debugger and
//! the tracer.

use std::path::Path;
use std::sync::Arc;

use rusty_protocol::tools::ExecutionPolicy;
use rusty_tool_api::SimpleToolRegistry;

use super::register_tool;

/// Tools that ask the user before every call: starting the debugger or the
/// tracer runs a program (or attaches to one), so the user sees what, with
/// which arguments, and where.
pub(super) const ASK_TOOLS: &[&str] = &[
    rusty_tool_debug::DEBUG_START_TOOL,
    rusty_tool_trace::TRACE_START_TOOL,
];

/// Registers the case file (`investigation`) and the debugger (`debug_start`,
/// `debug`) when the session's policy grants them. The core policy still
/// decides: the debugger also needs the command grants, in Execute mode.
pub(super) fn register(
    registry: &SimpleToolRegistry,
    policy: Option<&ExecutionPolicy>,
    workspace: &Path,
) {
    if grants(policy, "investigation") {
        // One per session: it remembers which case the session (and the
        // subagents it spawns) is working.
        let tool =
            rusty_investigation::InvestigationTool::new(workspace.join(".rusty/investigations"));
        register_tool(registry, Arc::new(tool));
    }
    if grants(policy, "binary") {
        // Reads executables, never runs them: subagents may use it too.
        register_tool(
            registry,
            Arc::new(rusty_tool_binary::BinaryTool::new(workspace)),
        );
    }
    // The debugger and the tracer share one live target: one program runs
    // under them at a time.
    let live = rusty_tool_api::LiveTarget::new();
    if grants(policy, "debug") {
        // The two share the one debug session; it ends with the session.
        let (start, debug) =
            rusty_tool_debug::debug_tools_sharing(workspace.to_path_buf(), live.clone());
        register_tool(registry, Arc::new(start));
        register_tool(registry, Arc::new(debug));
    }
    if grants(policy, "trace") {
        let (start, trace) = rusty_tool_trace::trace_tools(workspace, live);
        register_tool(registry, Arc::new(start));
        register_tool(registry, Arc::new(trace));
    }
}

fn grants(policy: Option<&ExecutionPolicy>, grant: &str) -> bool {
    policy.is_some_and(|policy| policy.enabled_tools.iter().any(|tool| tool == grant))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusty_protocol::tools::ExecutionMode;

    fn policy(tools: &[&str]) -> ExecutionPolicy {
        ExecutionPolicy {
            mode: ExecutionMode::Execute,
            enabled_tools: tools.iter().map(|tool| tool.to_string()).collect(),
            allowed_mcp_servers: vec![],
        }
    }

    fn names(policy: Option<&ExecutionPolicy>) -> Vec<String> {
        let registry = SimpleToolRegistry::new();
        register(&registry, policy, Path::new("/w"));
        let mut names: Vec<String> = registry.descriptors().into_iter().map(|d| d.name).collect();
        names.sort();
        names
    }

    #[test]
    fn each_tool_comes_only_with_a_skill_that_grants_it() {
        assert!(names(None).is_empty());
        assert!(names(Some(&policy(&["read_file", "run_command"]))).is_empty());
        assert_eq!(names(Some(&policy(&["investigation"]))), ["investigation"]);
        assert_eq!(
            names(Some(&policy(&["investigation", "debug"]))),
            ["debug", "debug_start", "investigation"]
        );
        assert_eq!(names(Some(&policy(&["binary"]))), ["binary"]);
        assert_eq!(names(Some(&policy(&["trace"]))), ["trace", "trace_start"]);
    }

    #[test]
    fn only_starting_a_program_asks() {
        assert_eq!(ASK_TOOLS, ["debug_start", "trace_start"]);
    }
}
