import { describe, expect, it } from "vitest";
import { bunPtySpawner, type BunSpawnOptions, type BunRuntime } from "./bunPty.ts";

function fakeRuntime() {
  const calls: string[] = [];
  const state: { options: BunSpawnOptions | null; finish: (code: number) => void } = { options: null, finish: () => {} };
  const terminal = {
    write: (data: string) => calls.push(`write:${data}`),
    resize: (cols: number, rows: number) => calls.push(`resize:${cols}x${rows}`),
    close: () => calls.push("close"),
  };
  const runtime: BunRuntime = {
    spawn: (command, given) => {
      calls.push(`spawn:${command.join(" ")}`);
      state.options = given;
      return { pid: 42, terminal, exited: new Promise<number>((resolve) => (state.finish = resolve)), kill: (signal) => calls.push(`kill:${signal ?? "default"}`) };
    },
  };
  const emit = (bytes: Uint8Array) => state.options?.terminal.data(terminal, bytes);
  return { runtime, calls, emit, finish: (code: number) => state.finish(code), options: () => state.options };
}

describe("bunPtySpawner", () => {
  it("starts the command in a terminal of the asked size, in its folder with its environment", () => {
    const fake = fakeRuntime();
    const pty = bunPtySpawner(fake.runtime)("claude", ["--x", "y"], { cwd: "/w", cols: 100, rows: 30, env: { A: "1" } });
    expect(pty.pid).toBe(42);
    expect(fake.calls).toEqual(["spawn:claude --x y"]);
    expect(fake.options()).toMatchObject({ cwd: "/w", env: { A: "1", TERM: "xterm-256color" }, terminal: { cols: 100, rows: 30 } });
  });

  it("passes typing and resizing through, and hangs up like closing a terminal window (an interactive shell ignores SIGTERM)", () => {
    const fake = fakeRuntime();
    const pty = bunPtySpawner(fake.runtime)("zsh", [], { cwd: "/", cols: 80, rows: 24, env: {} });
    pty.write("ls\r");
    pty.resize(120, 40);
    pty.kill();
    expect(fake.calls.slice(1)).toEqual(["write:ls\r", "resize:120x40", "kill:SIGHUP"]);
  });

  it("hands output over as text, keeping a Korean character split across two chunks whole", () => {
    const fake = fakeRuntime();
    const pty = bunPtySpawner(fake.runtime)("zsh", [], { cwd: "/", cols: 80, rows: 24, env: {} });
    const seen: string[] = [];
    pty.onData((data) => seen.push(data));
    const bytes = new TextEncoder().encode("보리");
    fake.emit(bytes.subarray(0, 4));
    fake.emit(bytes.subarray(4));
    expect(seen.join("")).toBe("보리");
  });

  it("reports the exit code once the process ends, to listeners added before or after", async () => {
    const fake = fakeRuntime();
    const pty = bunPtySpawner(fake.runtime)("zsh", [], { cwd: "/", cols: 80, rows: 24, env: {} });
    const codes: number[] = [];
    pty.onExit(({ exitCode }) => codes.push(exitCode));
    fake.finish(3);
    await new Promise((resolve) => setTimeout(resolve, 0));
    pty.onExit(({ exitCode }) => codes.push(exitCode));
    expect(codes).toEqual([3, 3]);
  });

  it("refuses to start outside bun, saying so", () => {
    expect(() => bunPtySpawner(null)("zsh", [], { cwd: "/", cols: 80, rows: 24, env: {} })).toThrow(/bun/);
  });
});
