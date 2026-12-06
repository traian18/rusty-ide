import { beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ chats: {} as Record<string, Array<Record<string, unknown>>> }));
vi.mock("../../store", () => ({
  useWorkspaceStore: {
    getState: () => ({
      agentChats: store.chats,
      setAgentMessages: (chatId: string, messages: Array<Record<string, unknown>>) => { store.chats[chatId] = messages; },
    }),
  },
}));
vi.mock("../notifications", () => ({ notify: vi.fn() }));
vi.mock("./service/contextAttachmentService", () => ({ buildAttachmentContext: vi.fn().mockResolvedValue("") }));

import { returnAllSteers, returnUnreadSteers, sendHeldSteers, steerDelivered, steerMessage, steerPrompt } from "./steerMessage";
import { createTurnState, type AgentTurn } from "./ui/turn";

function turn(steer?: (text: string) => Promise<boolean>) {
  const state = createTurnState();
  if (steer) state.agentRun = { runId: "r", started: Promise.resolve(), done: new Promise(() => {}), cancel: vi.fn(), steer } as never;
  const setMessage = vi.fn();
  const chat = {
    chatId: "chat-1",
    state,
    ui: { setMessage },
    chat: { save: vi.fn().mockResolvedValue(undefined) },
    activity: { startMessage: vi.fn(), report: vi.fn() },
    addMessage: (message: Record<string, unknown>) => { store.chats["chat-1"] = [...(store.chats["chat-1"] ?? []), message]; },
  } as unknown as AgentTurn;
  return { chat, setMessage };
}

const shown = () => store.chats["chat-1"] ?? [];

describe("messages sent while a run works", () => {
  beforeEach(() => { store.chats = {}; });

  it("go to the running agent with a note to keep working, and show as read once core says so", async () => {
    const steer = vi.fn().mockResolvedValue(true);
    const { chat } = turn(steer);

    await steerMessage(chat, "  why that file?  ", []);

    expect(steer).toHaveBeenCalledWith(steerPrompt("why that file?"));
    expect(steerPrompt("x")).toMatch(/carry on with the task/);
    expect(shown()).toMatchObject([{ role: "user", content: "why that file?", phase: "steer", steer: "pending" }]);

    steerDelivered(chat, steerPrompt("why that file?"));
    expect(shown()[0].steer).toBe("delivered");
    expect(chat.state.steers).toEqual([]);
  });

  it("wait for the run when it has not started yet", async () => {
    const { chat } = turn();
    await steerMessage(chat, "use the parser", []);
    expect(chat.state.steers).toMatchObject([{ text: "use the parser", sent: false }]);

    const steer = vi.fn().mockResolvedValue(true);
    chat.state.agentRun = { runId: "r", started: Promise.resolve(), done: new Promise(() => {}), cancel: vi.fn(), steer } as never;
    sendHeldSteers(chat);
    expect(steer).toHaveBeenCalledWith(steerPrompt("use the parser"));
  });

  it("go back to the chat box when the run ends before reading them", async () => {
    const { chat, setMessage } = turn(vi.fn().mockResolvedValue(true));
    await steerMessage(chat, "first", []);
    await steerMessage(chat, "second", []);
    steerDelivered(chat, steerPrompt("first"));

    returnUnreadSteers(chat);
    expect(shown().map((message) => message.steer)).toEqual(["delivered", "not_delivered"]);
    expect(setMessage).toHaveBeenLastCalledWith("second");
    expect(chat.state.steers).toEqual([]);
  });

  it("go back at once when the run cannot take them", async () => {
    const { chat, setMessage } = turn(vi.fn().mockResolvedValue(false));
    await steerMessage(chat, "too late", []);
    expect(shown()[0].steer).toBe("not_delivered");
    expect(setMessage).toHaveBeenLastCalledWith("too late");
  });

  it("still waiting for a run when the turn ends go back too", async () => {
    const { chat, setMessage } = turn();
    await steerMessage(chat, "never sent", []);
    returnUnreadSteers(chat);
    expect(chat.state.steers).toHaveLength(1);
    returnAllSteers(chat);
    expect(setMessage).toHaveBeenLastCalledWith("never sent");
  });
});
