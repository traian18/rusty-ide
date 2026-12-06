//! Tauri commands mirroring rusty-core's own RPC surface
//! (`rusty-protocol/src/rpc.rs`), registered in `lib.rs`'s
//! `invoke_handler!` list next to the VFS commands. Every command is a
//! thin wrapper around `HarnessState`'s own async methods (`session.rs`),
//! which stay callable -- and unit-testable -- without a Tauri runtime.

use tauri::ipc::Channel;
use tauri::State;

use super::recipe::{mcp_config_from_spec, SessionRecipe};
use super::session::SessionSnapshotWire;
use super::{BridgeEvent, HarnessState};
use rusty_tool_api::ToolExecutor;

#[derive(serde::Serialize)]
pub struct HarnessHello {
    pub protocol_version: u32,
    pub capabilities: Vec<&'static str>,
}

fn parse_session_id(value: &str) -> Result<rusty_protocol::ids::SessionId, String> {
    value
        .parse()
        .map_err(|_| format!("invalid session id: {value}"))
}

#[tauri::command]
pub fn harness_hello() -> HarnessHello {
    HarnessHello {
        protocol_version: rusty_protocol::rpc::PROTOCOL_VERSION,
        // Policy-bearing requests refuse an older bridge rather than silently
        // dropping permissions when the frontend and native build differ.
        capabilities: vec!["pause_resume", "execution_policy"],
    }
}

#[tauri::command]
pub async fn harness_create_session(
    app: tauri::AppHandle,
    state: State<'_, HarnessState>,
    repositories: State<'_, crate::repository::RepositoryState>,
    mut recipe: SessionRecipe,
) -> Result<String, String> {
    // Repository documentation reads the published index of each repository a request is about.
    if recipe.repository_context.is_some() {
        recipe.repository_state = Some((*repositories).clone());
    }
    if recipe.integration == "github-copilot" {
        super::copilot_oauth::configure_recipe(
            super::copilot_oauth::credential_path(&app)?,
            &mut recipe,
        )?;
    }
    // Provider inference and tool authorization belong to the harness.
    let session_id = state.create_session(recipe).await?;
    Ok(session_id.to_string())
}

/// Hands this session's buffered events to `on_event`, one Tauri `Channel`
/// message per `BridgeEvent`. Errors if this session already has a
/// subscriber (`HarnessState::take_inbox`) -- a session's inbox can only
/// be taken once, matching the contract's one-subscriber-per-run
/// expectation.
#[tauri::command]
pub async fn harness_subscribe(
    state: State<'_, HarnessState>,
    session_id: String,
    on_event: Channel<BridgeEvent>,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    let mut inbox = state.take_inbox(session_id)?;
    tokio::spawn(async move {
        while let Some(event) = inbox.recv().await {
            if on_event.send(event).is_err() {
                // The frontend side of the channel is gone (window
                // closed, listener torn down) -- stop forwarding.
                break;
            }
        }
    });
    Ok(())
}

#[tauri::command]
pub async fn harness_mutate(
    state: State<'_, HarnessState>,
    session_id: String,
    command: rusty_protocol::rpc::MutationCommand,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    state.mutate(session_id, command).await
}

/// Delivers the IDE's answer for a previously issued `HostToolCall`.
/// `ok: false` treats `output` as the failure message when it's a JSON
/// string, or falls back to a generic message for any other JSON shape.
/// `hints` are facts for the harness (a guideline violation, a delivered
/// approach guide) that the model never sees.
#[tauri::command]
pub fn harness_host_tool_result(
    state: State<'_, HarnessState>,
    session_id: String,
    call_id: String,
    ok: bool,
    output: serde_json::Value,
    hints: Option<Vec<rusty_protocol::tools::ToolHint>>,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    let result = if ok {
        Ok(output)
    } else {
        Err(output
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(|| "host tool call failed".to_string()))
    };
    state.host_tool_result(session_id, &call_id, result, hints.unwrap_or_default())
}

/// Delivers one interim `ExecutionEvent` for a still-open `HostExecuteCall`
/// (`HostExecutionBackend::execute`'s streaming counterpart to
/// `harness_host_tool_result`).
#[tauri::command]
pub fn harness_host_execute_event(
    state: State<'_, HarnessState>,
    session_id: String,
    call_id: String,
    event: rusty_protocol::backend::ExecutionEvent,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    state.host_execute_event(session_id, &call_id, event)
}

/// Delivers the terminal result for a `HostExecuteCall`. Mirrors
/// `harness_host_tool_result`'s flattened `ok`/payload shape rather than a
/// tagged union, since JSON's boolean `ok` doesn't line up with serde's
/// string-tagged enum discriminant.
#[tauri::command]
pub fn harness_host_execute_result(
    state: State<'_, HarnessState>,
    session_id: String,
    call_id: String,
    ok: bool,
    result: Option<rusty_protocol::backend::ExecutionResult>,
    error: Option<rusty_protocol::backend::ExecutionError>,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    let outcome: Result<
        rusty_protocol::backend::ExecutionResult,
        rusty_protocol::backend::ExecutionError,
    > = if ok {
        result.ok_or_else(|| rusty_protocol::backend::ExecutionError::BackendError {
            message: "harness_host_execute_result: ok=true but no result given".to_string(),
            code: "HOST_EXECUTE_MISSING_RESULT".to_string(),
        })
    } else {
        Err(
            error.unwrap_or_else(|| rusty_protocol::backend::ExecutionError::BackendError {
                message: "host execute call failed".to_string(),
                code: "HOST_EXECUTE_FAILED".to_string(),
            }),
        )
    };
    state.host_execute_result(session_id, &call_id, outcome)
}

#[tauri::command]
pub fn harness_snapshot(
    state: State<'_, HarnessState>,
    session_id: String,
) -> Result<SessionSnapshotWire, String> {
    let session_id = parse_session_id(&session_id)?;
    state.session_snapshot(session_id)
}

/// The compaction lifecycle events the open session retained after `cursor` (`0`: all of
/// them), for a chat that holds a finish whose start it never received.
#[tauri::command]
pub fn harness_recover_lifecycle(
    state: State<'_, HarnessState>,
    session_id: String,
    cursor: u64,
) -> Result<super::LifecycleRecoveryWire, String> {
    let session_id = parse_session_id(&session_id)?;
    Ok(state.recover_lifecycle(session_id, cursor))
}

#[tauri::command]
pub async fn harness_close_session(
    state: State<'_, HarnessState>,
    session_id: String,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    state.close_session(session_id).await
}

#[tauri::command]
pub async fn harness_list_providers(
    state: State<'_, HarnessState>,
) -> Result<Vec<rusty_engine::ProviderDescriptor>, String> {
    let harness = state.harness().await;
    super::session::list_providers(&harness)
}

#[tauri::command]
pub async fn harness_list_models(
    state: State<'_, HarnessState>,
    provider: String,
    refresh: bool,
) -> Result<Vec<rusty_engine::ModelDescriptor>, String> {
    let harness = state.harness().await;
    super::session::list_models(&harness, &provider, refresh).await
}

/// On-demand "is this provider currently authenticated" check -- see
/// `managed_auth.rs`'s own doc comment for why this doesn't go through
/// `Harness::provider_health`.
#[tauri::command]
pub async fn managed_auth_status(
    app: tauri::AppHandle,
    state: State<'_, HarnessState>,
    provider: String,
) -> Result<super::managed_auth::LoginState, String> {
    super::managed_auth::check_status(&app, &state.managed_auth, &provider).await
}

/// Starts a login attempt in the background and returns immediately --
/// the frontend polls `managed_auth_login_status` for progress, matching
/// the existing sidecar-backed Copilot/Codex login cards' own
/// polling UX.
#[tauri::command]
pub async fn managed_auth_start_login(
    app: tauri::AppHandle,
    state: State<'_, HarnessState>,
    provider: String,
) -> Result<(), String> {
    super::managed_auth::start_login(app, state.managed_auth.clone(), provider)
}

#[tauri::command]
pub fn managed_auth_login_status(
    state: State<'_, HarnessState>,
    provider: String,
) -> super::managed_auth::LoginState {
    state.managed_auth.get(&provider)
}

#[tauri::command]
pub async fn managed_auth_logout(
    app: tauri::AppHandle,
    state: State<'_, HarnessState>,
    provider: String,
) -> Result<(), String> {
    super::managed_auth::logout(&app, &state.managed_auth, &provider).await
}

#[tauri::command]
pub async fn managed_auth_submit_code(
    state: State<'_, HarnessState>,
    provider: String,
    code: String,
) -> Result<(), String> {
    state.managed_auth.send_input(&provider, code).await
}

#[tauri::command]
pub fn managed_auth_cancel_login(
    state: State<'_, HarnessState>,
    provider: String,
) -> Result<(), String> {
    state.managed_auth.cancel_login(&provider);
    Ok(())
}

/// Subscription quota for a managed-auth provider, read from its own
/// vendored CLI -- see `managed_quota.rs`. Restores what the removed Node
/// sidecar's `/llm/quota` route used to answer.
#[tauri::command]
pub async fn managed_auth_quota(
    app: tauri::AppHandle,
    provider: String,
) -> Result<super::managed_quota::ManagedQuota, String> {
    super::managed_quota::fetch_quota(&app, &provider).await
}

/// Account-aware model catalog from the managed provider's own runtime.
#[tauri::command]
pub async fn managed_auth_models(
    app: tauri::AppHandle,
    provider: String,
) -> Result<Vec<super::managed_models::ManagedModel>, String> {
    super::managed_models::fetch_models(&app, &provider).await
}

/// Context limits for models whose provider reports none, checked against LiteLLM at most once
/// a day; `None` when there is no copy yet and none could be fetched.
#[tauri::command]
pub async fn model_limits(app: tauri::AppHandle) -> Option<super::model_limits::ModelLimits> {
    super::model_limits::model_limits(&app).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpTestResult {
    pub tool_count: usize,
    pub tools: Vec<String>,
}

/// Sidecar-removal Phase 7b: the direct replacement for the sidecar's own
/// `POST /mcp/test` route (`mcpTestService.ts` -- the ONLY thing that ever
/// implemented `HarnessControlPlane.testMcp`). Reuses the exact same
/// `rusty_tool_mcp::connect_and_discover` call `recipe.rs`'s own
/// `register_mcp_servers` (Phase 6) already makes at session-build time --
/// connect, list the server's tools, report the real result. `server` is
/// already the SDK's `McpServerSpec` shape (the frontend maps the richer
/// `McpServerConfig` -- transport.type/auth -- into it via
/// `mcpServerMapping.ts` before invoking, same conversion `recipe.rs`
/// itself relies on for a session's own `mcp_servers` list, so an
/// unsupported transport/auth kind is rejected client-side with a clear
/// reason before this command is ever called).
#[tauri::command]
pub async fn mcp_test_connection(
    server: rusty_protocol::mcp::McpServerSpec,
) -> Result<McpTestResult, String> {
    let config = mcp_config_from_spec(server);
    if let rusty_engine::McpTransportConfig::Stdio { command, env, .. } = &config.transport {
        let path = env
            .get("PATH")
            .cloned()
            .or_else(|| std::env::var("PATH").ok())
            .unwrap_or_default();
        if !super::user_path::resolves_on(command, &path) {
            return Err(format!(
                "`{command}` was not found on your PATH. Install it, or set the server's command to the \
                 executable's full path. (Searched: {path})"
            ));
        }
    }
    let executors = rusty_tool_mcp::connect_and_discover(&config)
        .await
        .map_err(|error| error.to_string())?;
    let tools: Vec<String> = executors
        .iter()
        .map(|executor| executor.descriptor().name)
        .collect();
    Ok(McpTestResult {
        tool_count: tools.len(),
        tools,
    })
}

#[derive(Debug, serde::Serialize)]
pub struct WebFetchContent {
    pub content_type: String,
    pub content: String,
}

/// Fetches a page for IDE-side host tools (`web_extract`) through the exact
/// executor behind the model's own `web_fetch`, so both share its SSRF
/// guard, redirect refusal, timeout, response-size cap, and HTML-to-text
/// conversion. The page is returned to the IDE only, never to a model.
#[tauri::command]
pub async fn harness_web_fetch(url: String) -> Result<WebFetchContent, String> {
    let result = rusty_tool_web::FetchTool::new()
        .execute(
            rusty_tool_api::ToolInput {
                arguments: serde_json::json!({ "url": url }),
            },
            rusty_tool_api::CancellationToken::new(),
        )
        .await
        .map_err(|error| format!("{error:?}"))?;
    let field = |name: &str| {
        result
            .output
            .get(name)
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string()
    };
    if result.is_error {
        return Err(field("error"));
    }
    Ok(WebFetchContent {
        content_type: field("content_type"),
        content: field("content"),
    })
}

#[cfg(test)]
mod web_fetch_tests {
    use super::*;

    #[tokio::test]
    async fn applies_the_web_fetch_safety_rules() {
        let loopback = harness_web_fetch("http://127.0.0.1:9/".to_string()).await;
        assert!(loopback.unwrap_err().contains("disallowed address"));
        let scheme = harness_web_fetch("file:///etc/passwd".to_string()).await;
        assert!(scheme.unwrap_err().contains("unsupported scheme"));
    }
}

#[cfg(test)]
mod mcp_test_connection_tests {
    use super::*;

    #[tokio::test]
    async fn reports_a_clear_error_instead_of_panicking_for_an_unreachable_server() {
        let spec = rusty_protocol::mcp::McpServerSpec {
            name: "broken".to_string(),
            transport: None,
            command: "definitely-not-a-real-command-rusty-test-fixture".to_string(),
            args: Vec::new(),
            env: std::collections::HashMap::new(),
            cwd: None,
            request_timeout_secs: None,
        };
        let result = mcp_test_connection(spec).await;
        assert!(
            result.is_err(),
            "an unreachable stdio command should report a clear error, not succeed"
        );
    }
}

// Behavior canvas: live validation of `.rusty/profiles/*.json` and
// `.rusty/workflows/*.json` documents against rusty-core's own compilers.
// Pure functions of their arguments -- the frontend owns the files.

#[tauri::command]
pub fn behavior_validate_profile(
    document: serde_json::Value,
    library: Vec<serde_json::Value>,
) -> Vec<rusty_engine::validation::Issue> {
    rusty_engine::validation::validate_profile(&document, &library)
}

#[tauri::command]
pub fn behavior_validate_workflow(
    document: serde_json::Value,
    profiles: Vec<serde_json::Value>,
) -> Vec<rusty_engine::validation::Issue> {
    rusty_engine::validation::validate_orchestration(&document, &profiles)
}

#[tauri::command]
pub async fn harness_start_workflow(
    state: State<'_, HarnessState>,
    session_id: String,
    input: serde_json::Value,
    checkpoint: Option<rusty_engine::OrchestrationRunState>,
    options: Option<super::workflow::WorkflowStartOptions>,
) -> Result<String, String> {
    let session_id = parse_session_id(&session_id)?;
    state
        .start_workflow_from_checkpoint(session_id, input, checkpoint, options.unwrap_or_default())
        .await
}

#[tauri::command]
pub async fn harness_configure_step_execution(
    state: State<'_, HarnessState>,
    session_id: String,
    step_session_id: String,
    params: rusty_protocol::backend::ExecutionParams,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    let step_session = parse_session_id(&step_session_id)?;
    state
        .configure_step_execution(session_id, step_session, params)
        .await
}

#[tauri::command]
pub async fn harness_workflow_control(
    state: State<'_, HarnessState>,
    session_id: String,
    control: super::workflow::WorkflowControl,
) -> Result<(), String> {
    let session_id = parse_session_id(&session_id)?;
    state.workflow_control(session_id, control).await
}

/// The running workflow's state (finished steps' outputs included). With
/// `after_step` it waits briefly for that step to settle first.
#[tauri::command]
pub async fn harness_workflow_state(
    state: State<'_, HarnessState>,
    session_id: String,
    after_step: Option<String>,
) -> Result<serde_json::Value, String> {
    let session_id = parse_session_id(&session_id)?;
    state.workflow_state(session_id, after_step).await
}

/// Every workflow and profile the workspace at `root_path` can use (the
/// built-ins without one), read afresh: see `catalog.rs`.
#[tauri::command]
pub fn behavior_catalog(root_path: Option<String>) -> super::catalog::Catalog {
    super::catalog::Catalog::load(root_path.as_deref().map(std::path::Path::new))
}

/// The workflow the catalog lists at `path` (a built-in `builtin:<id>` or a
/// saved file), read afresh.
#[tauri::command]
pub fn behavior_catalog_workflow(
    root_path: Option<String>,
    path: String,
) -> Result<serde_json::Value, String> {
    super::catalog::Catalog::load(root_path.as_deref().map(std::path::Path::new))
        .workflow(&path)
        .cloned()
        .ok_or_else(|| format!("No workflow at {path}"))
}
