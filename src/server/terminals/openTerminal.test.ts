import { describe, expect, it, vi } from "vitest";
import { openTerminal } from "./openTerminal";

function fakeRunner() {
  return {
    launch: vi.fn(async (request: { cwd: string; kind?: string; title?: string }) => ({ id: "shell-1", ...request })),
    connect: vi.fn(async () => {}),
  };
}

describe("openTerminal", () => {
  it("opens a terminal named after the session it was opened from, linked to that session", async () => {
    const runner = fakeRunner();
    await openTerminal(runner, { worktreePath: "/w", openedFrom: { sessionId: "s1", title: "COMP-763 매장 관리" } });
    expect(runner.launch).toHaveBeenCalledWith({ cwd: "/w", kind: "shell", title: "COMP-763 매장 관리" });
    expect(runner.connect).toHaveBeenCalledWith("s1", "shell-1", "delegate", null);
  });

  it("opens a plain terminal with no line when it was not opened from a session", async () => {
    const runner = fakeRunner();
    await openTerminal(runner, { worktreePath: "/w" });
    expect(runner.launch).toHaveBeenCalledWith({ cwd: "/w", kind: "shell" });
    expect(runner.connect).not.toHaveBeenCalled();
  });
});
