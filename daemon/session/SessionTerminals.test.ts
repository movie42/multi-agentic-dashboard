import { describe, expect, it } from "vitest";
import { Orchestration, parseSavedOrchestration } from "../orchestration/Orchestration.ts";
import { SessionRegistry, type PtyProcess } from "./SessionRegistry.ts";
import { botRules } from "../bots/botHome.ts";
import { siaTemplate } from "../../src/common/bots/types.ts";
import { CONDUCTOR_TOOLS, conductorInstructions } from "../orchestration/conductorMcp.ts";
import { SessionTerminals, TERMINAL_CLOSE_RULE } from "./SessionTerminals.ts";
import { SESSION_TOOLS, sessionInstructions } from "./sessionTools.ts";

const FOLDER = "/repo";
const LATER = 1_000;

function setup() {
  const ptys = new Map<string, { emit: (data: string) => void; written: string[]; killed: boolean }>();
  const clock = { now: 10_000 };
  const ids = { next: 0 };
  const spawned: Array<{ emit: (data: string) => void; written: string[]; killed: boolean }> = [];
  const registry = new SessionRegistry({
    spawn: (): PtyProcess => {
      const listeners: Array<(data: string) => void> = [];
      const pty = { emit: (data: string) => listeners.forEach((listener) => listener(data)), written: [] as string[], killed: false };
      spawned.push(pty);
      return {
        onData: (listener) => void listeners.push(listener),
        onExit: () => {},
        write: (data) => void pty.written.push(data),
        resize: () => {},
        kill: () => {
          pty.killed = true;
        },
      };
    },
    commandFor: () => ({ file: "x", args: [] }),
    env: {},
    now: () => clock.now,
    newId: () => `s${(ids.next += 1)}`,
    // As the daemon does: every change drops the lines of sessions that are gone.
    onChange: (sessions) => orchestration.prune(new Set(sessions.map((session) => session.id))),
  });
  const orchestration: Orchestration = new Orchestration({ get: (id) => registry.get(id), send: () => {}, onChange: () => {} });
  const terminals = new SessionTerminals({ registry, orchestration });
  const launch = (kind: "claude" | "shell" = "claude", cwd = FOLDER): string => {
    const { id } = registry.launch({ cwd, kind });
    const pty = spawned.at(-1);
    if (pty) ptys.set(id, pty);
    return id;
  };
  const open = (owner: string, command = "", cwd = FOLDER, title = command) => {
    const before = spawned.length;
    const opened = terminals.open(owner, { cwd, command, title });
    const pty = spawned.at(-1);
    if (spawned.length > before && pty) ptys.set(opened.id, pty);
    return opened;
  };
  const written = (id: string) => ptys.get(id)?.written ?? [];
  const emit = (id: string, data: string) => ptys.get(id)?.emit(data);
  const prompt = (id: string, { cwd = FOLDER, jobs = 0 } = {}) => {
    emit(id, `\x1b]633;P;Jobs=${jobs}\x07\x1b]633;P;Cwd=${cwd}\x07$ `);
    clock.now += LATER;
  };
  const starts = (id: string, command: string) => emit(id, `\x1b]633;C;${command}\x07`);
  const ends = (id: string, after: { cwd?: string; jobs?: number } = {}) => {
    emit(id, "\x1b]633;D;0\x07");
    prompt(id, after);
  };
  /** A terminal `owner` opened whose command has run and finished. */
  const finished = (owner: string, command = "bun test") => {
    const { id } = open(owner, command);
    prompt(id);
    starts(id, command);
    ends(id);
    return id;
  };
  return { registry, orchestration, terminals, clock, launch, open, written, emit, prompt, starts, ends, finished };
}

describe("reusing a terminal a session opened", () => {
  it("runs the next command in the one whose command finished, under the new command's title", () => {
    const { registry, launch, open, written, finished } = setup();
    const me = launch();
    const shell = finished(me);
    expect(open(me, "bun run build")).toEqual({ id: shell, reused: true });
    expect(written(shell)).toEqual(["bun test\r", "bun run build\r"]);
    expect(registry.get(shell)?.title).toBe("bun run build");
  });

  it("keeps the last command's log above the next one's", async () => {
    const { registry, launch, open, emit, starts, ends } = setup();
    const me = launch();
    const { id } = open(me, "bun test");
    starts(id, "bun test");
    emit(id, "FAIL login.test.ts\r\n");
    ends(id);
    expect(open(me, "bun run build").reused).toBe(true);
    starts(id, "bun run build");
    emit(id, "built\r\n");
    expect(await registry.log(id, 40)).toMatch(/FAIL login\.test\.ts[\s\S]*built/);
  });

  it("goes back to the terminal's folder first when a command left it elsewhere", () => {
    const { launch, open, written, prompt, starts, ends } = setup();
    const me = launch();
    const { id } = open(me, "cd web && bun test");
    prompt(id);
    starts(id, "cd web && bun test");
    ends(id, { cwd: "/repo/it's web" });
    expect(open(me, "bun run build")).toEqual({ id, reused: true });
    expect(written(id).at(-1)).toBe("cd '/repo' && bun run build\r");
  });

  it("opens a new one while the command still runs", () => {
    const { launch, open, prompt, starts } = setup();
    const me = launch();
    const { id } = open(me, "bun run dev");
    prompt(id);
    starts(id, "bun run dev");
    expect(open(me, "bun test").reused).toBe(false);
  });

  it("opens a new one while the shell has not taken its first command yet, the first prompt included", () => {
    const { launch, open, prompt } = setup();
    const me = launch();
    const first = open(me, "bun run dev");
    expect(open(me, "bun test").reused).toBe(false);
    prompt(first.id);
    expect(open(me, "bun test").reused).toBe(false);
  });

  it("gives two commands asked for at once two terminals", () => {
    const { launch, open, finished } = setup();
    const me = launch();
    const shell = finished(me);
    expect(open(me, "bun run lint").id).toBe(shell);
    expect(open(me, "bun run build").reused).toBe(false);
  });

  it("opens a new one right after a prompt, when typed-ahead lines may still start", () => {
    const { launch, open, clock, finished } = setup();
    const me = launch();
    finished(me);
    clock.now -= LATER;
    expect(open(me, "bun run lint").reused).toBe(false);
  });

  it("opens a new one when the shell reports no command marks", () => {
    const { launch, open, emit, clock } = setup();
    const me = launch();
    const { id } = open(me);
    emit(id, "bash-3.2$ ");
    clock.now += LATER;
    expect(open(me, "bun test").reused).toBe(false);
  });

  it("opens a new one while the shell has a stopped or background job", () => {
    const { launch, open, prompt, starts, ends } = setup();
    const me = launch();
    const { id } = open(me, "bun run dev &");
    prompt(id);
    starts(id, "bun run dev &");
    ends(id, { jobs: 1 });
    expect(open(me, "bun test").reused).toBe(false);
  });

  it("leaves a terminal with unsent text in it alone until that line is gone", () => {
    const { registry, launch, open, written, prompt, finished } = setup();
    const me = launch();
    const shell = finished(me);
    registry.write(shell, "git sta");
    expect(open(me, "bun run lint").reused).toBe(false);
    registry.write(shell, "\x03");
    prompt(shell);
    expect(open(me, "bun run build")).toEqual({ id: shell, reused: true });
    expect(written(shell).at(-1)).toBe("bun run build\r");
  });

  it("leaves alone a terminal where text was typed while its command ran, but not one stopped with Ctrl+C", () => {
    const { registry, launch, open, prompt, starts, ends } = setup();
    const me = launch();
    const { id } = open(me, "bun run dev");
    prompt(id);
    starts(id, "bun run dev");
    registry.write(id, "git sta");
    ends(id);
    const second = open(me, "bun run dev");
    expect(second.reused).toBe(false);
    prompt(second.id);
    starts(second.id, "bun run dev");
    registry.write(second.id, "\x03");
    ends(second.id);
    expect(open(me, "bun test")).toEqual({ id: second.id, reused: true });
  });

  it("does not take a terminal of another folder, of another session, or one a person opened from the session", () => {
    const { orchestration, launch, open, prompt, finished } = setup();
    const me = launch();
    const other = launch();
    finished(other);
    const persons = launch("shell");
    orchestration.connect(me, persons, "delegate");
    prompt(persons);
    expect(open(me, "bun test").reused).toBe(false);
    finished(me);
    expect(open(me, "bun test", "/elsewhere").reused).toBe(false);
  });

  it("still knows its terminals after a daemon restart and after a handoff to a fresh session", () => {
    const { registry, orchestration, launch, open, finished } = setup();
    const me = launch();
    const shell = finished(me);
    orchestration.load(parseSavedOrchestration(JSON.parse(JSON.stringify(orchestration.snapshot(registry.list())))));
    const fresh = launch();
    orchestration.handover(me, fresh);
    expect(open(fresh, "bun run build")).toEqual({ id: shell, reused: true });
  });
});

describe("closing a terminal a session opened", () => {
  it("is told the same way everywhere: a finished one stays open for its log, failed or not, until the person asks", () => {
    expect(TERMINAL_CLOSE_RULE).toContain("stays open, whether it succeeded or failed");
    expect(TERMINAL_CLOSE_RULE).toContain("only when the person asks");
    const described = (tools: ReadonlyArray<{ name: string; description: string }>) => tools.find((tool) => tool.name === "close_terminal")?.description;
    const texts = [sessionInstructions(), conductorInstructions(), conductorInstructions(true), botRules(siaTemplate(0), "/home/sia"), described(SESSION_TOOLS), described(CONDUCTOR_TOOLS)];
    texts.forEach((text) => {
      expect(text).toContain(TERMINAL_CLOSE_RULE);
      expect(text).not.toContain("nothing more to read");
    });
  });

  it("closes its own, running or not, and no one else's", () => {
    const { registry, orchestration, terminals, launch, open, starts, prompt } = setup();
    const me = launch();
    const other = launch();
    const { id } = open(me, "bun run dev");
    prompt(id);
    starts(id, "bun run dev");
    const persons = launch("shell");
    orchestration.connect(me, persons, "delegate");
    expect(terminals.close(other, id)).toBe(false);
    expect(terminals.close(me, persons)).toBe(false);
    expect(terminals.close(me, other)).toBe(false);
    expect(terminals.close(me, id)).toBe(true);
    expect(registry.get(id)).toBeNull();
    expect(registry.get(persons)).not.toBeNull();
  });
});

describe("when the session that opened terminals closes", () => {
  it("closes the ones at rest and leaves running ones, unknown ones and a person's", () => {
    const { registry, orchestration, launch, open, prompt, starts, finished } = setup();
    const me = launch();
    const server = open(me, "bun run dev").id;
    prompt(server);
    starts(server, "bun run dev");
    const unknown = open(me, "bun run lint").id;
    const persons = launch("shell");
    orchestration.connect(me, persons, "delegate");
    prompt(persons);
    const done = finished(me);
    registry.close(me);
    expect(registry.get(done)).toBeNull();
    expect([server, unknown, persons].map((id) => registry.get(id)?.id)).toEqual([server, unknown, persons]);
  });

  it("closes nothing when the session was handed off to a fresh one first", () => {
    const { registry, orchestration, launch, finished } = setup();
    const me = launch();
    const shell = finished(me);
    orchestration.handover(me, launch());
    registry.close(me);
    expect(registry.get(shell)?.id).toBe(shell);
  });

  it("hands the terminals to the session its conversation was resumed in instead of closing them", () => {
    const { registry, launch, open, finished } = setup();
    const me = launch();
    const shell = finished(me);
    registry.signal(me, { event: "SessionStart", conversationId: "after-clear" });
    const resumed = registry.launch({ cwd: FOLDER, resumeSessionId: "after-clear" }).id;
    registry.close(me);
    expect(open(resumed, "bun run build")).toEqual({ id: shell, reused: true });
  });
});
