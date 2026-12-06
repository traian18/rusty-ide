// definitions/singleAgentProfile.ts — the behavior profile the Agent tab's
// single agent runs under when the workspace names no default of its own.
//
// Its job is the completion gate. When the model proposes a final answer the
// guidelines check runs `code_guidelines {gate: true}`, which fails while the
// run's change introduced a guideline error (it passes when the project has
// none), and rusty-core calls `update_todos` with no arguments, which fails
// while the chat's task list has items pending or in progress; the
// implementation check calls `update_todos {check: "implementation"}`, which
// fails once when the request asks for an implementation and the run changed
// only documentation (implementationGate.ts); and the
// investigation check calls `investigation {op: "gate"}`, which fails while
// the session's investigation (/investigate) is open: the run ends with it
// concluded or paused for the user. A failure is
// sent back and the loop continues `max_continuations` times, then up to
// `progress_continuations` more while each round changed files (a long plan is
// worked through, a run that only talks or asks stops); after that the checks
// are waived so a stuck run still ends. A session where a
// check cannot run (a spawned child without the tool) passes.
//
// `supervision.monitor` turns on rusty-core's run monitor: notes on tool
// results when the run rereads, re-edits or burns tokens without an edit,
// and `SupervisionSignal` events (logged in the run's progress) for those and
// for the decision points where runs give up: a dropped plan and a final
// answer whose status is not done.
//
// The document is JSON so src-tauri's tests can validate it against
// rusty-core. Published revisions are immutable: bump `revision` when it
// changes.

import profile from "./singleAgentProfile.json";

export const SINGLE_AGENT_PROFILE: Record<string, unknown> = profile;
