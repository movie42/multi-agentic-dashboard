import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { asksForTrust, MAX_PROMPT_ARG_BYTES, SessionRegistry, trimChunks, type PtyProcess, type SpawnPty } from "./SessionRegistry.ts";

interface FakePty extends PtyProcess {
  emitData(data: string): void;
  emitExit(exitCode: number): void;
  written: string[];
  killed: boolean;
}

function fakePty(): FakePty {
  let onData: (data: string) => void = () => {};
  let onExit: (event: { exitCode: number }) => void = () => {};
  const pty: FakePty = {
    written: [],
    killed: false,
    onData: (listener) => {
      onData = listener;
    },
    onExit: (listener) => {
      onExit = listener;
    },
    write: (data) => {
      pty.written.push(data);
    },
    resize: () => {},
    kill: () => {
      pty.killed = true;
    },
    emitData: (data) => onData(data),
    emitExit: (exitCode) => onExit({ exitCode }),
  };
  return pty;
}

function setup(scrollbackLimit = 1024, secretOf?: (ref: { item: string; key: string }) => string | null, env: Record<string, string> = {}) {
  const ptys: FakePty[] = [];
  const spawn = vi.fn<SpawnPty>(() => {
    const pty = fakePty();
    ptys.push(pty);
    return pty;
  });
  const onChange = vi.fn();
  let id = 0;
  const registry = new SessionRegistry({
    spawn,
    commandFor: ({ id: sessionId, kind, prompt, resumeSessionId }) =>
      kind === "shell"
        ? { file: "zsh", args: [] }
        : { file: "claude", args: [...(resumeSessionId ? ["--resume", resumeSessionId] : ["--session-id", sessionId]), ...(prompt ? [prompt] : [])] },
    env: { TERM: "xterm-256color", ...env },
    now: () => 1000,
    newId: () => `s${++id}`,
    scrollbackLimit,
    onChange,
    ...(secretOf ? { secretOf } : {}),
  });
  return { registry, spawn, ptys, onChange };
}

describe("SessionRegistry long first prompts", () => {
  const one = "가".repeat(200_000);

  it("starts Claude with one 200,000 character prompt as an argument", () => {
    const { registry, spawn } = setup();
    registry.launch({ cwd: "/repo", prompt: one });
    expect(spawn.mock.calls[0]?.[1]?.at(-1) === one).toBe(true);
  });

  it("keeps the argument limit under what the system lets a process start with", () => {
    const text = "가".repeat(Math.floor(MAX_PROMPT_ARG_BYTES / 3));
    const run = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.argv[1].length))", text], { encoding: "utf8" });
    expect(run.stdout).toBe(String(text.length));
  });

  it("pastes a longer prompt once Claude shows its input box, after the folder question", async () => {
    vi.useFakeTimers();
    try {
      const { registry, spawn, ptys } = setup();
      const prompt = `${one}\n${one}`;
      const session = registry.launch({ cwd: "/repo", prompt });
      expect(session).toMatchObject({ status: "working", prompted: true });
      expect(spawn.mock.calls[0]?.[1]?.join(" ").includes("가")).toBe(false);
      ptys[0]?.emitData("Do you trust this folder?\r\n❯ 1. Yes, I trust this folder\r\n");
      await vi.advanceTimersByTimeAsync(2000);
      expect(ptys[0]?.written).toEqual([]);
      ptys[0]?.emitData("\x1b[2J\x1b[H────\r\n❯ \r\n────");
      await vi.advanceTimersByTimeAsync(2000);
      expect(ptys[0]?.written.length).toBe(2);
      expect(ptys[0]?.written[0] === `\x1b[200~${prompt}\x1b[201~`).toBe(true);
      expect(ptys[0]?.written[1]).toBe("\r");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not type into a session that closed before it was ready", async () => {
    vi.useFakeTimers();
    try {
      const { registry, ptys } = setup();
      const session = registry.launch({ cwd: "/repo", prompt: one + one });
      registry.close(session.id);
      await vi.advanceTimersByTimeAsync(2000);
      expect(ptys[0]?.written).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("SessionRegistry canvas agents", () => {
  it("puts a canvas agent's secrets into the process env only and records what to restore", () => {
    const { registry, spawn } = setup(1024, (ref) => (ref.key === "API_TOKEN" ? "token-value" : null));
    const session = registry.launch({ cwd: "/repo", prompt: "go", harness: "너의 역할: 개발자.", secrets: [{ item: "k", key: "API_TOKEN" }, { item: "k", key: "MISSING" }], model: "sonnet" });
    const [, args, options] = spawn.mock.calls[0] ?? [];
    expect(options?.env).toMatchObject({ TERM: "xterm-256color", API_TOKEN: "token-value" });
    expect(options?.env).not.toHaveProperty("MISSING");
    expect(args?.join(" ")).not.toContain("token-value");
    expect(session.agent).toEqual({ harness: "너의 역할: 개발자.", secrets: [{ item: "k", key: "API_TOKEN" }, { item: "k", key: "MISSING" }], model: "sonnet", effort: null });
  });

  it("never lets a secret replace a variable that steers the session itself", () => {
    const { registry, spawn } = setup(1024, () => "/evil");
    registry.launch({ cwd: "/repo", harness: "h", secrets: [{ item: "k", key: "TERM" }, { item: "k", key: "PATH" }, { item: "k", key: "DYLD_INSERT_LIBRARIES" }] });
    const env = spawn.mock.calls[0]?.[2]?.env;
    expect(env).toMatchObject({ TERM: "xterm-256color" });
    expect(env).not.toHaveProperty("PATH");
    expect(env).not.toHaveProperty("DYLD_INSERT_LIBRARIES");
  });

  it("puts a secret over a token the daemon itself was started with", () => {
    const { registry, spawn } = setup(1024, () => "canvas-token", { GITHUB_TOKEN: "daemon-token" });
    registry.launch({ cwd: "/repo", harness: "h", secrets: [{ item: "k", key: "GITHUB_TOKEN" }] });
    expect(spawn.mock.calls[0]?.[2]?.env).toMatchObject({ GITHUB_TOKEN: "canvas-token" });
  });
});

describe("SessionRegistry", () => {
  it("spawns the command in the given folder with this session's arguments", () => {
    const { registry, spawn } = setup();
    const session = registry.launch({ cwd: "/repo" });
    expect(session).toMatchObject({ id: "s1", cwd: "/repo", kind: "claude", status: "idle", prompted: false, exitCode: null });
    expect(spawn).toHaveBeenCalledWith("claude", ["--session-id", "s1"], expect.objectContaining({ cwd: "/repo" }));
  });

  it("starts working when launched with a first prompt", () => {
    const { registry, spawn } = setup();
    const session = registry.launch({ cwd: "/repo", prompt: "fix the bug" });
    expect(session).toMatchObject({ status: "working", prompted: true });
    expect(spawn).toHaveBeenCalledWith("claude", ["--session-id", "s1", "fix the bug"], expect.anything());
  });

  it("resumes under the resumed session's own id, and does not start it twice", () => {
    const { registry, spawn, ptys } = setup();
    const session = registry.launch({ cwd: "/repo", resumeSessionId: "old-1" });
    expect(session).toMatchObject({ id: "old-1", prompted: true, status: "idle" });
    expect(spawn).toHaveBeenCalledWith("claude", ["--resume", "old-1"], expect.anything());
    expect(registry.launch({ cwd: "/repo", resumeSessionId: "old-1" })).toBe(session);
    expect(spawn).toHaveBeenCalledTimes(1);
    ptys[0]?.emitExit(0);
    registry.launch({ cwd: "/repo", resumeSessionId: "old-1" });
    expect(spawn).toHaveBeenCalledTimes(2);
    expect(registry.get("old-1")?.status).toBe("idle");
    ptys[0]?.emitExit(1);
    expect(registry.get("old-1")?.status).toBe("idle");
  });

  it("opens a plain shell that ignores prompt and resume", () => {
    const { registry, spawn } = setup();
    const session = registry.launch({ cwd: "/repo", kind: "shell", prompt: "ls", resumeSessionId: "old-1" });
    expect(session).toMatchObject({ id: "s1", kind: "shell", prompted: false });
    expect(spawn).toHaveBeenCalledWith("zsh", [], expect.anything());
  });

  it("follows the folder a shell moves to, keeping the folder it was opened in", () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo", kind: "shell" });
    ptys[0]?.emitData("\x1b]633;P;Cwd=/repo/src\x07$ ");
    expect(registry.get("s1")?.shell?.cwd).toBe("/repo/src");
    expect(registry.get("s1")?.cwd).toBe("/repo");
  });

  it("keeps the title a shell was opened with, and gives a Claude session none", () => {
    const { registry } = setup();
    expect(registry.launch({ cwd: "/repo", kind: "shell", title: "  결제 API 로그  " }).title).toBe("결제 API 로그");
    expect(registry.launch({ cwd: "/repo", kind: "shell" }).title).toBeNull();
    expect(registry.launch({ cwd: "/repo", title: "무시" }).title).toBeNull();
  });

  it("remembers that the session has received a prompt", () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    registry.signal("s1", { event: "UserPromptSubmit" });
    registry.signal("s1", { event: "Stop" });
    expect(registry.get("s1")).toMatchObject({ status: "idle", prompted: true });
  });

  it("follows the conversation the terminal moves to with /resume or /clear", () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    expect(registry.get("s1")?.conversationId).toBeNull();
    registry.signal("s1", { event: "SessionStart", conversationId: "s1" });
    registry.signal("s1", { event: "SessionStart", conversationId: "picked" });
    expect(registry.get("s1")?.conversationId).toBe("picked");
  });

  it("shows a /compact as work until the compacted session starts, without ending a turn an automatic one interrupts", () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    registry.signal("s1", { event: "PreCompact", compactTrigger: "manual" });
    expect(registry.get("s1")?.status).toBe("working");
    registry.signal("s1", { event: "SessionStart", sessionSource: "compact" });
    expect(registry.get("s1")?.status).toBe("idle");

    registry.signal("s1", { event: "UserPromptSubmit" });
    registry.signal("s1", { event: "PreCompact", compactTrigger: "auto" });
    registry.signal("s1", { event: "SessionStart", sessionSource: "compact" });
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("stops showing work when a /compact ends without compacting, which sends no hook", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    ptys[0]?.emitData("\u276f /compact\r\n");
    registry.signal("s1", { event: "PreCompact", compactTrigger: "manual" });
    expect(registry.get("s1")?.status).toBe("working");
    ptys[0]?.emitData("  \u23bf\x1b[2CNot\x1b[1Cenough\x1b[1Cmessages\x1b[1Cto\x1b[1Ccompact.\r\n");
    await vi.waitFor(() => expect(registry.get("s1")?.status).toBe("idle"));

    registry.signal("s1", { event: "UserPromptSubmit" });
    ptys[0]?.emitData("  \u23bf  Read 3 files\r\n");
    await registry.screen("s1");
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("keeps showing a /compact as work while an earlier one's result is still on screen", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    ptys[0]?.emitData("\u276f /compact\r\n  \u23bf  Not enough messages to compact.\r\n\u276f say hi\r\n\u23fa hi\r\n\u276f /compact\r\n");
    registry.signal("s1", { event: "PreCompact", compactTrigger: "manual" });
    ptys[0]?.emitData("\u273b Compacting conversation\u2026\r\n");
    await registry.screen("s1");
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("is idle after /clear even when a failed /compact left the session working", () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    registry.signal("s1", { event: "PreCompact", compactTrigger: "manual" });
    registry.signal("s1", { event: "SessionStart", sessionSource: "clear", conversationId: "fresh" });
    expect(registry.get("s1")).toMatchObject({ status: "idle", conversationId: "fresh" });
  });

  it("waits on the user while Claude asks whether to trust the folder, then goes on once hooks start", () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/new", prompt: "go" });
    ptys[0]?.emitData("\x1b[1mYes, I trust\x1b[0m ");
    ptys[0]?.emitData("this folder");
    expect(registry.get("s1")?.status).toBe("waiting");
    registry.signal("s1", { event: "SessionStart" });
    expect(registry.get("s1")?.status).toBe("idle");
    registry.signal("s1", { event: "UserPromptSubmit" });
    expect(registry.get("s1")?.status).toBe("working");
    ptys[0]?.emitData("the reply says: trust this folder");
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("turns idle and interrupted when Esc stops a running turn, and clears it on the next prompt", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo", prompt: "count" });
    registry.signal("s1", { event: "UserPromptSubmit" });
    registry.write("s1", "\x1b");
    ptys[0]?.emitData("  381\r\n  \u23bf\x1b[2CInterrupted\x1b[1C\u00b7\x1b[1CWhat should Claude do instead?\r\n");
    await vi.waitFor(() => expect(registry.get("s1")).toMatchObject({ status: "idle", interrupted: true }));
    registry.signal("s1", { event: "UserPromptSubmit" });
    expect(registry.get("s1")).toMatchObject({ status: "working", interrupted: false });
  });

  it("ignores an Interrupted line the agent prints without Esc", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo", prompt: "explain" });
    ptys[0]?.emitData("  \u23bf  Interrupted · What should Claude do instead?\r\n");
    await registry.screen("s1");
    expect(registry.get("s1")).toMatchObject({ status: "working", interrupted: false });
  });

  it("goes back to idle once the trust question leaves the screen, even when no hook follows", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/new" });
    ptys[0]?.emitData(" Quick safety check\r\n\r\n \u276f No, exit\r\n   Yes, I trust this folder\r\n\r\n enter to confirm\r\n");
    expect(registry.get("s1")?.status).toBe("waiting");
    ptys[0]?.emitData("\x1b[2J\x1b[H\u2500\u2500\u2500\u2500\u2500\u2500\r\n\u276f \r\n\u2500\u2500\u2500\u2500\u2500\u2500\r\n");
    await vi.waitFor(() => expect(registry.get("s1")?.status).toBe("idle"));
    ptys[0]?.emitData("more output");
    await registry.screen("s1");
    expect(registry.get("s1")?.status).toBe("idle");
  });

  it("recognises the trust question through terminal control codes", () => {
    expect(asksForTrust("\x1b[2K\x1b[1G ❯ Yes,\x1b[1CI\x1b[1Ctrust\x1b[1Cthis\x1b[1Cfolder")).toBe(true);
    expect(asksForTrust("hello")).toBe(false);
  });

  it("replays earlier output to a late attacher and streams new output", () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    ptys[0]?.emitData("hello ");
    const output = vi.fn();
    const attachment = registry.attach("s1", { output, exit: vi.fn() });
    expect(attachment?.scrollback).toBe("hello ");
    ptys[0]?.emitData("world");
    expect(output).toHaveBeenCalledWith("world");
    attachment?.detach();
    ptys[0]?.emitData("!");
    expect(output).toHaveBeenCalledTimes(1);
  });

  it("keeps only the newest output within the scrollback limit", () => {
    expect(trimChunks(["aaaa", "bbbb", "cc"], 6)).toEqual(["bbbb", "cc"]);
    expect(trimChunks(["aaaa", "bbbb", "cc"], 4)).toEqual(["bb", "cc"]);
    expect(trimChunks(["abcdefgh"], 3)).toEqual(["fgh"]);
  });

  it("applies hook signals and reports each change", () => {
    const { registry, onChange } = setup();
    registry.launch({ cwd: "/repo" });
    registry.signal("s1", { event: "UserPromptSubmit" });
    expect(registry.get("s1")?.status).toBe("working");
    expect(onChange).toHaveBeenLastCalledWith([expect.objectContaining({ id: "s1", status: "working" })]);
    expect(registry.signal("missing", { event: "Stop" })).toBe(false);
  });

  it("marks the session exited and tells attachers when the process ends", () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    const exit = vi.fn();
    registry.attach("s1", { output: vi.fn(), exit });
    ptys[0]?.emitExit(0);
    expect(registry.get("s1")).toMatchObject({ status: "exited", exitCode: 0 });
    expect(exit).toHaveBeenCalledWith(0);
    registry.write("s1", "ignored");
    expect(ptys[0]?.written).toEqual([]);
  });

  it("kills a live process on close and forgets the session", () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    expect(registry.close("s1")).toBe(true);
    expect(ptys[0]?.killed).toBe(true);
    expect(registry.list()).toEqual([]);
  });

  it("keeps the live screen of each session and returns its rows", async () => {
    const { registry, ptys } = setup();
    registry.launch({ cwd: "/repo" });
    ptys[0]?.emitData("first\r\n\u276f typed");
    const lines = await registry.screen("s1");
    expect(lines?.slice(0, 2)).toEqual(["first", "\u276f typed"]);
    await expect(registry.screen("missing")).resolves.toBeNull();
  });

  it("forgets an exited session after a while, but not one resumed under the same id", () => {
    vi.useFakeTimers();
    try {
      const { registry, ptys } = setup();
      registry.launch({ cwd: "/repo" });
      ptys[0]?.emitExit(0);
      registry.launch({ cwd: "/repo", resumeSessionId: "s1" });
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect(registry.get("s1")?.status).not.toBe("exited");
      ptys[1]?.emitExit(0);
      vi.advanceTimersByTime(10 * 60 * 1000);
      expect(registry.get("s1")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("keeps the model and context share from the status line and passes usage on", () => {
    const { registry, onChange } = setup();
    const onUsage = vi.fn();
    const withUsage = new SessionRegistry({
      spawn: () => fakePty(),
      commandFor: () => ({ file: "claude", args: [] }),
      env: {},
      now: () => 5000,
      newId: () => "u1",
      onUsage,
    });
    withUsage.launch({ cwd: "/repo" });
    const usage = { session: { percent: 10, resetsAt: null }, weekly: null };
    withUsage.report("u1", { model: "Opus 5.5", context: { percent: 30, tokens: 120000, windowSize: 1000000 }, effort: "high", modelId: null, usage });
    expect(withUsage.get("u1")).toMatchObject({ model: "Opus 5.5", context: { percent: 30, tokens: 120000, windowSize: 1000000 }, effort: "high" });
    expect(onUsage).toHaveBeenCalledWith({ ...usage, receivedAt: 5000 });
    withUsage.report("u1", { model: null, context: null, effort: null, modelId: null, usage: null });
    expect(withUsage.get("u1")?.effort).toBe("high");
    expect(withUsage.get("u1")?.context).toBeNull();
    withUsage.report("u1", { model: "Haiku", context: null, effort: null, modelId: null, usage: null });
    expect(withUsage.get("u1")?.effort).toBeNull();

    registry.launch({ cwd: "/repo" });
    onChange.mockClear();
    registry.report("s1", { model: "Sonnet", context: null, effort: null, modelId: null, usage: null });
    registry.report("s1", { model: "Sonnet", context: null, effort: null, modelId: null, usage: null });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(registry.report("none", { model: null, context: null, effort: null, modelId: null, usage: null })).toBe(false);
  });

  it("reopens saved sessions with their original start time, skipping one that fails to spawn", () => {
    const { registry, spawn } = setup();
    spawn.mockImplementationOnce(() => {
      throw new Error("no such directory");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const restored = registry.restore([
      { startedAt: 5, launch: { cwd: "/gone", resumeSessionId: "old" } },
      { startedAt: 10, launch: { cwd: "/repo", resumeSessionId: "talk" } },
      { startedAt: 20, launch: { cwd: "/repo", kind: "shell" } },
    ]);
    expect(restored.map((session) => [session.id, session.kind, session.startedAt])).toEqual([
      ["talk", "claude", 10],
      ["s1", "shell", 20],
    ]);
    expect(spawn).toHaveBeenLastCalledWith("zsh", [], expect.objectContaining({ cwd: "/repo" }));
    expect(spawn).toHaveBeenNthCalledWith(2, "claude", ["--resume", "talk"], expect.objectContaining({ cwd: "/repo" }));
    expect(registry.get("talk")?.prompted).toBe(true);
  });

  it("reopens a saved terminal under its old id, so the line to whoever opened it survives", () => {
    const { registry } = setup();
    const [shell] = registry.restore([{ startedAt: 20, id: "term-1", launch: { cwd: "/repo", kind: "shell" } }]);
    expect(shell?.id).toBe("term-1");
    expect(registry.get("term-1")?.kind).toBe("shell");
  });

  it("holds a permission request until the dashboard answers it", async () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    const pending = registry.holdPermission("s1", { toolName: "Bash", toolInput: { command: "ls" }, suggestions: [] });
    const permission = registry.get("s1")?.permission;
    expect(permission).toMatchObject({ toolName: "Bash", toolInput: { command: "ls" } });
    expect(registry.answerPermission("s1", "wrong", { behavior: "allow", suggestionIndex: null })).toBe(false);
    expect(registry.answerPermission("s1", permission?.id ?? "", { behavior: "allow", suggestionIndex: null })).toBe(true);
    await expect(pending).resolves.toEqual({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
    expect(registry.get("s1")?.permission).toBeNull();
  });

  it("leaves waiting once the dashboard answers, without waiting for the tool to finish", () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    registry.signal("s1", { event: "UserPromptSubmit" });
    void registry.holdPermission("s1", { toolName: "Bash", toolInput: {}, suggestions: [] });
    registry.signal("s1", { event: "Notification", notificationType: "permission_prompt" });
    expect(registry.get("s1")?.status).toBe("waiting");
    registry.answerPermission("s1", registry.get("s1")?.permission?.id ?? "", { behavior: "allow", suggestionIndex: null });
    expect(registry.get("s1")?.status).toBe("working");
  });

  it("keeps a held request while a parallel tool finishes, and lets go once the turn ends", async () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    const pending = registry.holdPermission("s1", { toolName: "Bash", toolInput: {}, suggestions: [] });
    registry.signal("s1", { event: "PostToolUse" });
    expect(registry.get("s1")?.permission).not.toBeNull();
    registry.signal("s1", { event: "Stop" });
    await expect(pending).resolves.toEqual({});
    expect(registry.get("s1")?.permission).toBeNull();
  });

  it("lets go of a held request when the hook stops waiting", async () => {
    const { registry } = setup();
    registry.launch({ cwd: "/repo" });
    const pending = registry.holdPermission("s1", { toolName: "Bash", toolInput: {}, suggestions: [] });
    registry.cancelPermission("s1", registry.get("s1")?.permission?.id ?? "");
    await expect(pending).resolves.toEqual({});
  });
});
