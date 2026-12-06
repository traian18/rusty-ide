// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InvestigationsPage } from "./InvestigationsPage";
import type { CaseSummary, Investigation, InvestigationsClient } from "../index";

const investigation: Investigation = {
  id: "2026-12-04-login",
  title: "Login drops the cookie",
  question: "Why does login fail behind the proxy?",
  target: { kind: "service", description: "auth server" },
  phase: "refute",
  status: "paused",
  pause_reason: "Need the proxy's config",
  created_at: "2026-12-04T10:00:00Z",
  updated_at: "2026-12-04T11:30:00Z",
  hypotheses: [{ id: "H1", statement: "The proxy strips Set-Cookie", kind: "behaviour", status: "open", updated_at: "" }],
  evidence: [
    { id: "E1", kind: "trace", summary: "no Set-Cookie past the proxy", hypotheses: ["H1"], stance: "supports", by: "tracer", at: "", detail_file: "evidence/E1.txt" },
  ],
  model: [{ title: "Login flow", body: "client -> proxy -> auth" }],
  log: [],
};
const summary: CaseSummary = { id: investigation.id, title: investigation.title, status: "paused", phase: "refute", updated_at: investigation.updated_at };

let container: HTMLDivElement;
let root: Root;
const settle = async () => {
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
const mount = async (client: InvestigationsClient, openFile = vi.fn()) => {
  await act(async () => root.render(<InvestigationsPage client={client} root="/w" openFile={openFile} />));
  await settle();
  return openFile;
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("InvestigationsPage", () => {
  it("shows the most recent case's board", async () => {
    const client = { list: vi.fn(async () => [summary]), load: vi.fn(async () => ({ folder: "/w/.rusty/investigations/x", case: investigation })) };
    const openFile = await mount(client);
    expect(client.load).toHaveBeenCalledWith("/w", investigation.id);
    const text = container.textContent ?? "";
    expect(text).toContain("Why does login fail behind the proxy?");
    expect(text).toContain("Paused: Need the proxy's config");
    expect(text).toContain("The proxy strips Set-Cookie");
    expect(text).toContain("1 / 0 ▶");
    expect(text).toContain("Login flow");
    expect(container.querySelector('[aria-current="step"]')?.textContent).toBe("refute");

    await act(async () => button("full output")!.click());
    expect(openFile).toHaveBeenCalledWith(".rusty/investigations/2026-12-04-login/evidence/E1.txt");
    await act(async () => button("Open case.md")!.click());
    expect(openFile).toHaveBeenLastCalledWith(".rusty/investigations/2026-12-04-login/case.md");
  });

  it("says how to start one when there are none", async () => {
    await mount({ list: vi.fn(async () => []), load: vi.fn() });
    expect(container.textContent).toContain("No investigations yet");
  });
});
