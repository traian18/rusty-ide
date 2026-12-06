// What the command-permission dialog shows when the agent starts the tracer
// (`trace_start` in rusty-core's tool-trace crate, frida-trace): the program
// it will run, or the process it will attach to, and what it will trace.

import { classifyCommandRisk } from "../../commandPolicy";
import type { CommandPermissionRequest } from "../../contract";

export const TRACE_START_TOOL = "trace_start";

type Prompt = Pick<CommandPermissionRequest, "command" | "risk" | "sessionGrantScope" | "sessionGrantProgram" | "description">;

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value : undefined);
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : []);

/** What the trace names, in a few words: `open, SSL_write and 2 more`. */
function traced(args: Record<string, unknown>): string {
  const names = [...list(args.functions), ...list(args.objc_methods), ...list(args.modules).map((m) => `module ${m}`), ...list(args.offsets)];
  if (names.length === 0) return "nothing named";
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} and ${names.length - 3} more` : shown;
}

/** The dialog's command for a `trace_start` call's arguments. */
export function traceStartPrompt(input: unknown): Prompt {
  const args = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const cwd = text(args.cwd) ?? "workspace root";
  const timeoutMs = (typeof args.wait_seconds === "number" ? args.wait_seconds : 10) * 1000;
  const what = traced(args);
  if (args.mode === "attach") {
    const byPid = typeof args.pid === "number";
    const name = byPid ? String(args.pid) : text(args.process) ?? "?";
    const target = `process ${name}`;
    return {
      command: { program: "frida-trace", args: [`${byPid ? "-p" : "-n"} ${name}`], cwd, timeoutMs },
      // Attaching injects into a process the agent did not start.
      risk: "elevated",
      sessionGrantScope: "exact_command",
      sessionGrantProgram: TRACE_START_TOOL,
      description: `Attach the tracer to ${target} and trace ${what}?`,
    };
  }
  const program = text(args.program) ?? "?";
  const command = { program, args: list(args.args), cwd, timeoutMs };
  return {
    command,
    risk: classifyCommandRisk(command),
    sessionGrantScope: "exact_command",
    sessionGrantProgram: TRACE_START_TOOL,
    description: `Run ${[program, ...command.args].join(" ")} under the tracer and trace ${what}?`,
  };
}
