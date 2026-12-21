// ============================================================
// definitions/runCommandTool.ts — agent_chat's permission-gated
// `run_command` host tool: the model asks for a structured
// {program, args, cwd, timeoutMs}, the IDE asks the user through the
// command-permission dialog (RunHost.requestPermission ->
// commandPermissionService, with its per-session grant memory), and only
// an approved command reaches shell_exec.rs's `run_shell_command`.
//
// Ported from the removed sidecar's capabilities/tools/runCommandTool.ts +
// services/commandExecution.ts's `normalizeCommand`, closing the "No
// run_command (shell.exec)" v1 scope cut in agent_chat.ts. The one
// deliberate difference from test_build's ungated `runCommandTool`
// (shellExec.ts): this takes separate program/args -- NOT a `sh -c`
// string -- because everything the gate does depends on seeing the real
// argv: risk is classified per operation (harness/commandPolicy.ts), and a
// normal-risk direct program earns an executable-level session grant so
// approving `grep` once covers the next `grep`. Wrapping in `sh -c` would
// make every command an interpreter call: always exact-grant, never
// classifiable.
//
// Trust boundary: the user decides per command (or per pattern, for the
// session) in the dialog, which shows the exact argv and cwd that will
// run. Two accepted limits, both inherited from the sidecar's shape:
//  - `cwd` containment is checked lexically (`..` collapsed, must stay
//    under the workspace root) rather than via realpath -- the IDE has no
//    canonicalize primitive, and the dialog shows the cwd it resolved to.
//  - The command runs with the IDE process's own environment, so it can
//    use whatever local/cloud credentials that environment holds; the
//    dialog says so.
// ============================================================

import type { CapabilityEvent, RunHost } from "../../contract";
import type { NormalizedCommand } from "../../commandPolicy";
import { classifyCommandRisk, commandSessionGrantScope, programName, resolvePath } from "../../commandPolicy";
import type { HostToolHandler } from "../CoreHarness";
import type { HostToolSpec } from "../SessionRecipe";
import { runShellCommand, type CommandOutput } from "./shellExec";
import { LONG_RUN_IDLE_MS, LONG_RUN_MAX_MS, formatDuration, repositoryOf, takeProjectTurn, takesTurn, type ProjectTurn } from "../checkHistory";
import { createCommandOutputCondenser, type CommandOutputCondenser } from "../tokenOptimizations";
import { waitCheckApprovals, waitCheckDescription, waitCheckKey } from "./waitCheckApprovals";

export const GATED_RUN_COMMAND_TOOL: HostToolSpec = {
  name: "run_command",
  description: "Runs a program on the user's machine after they approve it, and returns its output. Use it for builds, tests, package managers, generators, git and any other command the work needs. The project's own typecheck, lint, test, build and format checks also have run_check, which reports a clear pass or fail; prefer that for them. Use Rusty's read_file, apply_changes or edit_file, write_file, list_files, and search_codebase tools for workspace files; never use this tool to inspect, search, create, edit, move, or delete files. Give program and args separately and literally (program `./mvnw`, args `[\"test\"]`, cwd the project folder); do not wrap the line in sh or bash. The result is the command's output followed by `(command exited with code N)`: a non-zero code is the answer to read and act on, not a reason to stop. Output of common tools (git, tests, builds, installs, docker, kubectl, terraform, ls, find, grep) is condensed: progress, passing tests and repeated noise are left out, errors and summaries are kept. When something was left out the result names a job_output id holding the full output; read that rather than running the command again.",
  input_schema: {
    type: "object",
    properties: {
      program: { type: "string", description: "Executable name, for example terragrunt, npm, or git." },
      args: { type: "array", items: { type: "string" }, description: "Arguments passed literally to the executable." },
      cwd: { type: "string", description: "Workspace-relative working directory. Defaults to the workspace root." },
      timeoutMs: { type: "number", description: "Timeout in milliseconds, between 1 second and 30 minutes." },
      background: { type: "boolean", description: "Run it as a background job and return at once, for something slow (a full build or test run): you keep working and are told when it finishes; read it with job_output." },
      raw: { type: "boolean", description: "Return the output exactly as printed, without condensing. Only for output whose exact bytes matter (a patch to apply, text to compare)." },
    },
    required: ["program"],
  },
};

export const DEFAULT_TIMEOUT_MS = 5 * 60_000;
export const MAX_TIMEOUT_MS = 30 * 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_ARGS = 256;
const MAX_ARG_CHARS = 16_384;
/** Tail of the combined output handed back to the model (commandFilters'
 * own budget); the full text (bounded by the UI's own console buffer) still
 * goes to the console via the `command_output` event. */
export const MAX_TOOL_OUTPUT_CHARS = 32_000;

/** Fits output to the budget without condensing, for callers that keep no recall store. */
const uncondensed = createCommandOutputCondenser();

/** Validates the model's raw tool input into the exact command that will
 * be shown in the dialog and executed. Throws on anything malformed. */
export function normalizeCommand(input: unknown, workspaceRoot: string): NormalizedCommand {
  const raw = (input && typeof input === "object" ? input : {}) as { program?: unknown; args?: unknown; cwd?: unknown; timeoutMs?: unknown };
  const program = String(raw.program ?? "").trim();
  if (!program || program.includes("\0")) throw new Error("A valid command program is required.");
  const args: string[] = Array.isArray(raw.args) ? raw.args.map((arg) => String(arg)) : [];
  if (args[0] === program || args[0] === programName({ program })) {
    // Models occasionally repeat the structured `program` as argv[0],
    // producing commands such as `ls ls -la` and `grep grep -r`. Normalize
    // before asking for permission so the dialog always shows the command
    // that will execute.
    args.shift();
  }
  if (args.length > MAX_ARGS || args.some((arg) => arg.length > MAX_ARG_CHARS || arg.includes("\0"))) {
    throw new Error("Command arguments exceed the allowed limits.");
  }

  const root = workspaceRoot.trim();
  if (!root) throw new Error("No workspace root is available for command execution.");
  const canonicalRoot = resolvePath(root, ".");
  const requestedCwd = String(raw.cwd ?? ".").trim() || ".";
  const cwd = resolvePath(canonicalRoot, requestedCwd);
  const sep = canonicalRoot.includes("\\") ? "\\" : "/";
  if (cwd !== canonicalRoot && !cwd.startsWith(canonicalRoot.endsWith(sep) ? canonicalRoot : `${canonicalRoot}${sep}`)) {
    throw new Error("Command working directory must remain inside the workspace.");
  }

  const requestedTimeout = Number(raw.timeoutMs) || DEFAULT_TIMEOUT_MS;
  return { program, args, cwd, timeoutMs: Math.max(MIN_TIMEOUT_MS, Math.min(requestedTimeout, MAX_TIMEOUT_MS)) };
}

export function formatCommand(command: NormalizedCommand): string {
  return [command.program, ...command.args].join(" ");
}

export interface GatedRunCommandOptions {
  workspaceRoot: string;
  /** The grant-memory session: agent_chat passes its `tabId`, so an "allow
   * this session" answer outlives the single rusty-core session behind one
   * turn and covers the whole conversation in that tab, matching the
   * sidecar's own per-tab Pi session. */
  sessionId: string;
  host: RunHost;
  onEvent: (event: CapabilityEvent<"agent_chat">) => void;
  /** Told each command execution started, when the call runs as a background job. */
  onExecution?: (executionId: string) => void;
  /** The call runs as a background job: it may take up to an hour, and is stopped only when it goes quiet. */
  background?: boolean;
  /** Condenses the output and keeps the full text for job_output; without it the output is only fitted to the budget. */
  outputs?: CommandOutputCondenser;
}

function describeExit(result: { exit_code: number | null; timed_out: boolean; cancelled?: boolean }): string {
  if (result.cancelled) return "cancelled";
  if (result.timed_out) return "timed out";
  return result.exit_code === null ? "exited with no status" : `exited with code ${result.exit_code}`;
}

/** What happened to a command that was put to the user and, if approved, run. */
export type ApprovedRun =
  | { status: "refused"; error: string }
  | { status: "failed-to-start"; error: string }
  | { status: "ran"; result: CommandOutput; /** How long the command itself took, not counting the wait for approval. */ durationMs: number };

/**
 * The part of running a command every model-facing tool shares: classify its
 * risk, ask the user through the command-permission dialog (with its
 * per-session grant memory), and only then execute it, streaming the output to
 * the console. `run_command` and `run_check` both go through here, so a check
 * is never easier to run than the same command typed by hand.
 */
export async function runWithApproval(
  command: NormalizedCommand,
  options: GatedRunCommandOptions,
  signal: AbortSignal,
  description: string = `The agent wants to run: ${formatCommand(command)}`,
  /** Stop the command once it has printed nothing for this long (a check). */
  idleTimeoutMs?: number,
): Promise<ApprovedRun> {
  const { sessionId, host } = options;
  const risk = classifyCommandRisk(command);
  const sessionGrantScope = commandSessionGrantScope(command, risk);
  let decision: Awaited<ReturnType<RunHost["requestPermission"]>>;
  try {
    decision = await host.requestPermission(
      {
        requestId: crypto.randomUUID(),
        sessionId,
        command,
        risk,
        sessionGrantScope,
        sessionGrantProgram: programName(command),
        description,
      },
      signal,
    );
  } catch (error: unknown) {
    return { status: "refused", error: error instanceof Error ? error.message : String(error) };
  }
  if (decision === "deny") return { status: "refused", error: "Command denied by the user." };
  if (decision !== "allow_once" && decision !== "allow_session") {
    return { status: "refused", error: "Command permission response was invalid." };
  }
  return runApproved(command, options, signal, idleTimeoutMs);
}

/** Runs a command the user already approved, streaming its output to the console. */
export async function runApproved(
  command: NormalizedCommand,
  options: GatedRunCommandOptions,
  signal: AbortSignal,
  idleTimeoutMs?: number,
): Promise<ApprovedRun> {
  const { onEvent } = options;
  onEvent({ kind: "log", message: `Running approved command: ${formatCommand(command)}` });
  try {
    const started = Date.now();
    const result = await runShellCommand(command.program, command.args, command.cwd, command.timeoutMs, signal, idleTimeoutMs, options.onExecution);
    const durationMs = Date.now() - started;
    if (result.output) onEvent({ kind: "command_output", content: result.output });
    onEvent({ kind: "command_complete" });
    onEvent({ kind: "log", message: `Command ${describeExit(result)}.` });
    return { status: "ran", result, durationMs };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    onEvent({ kind: "log", message: `Command failed to start: ${message}` });
    return { status: "failed-to-start", error: message };
  }
}

export function gatedRunCommandTool(options: GatedRunCommandOptions): HostToolHandler {
  const { workspaceRoot } = options;
  return async (args, signal) => {
    let command: NormalizedCommand;
    try {
      command = normalizeCommand(args, workspaceRoot);
    } catch (error: unknown) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }

    // In the background nothing waits on it, so it runs like a check: as long as it keeps printing.
    let idleTimeoutMs: number | undefined;
    if (options.background) {
      const asked = Number((args as { timeoutMs?: unknown } | null)?.timeoutMs);
      command = { ...command, timeoutMs: Number.isFinite(asked) && asked > 0 ? Math.min(Math.max(asked, MIN_TIMEOUT_MS), LONG_RUN_MAX_MS) : LONG_RUN_MAX_MS };
      idleTimeoutMs = Math.min(LONG_RUN_IDLE_MS, command.timeoutMs);
    }

    // A build or test command shares its repository's build lock with checks: it takes its turn.
    let turn: ProjectTurn | undefined;
    if (takesTurn(command.program)) {
      const repository = repositoryOf(workspaceRoot, command.cwd);
      const name = repository === "." ? "this workspace" : repository;
      try {
        turn = await takeProjectTurn(workspaceRoot, repository, signal, () => {
          options.onEvent({ kind: "log", message: `Waiting for another check or build command on ${name} to finish.` });
        });
      } catch (error: unknown) {
        return { ok: false, error: `Stopped: ${error instanceof Error ? error.message : String(error)}; \`${formatCommand(command)}\` was not run.` };
      }
    }
    // A wait's checks repeat one command: the user approves its first run for the whole wait.
    const waitKey = waitCheckKey(args);
    let run: ApprovedRun;
    try {
      run = waitKey && waitCheckApprovals.covers(waitKey, command)
        ? await runApproved(command, options, signal, idleTimeoutMs)
        : await runWithApproval(command, options, signal, waitKey ? waitCheckDescription(command) : undefined, idleTimeoutMs);
    } finally {
      turn?.release();
    }
    if (waitKey && run.status === "ran") waitCheckApprovals.remember(waitKey, command);
    if (run.status !== "ran") return { ok: false, error: run.error };
    const { result } = run;
    const status = describeExit(result);
    const waited = turn && turn.waitedMs >= 1000
      ? `\nWaited ${formatDuration(turn.waitedMs)} for another check or build command on ${repositoryOf(workspaceRoot, command.cwd)} to finish first.`
      : "";
    const condensed = (options.outputs ?? uncondensed).condense({
      program: command.program,
      args: command.args,
      exitCode: result.exit_code,
      output: result.output,
      captureTruncated: result.truncated,
      raw: !options.outputs || (args as { raw?: unknown } | null)?.raw === true,
    });
    if (condensed.summary) options.onEvent({ kind: "log", message: condensed.summary });
    const shown = condensed.text;
    const text = `${shown}${shown && !shown.endsWith("\n") ? "\n" : ""}(command ${status})`;
    // A command that was stopped did not finish: what it printed is how far it got,
    // and the model must not read it as a result.
    if (result.timed_out || result.cancelled) return { ok: false, error: `${text}\n${stoppedNote(result, run.durationMs)}${waited}` };
    const log = result.log_path ? `\nFull output: ${result.log_path}` : "";
    return { ok: true, output: `${text}${log}${waited}` };
  };
}

/** What to do about a command that was stopped before it finished. */
export function stoppedNote(result: CommandOutput, durationMs: number): string {
  const log = result.log_path ? ` Full output so far: ${result.log_path}.` : "";
  if (result.cancelled) return `It was cancelled after ${formatDuration(durationMs)} and did not finish.${log}`;
  if (result.idle) return `It printed nothing for too long and was stopped as hung after ${formatDuration(durationMs)}; the output above is where it stopped.${log}`;
  return `It ran out of its time limit after ${formatDuration(durationMs)} and did not finish; the output above is how far it got. If it is just slow, run it again with background: true (it then runs up to an hour and is stopped only when it goes quiet), or run a narrower command.${log}`;
}
