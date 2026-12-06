import { describe, expect, it } from "vitest";
import { debugStartPrompt } from "./debugStartPrompt";
import { permissionPrompt } from "./hostCalls";

describe("debugStartPrompt", () => {
  it("shows the program, its arguments and folder as the command", () => {
    const prompt = debugStartPrompt({ program: "target/debug/app", args: ["--port", "8080"], cwd: "server", wait_seconds: 20 });
    expect(prompt.command).toEqual({ program: "target/debug/app", args: ["--port", "8080"], cwd: "server", timeoutMs: 20000 });
    expect(prompt.risk).toBe("normal");
    expect(prompt.sessionGrantScope).toBe("exact_command");
    expect(prompt.description).toBe("Run target/debug/app --port 8080 under the debugger?");
  });

  it("shows a Python module as python -m", () => {
    const prompt = debugStartPrompt({ module: "pkg.main", adapter: "debugpy" });
    expect(prompt.command.program).toBe("python");
    expect(prompt.command.args).toEqual(["-m", "pkg.main"]);
    expect(prompt.command.cwd).toBe("workspace root");
    expect(prompt.description).toContain("the debugpy debugger");
  });

  it("asks with more care before attaching to a running process", () => {
    const prompt = debugStartPrompt({ mode: "attach", pid: 4242 });
    expect(prompt.risk).toBe("elevated");
    expect(prompt.description).toBe("Attach the debugger to process 4242?");
  });

  it("is what the core permission prompt uses for debug_start", () => {
    const request = { id: "p1", tool_call: { id: "c1", name: "debug_start", arguments: { program: "./prog" } } };
    const prompt = permissionPrompt(request as never, "s1");
    expect(prompt.requestId).toBe("p1");
    expect(prompt.command.program).toBe("./prog");
  });
});
