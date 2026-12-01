import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import type { AskOutcome, AskRun } from "./BotAsks.ts";

const ASK_TIMEOUT_MS = 10 * 60_000;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;
}

/** The answer in `claude -p --output-format json` output: one result object, or a list of messages ending in one. */
export function askOutcomeOf(stdout: string): AskOutcome {
  try {
    const printed: unknown = JSON.parse(stdout.trim());
    // Newer claude versions print every message as a list; the answer is in its `result` entry.
    const result = Array.isArray(printed) ? (printed.map(record).findLast((entry) => entry?.type === "result") ?? null) : record(printed);
    if (result && typeof result.result === "string") return result.is_error === true ? { ok: false, error: result.result } : { ok: true, text: result.result };
  } catch {
    // fall through to the generic message below
  }
  return { ok: false, error: "claude가 읽을 수 없는 답을 냈어요." };
}

/** Runs the claude CLI once per question, outside any terminal. */
export function claudeAskRun(command: string, env: Record<string, string>): AskRun {
  return async (args, cwd) => {
    await mkdir(cwd, { recursive: true });
    return new Promise((resolve) => {
      execFile(command, args, { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: ASK_TIMEOUT_MS, maxBuffer: 20 * 1024 * 1024 }, (error, stdout, stderr) => {
        const outcome = askOutcomeOf(stdout);
        if (outcome.ok || !error) return resolve(outcome);
        resolve({ ok: false, error: stderr.trim().split("\n").at(-1) || error.message });
      });
    });
  };
}
