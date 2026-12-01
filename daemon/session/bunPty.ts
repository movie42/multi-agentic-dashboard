import type { PtyProcess, SpawnPty } from "./SessionRegistry.ts";

/** The part of a Bun terminal the daemon uses. */
export interface BunTerminal {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

export interface BunSpawnOptions {
  cwd: string;
  env: Record<string, string>;
  terminal: { cols: number; rows: number; data(terminal: BunTerminal, bytes: Uint8Array): void };
}

/** The part of the `Bun` global the daemon uses; written out here so the rest of the code needs no Bun types. */
export interface BunRuntime {
  spawn(command: string[], options: BunSpawnOptions): { pid: number; terminal?: BunTerminal; exited: Promise<number>; kill(signal?: string): void };
}

function isBunRuntime(value: unknown): value is BunRuntime {
  return typeof value === "object" && value !== null && "spawn" in value && typeof value.spawn === "function";
}

/** The running Bun, or null under Node (vitest). */
export function currentBun(): BunRuntime | null {
  const candidate: unknown = Reflect.get(globalThis, "Bun");
  return isBunRuntime(candidate) ? candidate : null;
}

/**
 * Starts commands in Bun's own pseudo-terminal. node-pty starts the process under Bun but never delivers its
 * output, so the daemon, which runs on Bun, uses this instead.
 */
export function bunPtySpawner(runtime: BunRuntime | null = currentBun()): SpawnPty {
  return (file, args, options): PtyProcess => {
    if (!runtime) throw new Error("The session runner must run on bun: Bun's terminal is not available here.");
    const decoder = new TextDecoder();
    const dataListeners: Array<(data: string) => void> = [];
    const exitListeners: Array<(event: { exitCode: number }) => void> = [];
    const ended: { code: number | null } = { code: null };
    const child = runtime.spawn([file, ...args], {
      cwd: options.cwd,
      // node-pty set TERM from its `name` option; sessions and shell integration expect the same terminal.
      env: { ...options.env, TERM: "xterm-256color" },
      terminal: {
        cols: options.cols,
        rows: options.rows,
        data: (_terminal, bytes) => {
          const text = decoder.decode(bytes, { stream: true });
          if (text) dataListeners.forEach((listener) => listener(text));
        },
      },
    });
    void child.exited.then((code) => {
      ended.code = code;
      exitListeners.forEach((listener) => listener({ exitCode: code }));
    });
    return {
      pid: child.pid,
      onData: (listener) => void dataListeners.push(listener),
      onExit: (listener) => {
        if (ended.code !== null) listener({ exitCode: ended.code });
        else exitListeners.push(listener);
      },
      write: (data) => child.terminal?.write(data),
      resize: (cols, rows) => child.terminal?.resize(cols, rows),
      kill: () => child.kill("SIGHUP"),
    };
  };
}
