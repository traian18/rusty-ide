//! Session lifecycle: `HarnessState`'s async methods backing Milestone
//! B2's Tauri commands (`commands.rs`). Kept separate from the thin
//! `#[tauri::command]` wrappers so this logic is callable -- and testable
//! -- without a running Tauri app.

use std::sync::{Arc, Mutex};

use rusty_protocol::ids::SessionId;
use rusty_protocol::rpc::MutationCommand;
use tokio::sync::mpsc;

use super::recipe::{build_session_builder, SessionRecipe};
use super::{BridgeEvent, HarnessState, HostBridge, SessionEntry};

/// A serializable projection of rusty-core's own (non-`Serialize`)
/// `SessionSnapshot` -- just the fields a Milestone B consumer needs,
/// widened as later milestones ask for more.
#[derive(Debug, Clone, serde::Serialize)]
pub struct SessionSnapshotWire {
    pub session_id: String,
    pub status: String,
}

impl HarnessState {
    /// Builds and starts a new session from `recipe`, registers it, and
    /// returns its id. Spawns the event pump immediately (before returning)
    /// so nothing emitted between here and the frontend's first
    /// `harness_subscribe` call is lost.
    ///
    /// Provider inference never installs or starts a managed agent CLI.
    pub async fn create_session(&self, recipe: SessionRecipe) -> Result<SessionId, String> {
        let harness = self.harness().await;
        self.create_session_on(&harness, recipe).await
    }

    /// `create_session` against a given harness (tests use one with a fake
    /// integration).
    pub async fn create_session_on(
        &self,
        harness: &rusty_engine::Harness,
        recipe: SessionRecipe,
    ) -> Result<SessionId, String> {
        let (outbound_tx, outbound_rx) = mpsc::unbounded_channel();
        let bridge = Arc::new(HostBridge::new(outbound_tx.clone()));

        let mut recipe = recipe;
        let workflow_document = recipe.workflow.take();
        let root = recipe.workspace.root.clone();
        let mut builder = build_session_builder(harness, recipe, bridge.clone())
            .await
            .map_err(|error| error.to_string())?;
        let mut workflow = None;
        if let Some(document) = workflow_document {
            let (configured, key) = super::workflow::configure(
                builder,
                document,
                &super::catalog::Catalog::load(Some(&root)),
            )?;
            builder = configured;
            workflow = Some(key);
        }
        let handle = builder.start().await.map_err(|error| error.to_string())?;
        let session_id = handle.session_id();

        let handle = Arc::new(handle);
        let recover: super::LifecycleRecover = {
            let handle = Arc::downgrade(&handle);
            Arc::new(move |cursor| match handle.upgrade() {
                Some(handle) => handle.recover_lifecycle(cursor),
                None => rusty_runtime::session_runtime::LifecycleRecovery::Unavailable,
            })
        };
        let pump = super::spawn_recovering_event_pump(
            handle.subscribe(),
            outbound_tx.clone(),
            Some(recover),
        );
        self.insert_session(
            session_id,
            SessionEntry {
                handle,
                bridge,
                inbox: Mutex::new(Some(outbound_rx)),
                pump,
                outbound: outbound_tx,
                workflow,
                workflow_run: Mutex::new(None),
            },
        );
        Ok(session_id)
    }

    /// Takes this session's inbox -- can only succeed once per session
    /// (mirrors `contract/harness.ts`-shaped expectations: a session has
    /// exactly one subscriber). A second call, or a call for an unknown
    /// session, is an error rather than silently returning an empty
    /// channel the caller would wait on forever.
    pub fn take_inbox(
        &self,
        session_id: SessionId,
    ) -> Result<mpsc::UnboundedReceiver<BridgeEvent>, String> {
        let taken = self
            .with_session(&session_id, |entry| entry.inbox.lock().unwrap().take())
            .ok_or_else(|| "no such session".to_string())?;
        taken.ok_or_else(|| "session already has a subscriber".to_string())
    }

    /// Applies one mutation to a session's active run. `CloseSession`
    /// removes the session from the table too, matching
    /// `close_session`'s own behavior -- both paths exist because the
    /// wire vocabulary (`MutationCommand`) already has a `CloseSession`
    /// variant, and rejecting it here in favor of forcing every caller
    /// through the dedicated command would be a surprising, undocumented
    /// restriction on a type this module didn't define.
    pub async fn mutate(
        &self,
        session_id: SessionId,
        command: MutationCommand,
    ) -> Result<(), String> {
        let handle = self
            .with_session(&session_id, |entry| entry.handle.clone())
            .ok_or_else(|| "no such session".to_string())?;

        let result = match command {
            MutationCommand::Prompt(input) => handle.send_input(input).await,
            MutationCommand::Steer(input) => handle.steer_input(input).await,
            MutationCommand::FollowUp(input) => handle.follow_up_input(input).await,
            MutationCommand::Cancel => handle.cancel().await,
            MutationCommand::Pause => handle.pause().await,
            MutationCommand::Resume => handle.resume().await,
            MutationCommand::ResolvePermission { id, decision } => {
                handle.resolve_permission(id, decision).await
            }
            MutationCommand::ConfigureExecution { params } => {
                handle.set_execution_params(*params).await
            }
            MutationCommand::CloseSession => {
                let outcome = handle.close().await;
                self.close_session(session_id).await.ok();
                outcome
            }
        };
        result.map_err(|error| error.to_string())
    }

    /// Delivers the IDE's answer for a previously issued `HostToolCall`
    /// (from a `harness_host_tool_result` Tauri command).
    pub fn host_tool_result(
        &self,
        session_id: SessionId,
        call_id: &str,
        result: Result<serde_json::Value, String>,
        hints: Vec<rusty_protocol::tools::ToolHint>,
    ) -> Result<(), String> {
        self.with_session(&session_id, |entry| {
            entry.bridge.complete_with_hints(call_id, result, hints)
        })
        .ok_or_else(|| "no such session".to_string())
    }

    /// Delivers one interim `ExecutionEvent` for a still-open
    /// `HostExecuteCall` (from a `harness_host_execute_event` Tauri
    /// command).
    pub fn host_execute_event(
        &self,
        session_id: SessionId,
        call_id: &str,
        event: rusty_protocol::backend::ExecutionEvent,
    ) -> Result<(), String> {
        self.with_session(&session_id, |entry| entry.bridge.push_event(call_id, event))
            .ok_or_else(|| "no such session".to_string())
    }

    /// Delivers the terminal result for a `HostExecuteCall` (from a
    /// `harness_host_execute_result` Tauri command).
    pub fn host_execute_result(
        &self,
        session_id: SessionId,
        call_id: &str,
        result: Result<
            rusty_protocol::backend::ExecutionResult,
            rusty_protocol::backend::ExecutionError,
        >,
    ) -> Result<(), String> {
        self.with_session(&session_id, |entry| {
            entry.bridge.finish_stream(call_id, result)
        })
        .ok_or_else(|| "no such session".to_string())
    }

    /// The compaction lifecycle events the open session retained after `cursor`; unavailable
    /// when the session is closed or unknown.
    pub fn recover_lifecycle(
        &self,
        session_id: SessionId,
        cursor: u64,
    ) -> super::LifecycleRecoveryWire {
        self.with_session(&session_id, |entry| entry.handle.recover_lifecycle(cursor))
            .unwrap_or(rusty_runtime::session_runtime::LifecycleRecovery::Unavailable)
            .into()
    }

    pub fn session_snapshot(&self, session_id: SessionId) -> Result<SessionSnapshotWire, String> {
        self.with_session(&session_id, |entry| {
            let snapshot = entry.handle.snapshot();
            SessionSnapshotWire {
                session_id: snapshot.session_id.to_string(),
                status: format!("{:?}", snapshot.status),
            }
        })
        .ok_or_else(|| "no such session".to_string())
    }

    /// Closes and forgets a session: fails any host-tool call still
    /// awaiting an answer, stops the event pump, and asks rusty-core to
    /// close the underlying run. Safe to call on a session that's already
    /// gone (a no-op, not an error) -- both `mutate`'s `CloseSession`
    /// branch and a direct `harness_close_session` call can race here.
    pub async fn close_session(&self, session_id: SessionId) -> Result<(), String> {
        let Some(entry) = self.remove_session(&session_id) else {
            return Ok(());
        };
        if let Some(run) = entry.workflow_run.lock().unwrap().take() {
            run.stop();
        }
        entry.bridge.fail_all("session closed");
        entry.pump.abort();
        entry
            .handle
            .close()
            .await
            .map_err(|error| error.to_string())
    }
}

/// Not part of `HarnessState` itself (it needs no session table access) --
/// `harness_list_providers`/`harness_list_models`'s shared entry point.
pub async fn list_models(
    harness: &rusty_engine::Harness,
    provider: &str,
    refresh: bool,
) -> Result<Vec<rusty_engine::ModelDescriptor>, String> {
    let key = rusty_engine::ProviderKey(provider.to_string());
    // `_credential` is unread by `Harness::list_models` itself (see its own
    // doc comment) -- a single-user embedded app has no profile selection
    // to make here.
    let credential = rusty_engine::CredentialProfileId(String::new());
    harness
        .list_models(&key, &credential, refresh)
        .await
        .map_err(|error| error.to_string())
}

pub fn list_providers(
    harness: &rusty_engine::Harness,
) -> Result<Vec<rusty_engine::ProviderDescriptor>, String> {
    harness.list_providers().map_err(|error| error.to_string())
}

#[cfg(test)]
mod integration_tests {
    //! Exercises `create_session`'s own recipe-conversion path (minus
    //! provider resolution, which rusty-core's own test suite already
    //! covers) together with `mutate`, `host_tool_result`, and the event
    //! pump, end to end: a scripted backend requests a host tool call, the
    //! IDE side (here: the test itself) answers it via `host_tool_result`,
    //! and the session reports `ToolCallCompleted`. This is the "integration
    //! test... asserting HostToolCall -> result round trip" HARNESS_CONTRACT_
    //! PLAN.md's Milestone B2 section calls for.

    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use async_trait::async_trait;
    use rusty_engine::Harness;
    use rusty_protocol::backend::{
        BackendCapabilities, BackendDescriptor, ExecutionEvent, ExecutionResult,
    };
    use rusty_protocol::commands::UserInput;
    use rusty_protocol::events::AgentEvent;
    use rusty_protocol::ids::{BackendId, RequestId, ToolCallId};
    use rusty_protocol::rpc::MutationCommand;
    use rusty_protocol::tools::ToolCall;
    use rusty_protocol::usage::{Cost, ModelUsage};
    use rusty_runtime::testing::FakeBackend;
    use rusty_runtime::traits::ExecutionBackend;
    use rusty_runtime::{IntegrationError, IntegrationFactory};

    use super::super::recipe::build_session_builder;
    use super::*;

    /// Hands back a pre-built `FakeBackend` for any config -- this test's
    /// only integration, registered instead of one of `HarnessState::
    /// harness()`'s seven real ones (which need real provider credentials).
    struct FakeIntegrationFactory {
        backend: Arc<FakeBackend>,
    }

    #[async_trait]
    impl IntegrationFactory for FakeIntegrationFactory {
        fn id(&self) -> &'static str {
            "fake"
        }

        fn descriptor(&self) -> BackendDescriptor {
            BackendDescriptor {
                id: BackendId::new(),
                name: "Fake".to_string(),
                description: "test double".to_string(),
                capabilities: BackendCapabilities::default(),
            }
        }

        async fn create(
            &self,
            _config: serde_json::Value,
        ) -> Result<Arc<dyn ExecutionBackend>, Box<dyn std::error::Error + Send + Sync>> {
            Ok(self.backend.clone() as Arc<dyn ExecutionBackend>)
        }
    }

    /// A backend that requests `tool_name` once the first time it's asked to
    /// execute, then reports `finish_reason: "tool_use"`. Mirrors
    /// `rusty-engine/tests/real_tools_e2e.rs`'s own `make_tool_call_backend`.
    fn make_tool_call_backend(tool_name: &str, arguments: serde_json::Value) -> Arc<FakeBackend> {
        let request_id = RequestId::new();
        Arc::new(
            FakeBackend::new()
                .with_events(vec![
                    ExecutionEvent::ToolCallRequested {
                        request_id,
                        call: ToolCall {
                            id: ToolCallId::new(),
                            name: tool_name.to_string(),
                            arguments,
                        },
                    },
                    ExecutionEvent::Completed {
                        request_id,
                        result: ExecutionResult {
                            request_id,
                            usage: ModelUsage::default(),
                            cost: Cost::default(),
                            finish_reason: "tool_use".into(),
                        },
                    },
                ])
                .with_result(ExecutionResult {
                    request_id,
                    usage: ModelUsage::default(),
                    cost: Cost::default(),
                    finish_reason: "tool_use".into(),
                }),
        )
    }

    #[tokio::test]
    async fn create_session_mutate_and_host_tool_result_round_trip_a_tool_call() {
        let backend = make_tool_call_backend(
            "ask_user_question",
            serde_json::json!({"question": "which model?"}),
        );

        let harness = Harness::builder()
            .register_integration(Arc::new(FakeIntegrationFactory { backend }))
            .build()
            .await
            .expect("harness with one fake integration should build");

        let recipe: SessionRecipe = serde_json::from_value(serde_json::json!({
            "workspace": { "root": "/tmp", "binding": "host" },
            "integration": "fake",
            "host_tools": [
                { "name": "ask_user_question", "description": "Ask the user a clarifying question." }
            ]
        }))
        .expect("recipe should deserialize");

        // The same steps `HarnessState::create_session` itself takes, just
        // against this test's own `harness` (with the fake integration)
        // rather than `HarnessState::harness()`'s hardcoded seven real ones.
        let (outbound_tx, outbound_rx) = mpsc::unbounded_channel();
        let bridge = Arc::new(HostBridge::new(outbound_tx.clone()));
        let builder = build_session_builder(&harness, recipe, bridge.clone())
            .await
            .expect("recipe should convert");
        let handle = builder.start().await.expect("session should start");
        let session_id = handle.session_id();
        let pump = super::super::spawn_event_pump(handle.subscribe(), outbound_tx.clone());

        let state = HarnessState::new();
        state.insert_session(
            session_id,
            SessionEntry {
                handle: Arc::new(handle),
                bridge,
                inbox: Mutex::new(Some(outbound_rx)),
                pump,
                outbound: outbound_tx,
                workflow: None,
                workflow_run: Mutex::new(None),
            },
        );

        // Drive it exactly the way the Tauri commands would.
        state
            .mutate(
                session_id,
                MutationCommand::Prompt(UserInput {
                    text: "hi".into(),
                    attachments: vec![],
                }),
            )
            .await
            .expect("prompt should be accepted");

        let mut inbox = state
            .take_inbox(session_id)
            .expect("session should still have an inbox");

        // Wait for the HostToolCall the scripted ToolCallRequested triggers.
        let call_id = loop {
            let event = tokio::time::timeout(Duration::from_secs(2), inbox.recv())
                .await
                .expect("must not hang waiting for the tool call")
                .expect("inbox should not close before the tool call arrives");
            if let BridgeEvent::HostToolCall { call_id, tool, .. } = event {
                assert_eq!(tool, "ask_user_question");
                break call_id;
            }
        };

        state
            .host_tool_result(
                session_id,
                &call_id,
                Ok(serde_json::json!({"answer": "opus"})),
                Vec::new(),
            )
            .expect("session should still be registered");

        // Wait for the session to report the tool call completed.
        let mut saw_completed = false;
        let deadline = tokio::time::Instant::now() + Duration::from_secs(3);
        while tokio::time::Instant::now() < deadline {
            let Ok(Some(event)) =
                tokio::time::timeout(Duration::from_millis(100), inbox.recv()).await
            else {
                continue;
            };
            if let BridgeEvent::Event(envelope) = event {
                if matches!(envelope.event, AgentEvent::ToolCallCompleted { .. }) {
                    saw_completed = true;
                    break;
                }
            }
        }
        assert!(
            saw_completed,
            "expected a ToolCallCompleted event after answering the host tool call"
        );
    }
    #[tokio::test]
    async fn all_subscription_adapters_start_with_harness_owned_build_tools() {
        let state = HarnessState::new();
        for integration in ["codex", "github-copilot"] {
            let recipe: SessionRecipe = serde_json::from_value(serde_json::json!({
                "workspace": { "root": "/tmp", "binding": "host" },
                "integration": integration,
                "host_tools": [{ "name": "run_command", "description": "Run a Build command" }],
                "execution_policy": { "mode": "execute", "enabled_tools": ["run_command", "write_file", "web_search"], "allowed_mcp_servers": [] }
            })).unwrap();
            // Creation must not request credentials, launch a CLI, or reject
            // the provider as backend-managed. Inference happens on prompt.
            let session_id = state.create_session(recipe).await.expect(integration);
            state.close_session(session_id).await.unwrap();
        }
    }
}
