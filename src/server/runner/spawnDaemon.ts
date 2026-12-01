import "server-only";
import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { RUNNER_PORT } from "@/common/runner/types";
import { resolveClaudeBin } from "@/server/intentDiff/AskRunner";

export const RUNNER_BASE_URL = `http://127.0.0.1:${process.env.RUNNER_PORT ?? RUNNER_PORT}`;
export const RUNNER_LOG_FILE = path.join(os.tmpdir(), "agent-control-runner.log");

/**
 * The daemon runs on bun (its terminals use Bun's own pseudo-terminal), while this server runs on Node — inside
 * Electron in the desktop app. The desktop app hands over the bun it was built with; otherwise bun is looked for
 * where it installs itself.
 */
export function daemonCommand(env: Readonly<Record<string, string | undefined>>, cwd: string, home: string, exists: (file: string) => boolean): { file: string; args: string[] } {
  const runtime = env.RUNNER_RUNTIME ?? [path.join(home, ".bun", "bin", "bun"), "/opt/homebrew/bin/bun", "/usr/local/bin/bun"].find(exists) ?? "bun";
  return { file: runtime, args: [env.RUNNER_DAEMON_ENTRY ?? path.join(cwd, "daemon", "main.ts")] };
}

export function spawnDaemon(): void {
  const { file, args } = daemonCommand(process.env, process.cwd(), os.homedir(), existsSync);
  const entry = args[0] ?? "";
  const log = openSync(RUNNER_LOG_FILE, "a");
  console.log("[runner] spawning daemon", file, entry, "log:", RUNNER_LOG_FILE);
  spawn(file, args, {
    cwd: path.dirname(path.dirname(entry)),
    detached: true,
    stdio: ["ignore", log, log],
    env: { ...process.env, RUNNER_CLAUDE_BIN: process.env.RUNNER_CLAUDE_BIN ?? resolveClaudeBin() },
  }).unref();
}
