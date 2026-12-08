import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { launchShell } from "@/client/entities/runner";
import { CLOSE_EVENT } from "@/client/shared/lib/closeLayers";
import type { AgentCard } from "@/common/board/types";
import { useShellGroupStore } from "../model/shellGroupStore";
import { ShellMultiplexer } from "./ShellMultiplexer";

const runner = vi.hoisted(() => ({
  sessions: ["a", "b", "c"].map((id) => ({ id, cwd: "/repo/wt", kind: "shell", status: "idle", shell: { integrated: true, running: null, lastExit: null, ports: [], cwd: "/repo/wt/src" } })),
}));

vi.mock("@/client/entities/runner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/client/entities/runner")>()),
  launchShell: vi.fn(),
  useRunnerSessions: () => ({ state: "online", sessions: runner.sessions, runs: [] }),
  RunnerTerminal: ({ sessionId }: { sessionId: string }) => <textarea aria-label={`터미널 ${sessionId}`} />,
}));

const launch = vi.mocked(launchShell);

function shellAgent(id: string): AgentCard {
  return {
    id,
    worktreeId: "wt",
    repo: "repo",
    worktreeName: "wt",
    branch: null,
    worktreePath: "/repo/wt",
    agentType: "shell",
    state: "idle",
    prompt: null,
    title: null,
    session: null,
    lastMessage: null,
    toolName: null,
    backgroundRunning: false,
    interrupted: false,
    dormant: false,
    stateSince: null,
    updatedAt: null,
    unread: false,
    terminalHandle: id,
    artifacts: [],
    parentId: null,
    model: null,
    context: null,
    effort: null,
    permissionMode: null,
    permission: null,
    orchestration: null,
    subagents: [],
  };
}

function shellSession(id: string) {
  return { id, cwd: "/repo/wt", kind: "shell" as const, status: "idle" as const, interrupted: false, prompted: false, startedAt: 0, updatedAt: 0, exitCode: null, model: null, context: null, effort: null, permissionMode: null, conversationId: null, permission: null, orchestration: null };
}

const onAction = vi.fn(() => Promise.resolve());

beforeEach(() => {
  useShellGroupStore.setState({ groups: [] });
  launch.mockReset();
  onAction.mockClear();
});

describe("ShellMultiplexer", () => {
  it("opens a new tab in the focused shell's folder on ⌘T", async () => {
    launch.mockResolvedValue(shellSession("b"));
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    fireEvent.keyDown(screen.getByLabelText("터미널 a"), { code: "KeyT", metaKey: true });
    await screen.findByLabelText("터미널 b");
    expect(launch).toHaveBeenCalledWith("/repo/wt/src");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
  });

  it("splits the focused pane on ⌘D and keeps one tab", async () => {
    launch.mockResolvedValue(shellSession("b"));
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    fireEvent.keyDown(screen.getByLabelText("터미널 a"), { code: "KeyD", metaKey: true });
    await screen.findByLabelText("터미널 b");
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("switches tabs with ⌘1 and ⌘⇧]", async () => {
    launch.mockResolvedValue(shellSession("b"));
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 탭" }));
    await screen.findByLabelText("터미널 b");
    const tabs = () => screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-selected"));
    expect(tabs()).toEqual(["false", "true"]);
    fireEvent.keyDown(screen.getByLabelText("터미널 b"), { code: "Digit1", metaKey: true });
    expect(tabs()).toEqual(["true", "false"]);
    fireEvent.keyDown(screen.getByLabelText("터미널 a"), { code: "BracketRight", metaKey: true, shiftKey: true });
    expect(tabs()).toEqual(["false", "true"]);
  });

  it("closes the focused pane on the desktop's ⌘W", async () => {
    launch.mockResolvedValue(shellSession("b"));
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "좌우로 나누기" }));
    (await screen.findByLabelText("터미널 b")).focus();
    const event = new Event(CLOSE_EVENT, { cancelable: true });
    act(() => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(onAction).toHaveBeenCalledWith({ type: "close-terminal", terminalHandle: "b" });
    expect(screen.queryByLabelText("터미널 b")).toBeNull();
  });

  it("leaves ⌘W to the board for a lone shell", () => {
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    screen.getByLabelText("터미널 a").focus();
    const event = new Event(CLOSE_EVENT, { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("starts a new session in the shell's worktree", () => {
    render(<ShellMultiplexer agent={shellAgent("a")} onAction={onAction} onOpenLink={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "새 세션" }));
    expect(onAction).toHaveBeenCalledWith({ type: "launch-agent", worktreePath: "/repo/wt", prompt: "" });
  });
});
