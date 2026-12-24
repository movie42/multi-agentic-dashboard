import { spawn } from "node:child_process";
import type { Readable } from "node:stream";

export interface TiedProcess {
  stderr: Readable;
  stop: () => void;
  exited: Promise<void>;
}

// The shell's input is a pipe from this process. It closes when this process stops or dies, and then the shell ends the program.
const SCRIPT = 'exec 3<&0; "$@" 3<&- </dev/null & program=$!; (cat <&3 >/dev/null; kill "$program" 2>/dev/null) & exec 3<&-; wait "$program"';

const commandOf = (file: string, args: readonly string[]) => ({ file: "/bin/sh", args: ["-c", SCRIPT, "sh", file, ...args] });

/** Runs a program that ends with this process, even when this process is killed and can clean nothing up. */
export function spawnTied(file: string, args: readonly string[], env: NodeJS.ProcessEnv): TiedProcess {
  const command = commandOf(file, args);
  const child = spawn(command.file, command.args, { env, stdio: ["pipe", "ignore", "pipe"] });
  const exited = new Promise<void>((resolve) => {
    child.once("exit", () => {
      child.stdin.destroy();
      resolve();
    });
    child.once("error", () => resolve());
  });
  return { stderr: child.stderr, stop: () => void child.stdin.destroy(), exited };
}
spawnTied.commandOf = commandOf;
