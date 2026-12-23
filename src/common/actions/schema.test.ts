import { describe, expect, it } from "vitest";
import { actionRequestSchema, invalidActionMessage, MAX_CLOSE_TERMINALS } from "./schema";
import { MAX_SESSION_INPUT } from "./limits";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";
const ok = (value: unknown) => actionRequestSchema.safeParse(value).success;

describe("actionRequestSchema", () => {
  it("accepts a line between two sessions and a launch that connects the new session", () => {
    expect(ok({ type: "connect-sessions", from: "a", to: "b", kind: "report", prompt: null })).toBe(true);
    expect(ok({ type: "connect-sessions", from: "a", to: "b", kind: "fork", prompt: null })).toBe(false);
    expect(ok({ type: "launch-agent", worktreePath: "/w", prompt: "", link: { from: "a", kind: "delegate" } })).toBe(true);
    expect(ok({ type: "launch-agent", worktreePath: "/w", prompt: "", link: { from: "", kind: "delegate" } })).toBe(false);
  });

  it.each([
    [{ type: "send-prompt", terminalHandle: "t", text: "hi" }, true],
    [{ type: "send-prompt", terminalHandle: "t", text: "   " }, false],
    [{ type: "send-prompt", terminalHandle: "t", text: "x".repeat(20_000) }, true],
    [{ type: "send-prompt", terminalHandle: "t", text: "x".repeat(MAX_SESSION_INPUT + 1) }, false],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "pick", name: "choose", context: { plan: "A" } }, true],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "pick me", name: "choose", context: {} }, false],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "p".repeat(129), name: "choose", context: {} }, false],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "pick", name: "choose", context: { big: "x".repeat(MAX_SESSION_INPUT) } }, true],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "pick", name: "choose", context: { big: "x".repeat(MAX_SESSION_INPUT + 1) } }, false],
    [{ type: "a2ui-action", terminalHandle: "t", surfaceId: "pick", name: "choose", context: { a: "x".repeat(MAX_SESSION_INPUT), b: "x".repeat(MAX_SESSION_INPUT) } }, false],
    [{ type: "launch-agent", worktreePath: "/w", prompt: "" }, true],
    [{ type: "launch-agent", worktreePath: "w", prompt: "" }, false],
    [{ type: "rename-session", sessionId: SESSION, title: "새 제목" }, true],
    [{ type: "rename-session", sessionId: SESSION, title: "줄\n바꿈" }, false],
    [{ type: "rename-session", sessionId: "nope", title: "t" }, false],
    [{ type: "bookmark-session", sessionId: SESSION, name: "n", cwd: "/c", memo: "x".repeat(501) }, false],
    [{ type: "open-artifact", target: "/f" }, true],
    [{ type: "open-source-link", url: "https://www.figma.com/design/k/f" }, true],
    [{ type: "open-source-link", url: "file:///etc/passwd" }, false],
    [{ type: "open-source-link", url: "notion://www.notion.so/p" }, false],
    [{ type: "reveal-in-finder", target: "/tmp/a.png" }, true],
    [{ type: "reveal-in-finder", target: "a.png" }, false],
    [{ type: "open-terminal", worktreePath: "/w" }, true],
    [{ type: "open-terminal", worktreePath: "/w", openedFrom: { sessionId: "s1", title: "결제 API" } }, true],
    [{ type: "open-terminal", worktreePath: "/w", openedFrom: { sessionId: "", title: "결제 API" } }, false],
    [{ type: "open-terminal", worktreePath: "/w", openedFrom: { sessionId: "s1", title: "줄\n바꿈" } }, false],
    [{ type: "run-project-command", worktreePath: "/w", projectPath: "/p", name: "빌드" }, true],
    [{ type: "run-project-command", worktreePath: "/w", projectPath: "/p", name: "" }, false],
    [{ type: "focus-terminal", terminalHandle: "t" }, false],
    [{ type: "toggle-voice", terminalHandle: "t" }, true],
    [{ type: "read-voice", terminalHandle: "t" }, true],
    [{ type: "choose-option", terminalHandle: "t", option: 3 }, false],
    [{ type: "answer-permission", requestId: "r", answer: { behavior: "allow", suggestionIndex: null } }, false],
    [{ type: "close-terminals", terminalHandles: ["a", "b"] }, true],
    [{ type: "close-terminals", terminalHandles: [] }, false],
    [{ type: "close-terminals", terminalHandles: Array.from({ length: MAX_CLOSE_TERMINALS + 1 }, (_, i) => `t${i}`) }, false],
    [{ type: "hand-off-session", terminalHandle: "t" }, true],
    [{ type: "hand-off-session", terminalHandle: "" }, false],
    [{ type: "unknown" }, false],
    [null, false],
  ])("%j → %s", (value, expected) => {
    expect(ok(value)).toBe(expected);
  });
});

describe("invalidActionMessage", () => {
  it("says how long a session input was and how long it may be", () => {
    const body = { type: "send-prompt", terminalHandle: "t", text: "x".repeat(MAX_SESSION_INPUT + 1) };
    expect(invalidActionMessage(body)).toBe(`보낼 내용이 너무 길어요 (${(MAX_SESSION_INPUT + 1).toLocaleString("ko-KR")}자 / 최대 ${MAX_SESSION_INPUT.toLocaleString("ko-KR")}자)`);
  });

  it.each([
    ["launch-agent", { type: "launch-agent", worktreePath: "/w" }, "prompt"],
    ["launch-conductor", { type: "launch-conductor" }, "prompt"],
    ["connect-sessions", { type: "connect-sessions", from: "a", to: "b", kind: "delegate" }, "prompt"],
    ["edit-link", { type: "edit-link", linkId: "l" }, "prompt"],
  ])("says the same for a long %s", (_name, body, field) => {
    expect(invalidActionMessage({ ...body, [field]: "가".repeat(MAX_SESSION_INPUT + 1) })).toBe("보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)");
  });

  it("says the same for a long answer to a question", () => {
    const long = "가".repeat(MAX_SESSION_INPUT + 1);
    const message = "보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)";
    expect(invalidActionMessage({ type: "a2ui-action", terminalHandle: "t", surfaceId: "s", name: "n", context: { form: { text: long } } })).toBe(message);
    expect(invalidActionMessage({ type: "answer-permission", terminalHandle: "t", requestId: "r", answer: { behavior: "answer", answers: { q: long } } })).toBe(message);
    expect(invalidActionMessage({ type: "answer-permission", terminalHandle: "t", requestId: "r", answer: { behavior: "deny", message: long } })).toBe(message);
    const half = "가".repeat(MAX_SESSION_INPUT);
    expect(invalidActionMessage({ type: "a2ui-action", terminalHandle: "t", surfaceId: "s", name: "n", context: { a: half, b: half } })).toBe("보낼 내용이 너무 길어요 (400,000자 / 최대 200,000자)");
  });

  it("keeps the plain message for a long title", () => {
    expect(invalidActionMessage({ type: "rename-terminal", terminalHandle: "t", title: "x".repeat(MAX_SESSION_INPUT + 1) })).toBe("invalid action");
  });

  it("keeps the plain message for any other invalid action", () => {
    expect(invalidActionMessage({ type: "unknown" })).toBe("invalid action");
    expect(invalidActionMessage(null)).toBe("invalid action");
  });
});
