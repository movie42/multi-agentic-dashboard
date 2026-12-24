import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3197);
export const RUNNER_PORT = Number(process.env.E2E_RUNNER_PORT ?? 3196);
export const ROOT = path.resolve(process.cwd(), "e2e", ".tmp");
export const RUNNER_DIR = path.join(ROOT, "runner");
export const WORKTREE = path.join(ROOT, "worktree");
export const SESSION_ID = "aaaaaaaa-0000-4000-8000-000000000001";
export const SIA_SESSION_ID = "aaaaaaaa-0000-4000-8000-000000000002";
export const SIA_FOLDER = path.join(ROOT, "sia");
export const CALLS = path.join(RUNNER_DIR, "calls.jsonl");

const line = (value: unknown) => JSON.stringify(value);

export function prepareFixtures(): void {
  rmSync(ROOT, { recursive: true, force: true });
  for (const dir of [RUNNER_DIR, WORKTREE, SIA_FOLDER, path.join(ROOT, "projects"), path.join(ROOT, "share")]) {
    mkdirSync(dir, { recursive: true });
  }
  execFileSync("git", ["init", "-q", "-b", "main", WORKTREE]);
  execFileSync("git", ["-C", WORKTREE, "-c", "user.name=e2e", "-c", "user.email=e2e@example.com", "commit", "-q", "--allow-empty", "-m", "init"]);
  const worktree = realpathSync(WORKTREE);
  const sia = realpathSync(SIA_FOLDER);
  writeFileSync(CALLS, "");
  const now = Date.now();
  writeFileSync(path.join(ROOT, "share", "projects.json"), line({ projects: [{ path: worktree, name: "e2e-repo", kind: "git" }] }));
  writeFileSync(path.join(ROOT, "share", "worktrees.json"), line({ worktrees: { [worktree]: { displayName: "e2e-worktree" } } }));
  writeFileSync(
    path.join(RUNNER_DIR, "sessions.json"),
    line([
      { id: SESSION_ID, cwd: worktree, kind: "claude", status: "waiting", prompted: true, startedAt: now - 120_000, updatedAt: now - 60_000, exitCode: null, model: "Opus 5.5", context: { percent: 34, tokens: 136000, windowSize: 1000000 }, permission: { id: "p1", receivedAt: now - 30_000, toolName: "Bash", toolInput: { command: "rm -rf dist" }, suggestions: [] } },
      {
        id: SIA_SESSION_ID,
        cwd: sia,
        kind: "claude",
        status: "working",
        prompted: true,
        startedAt: now - 120_000,
        updatedAt: now - 60_000,
        exitCode: null,
        model: "Opus 5.5",
        context: { percent: 18, tokens: 72000, windowSize: 1000000 },
        orchestration: {
          conductor: { scope: { kind: "app", root: sia, paths: [worktree], projects: [worktree] }, worktreeRequest: null, knownProjects: [], projectRequest: null, bot: "sia" },
          parentId: null,
          links: [],
        },
      },
    ]),
  );
  writeTranscript(sia, SIA_SESSION_ID, Array.from({ length: 12 }, (_, turn) => [
    line({ type: "user", uuid: `sia-q${turn + 1}`, sessionId: SIA_SESSION_ID, cwd: sia, timestamp: new Date(now - 120_000 + turn * 2000).toISOString(), message: { role: "user", content: `시아 질문 ${turn + 1}` } }),
    line({ type: "assistant", uuid: `sia-a${turn + 1}`, sessionId: SIA_SESSION_ID, timestamp: new Date(now - 119_000 + turn * 2000).toISOString(), message: { role: "assistant", content: [{ type: "text", text: `시아 답변 ${turn + 1}\n\n${"긴 답변 줄. ".repeat(40)}` }] } }),
  ]).flat());
  writeTranscript(worktree, SESSION_ID, [
    line({ type: "user", sessionId: SESSION_ID, cwd: worktree, timestamp: new Date(now - 120_000).toISOString(), message: { role: "user", content: "E2E 고정 프롬프트" } }),
    line({ type: "assistant", sessionId: SESSION_ID, timestamp: new Date(now - 60_000).toISOString(), message: { role: "assistant", content: [{ type: "text", text: "E2E 마지막 답변" }] } }),
  ]);
}

function transcriptOf(cwd: string, sessionId: string): string {
  return path.join(ROOT, "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"), `${sessionId}.jsonl`);
}

function writeTranscript(cwd: string, sessionId: string, lines: string[]): void {
  mkdirSync(path.dirname(transcriptOf(cwd, sessionId)), { recursive: true });
  writeFileSync(transcriptOf(cwd, sessionId), lines.join("\n") + "\n");
}

/** Adds one answer to sia's live transcript, the way Claude Code writes a new line while the page is open. */
export function appendSiaAnswer(uuid: string, text: string): void {
  const entry = { type: "assistant", uuid, sessionId: SIA_SESSION_ID, timestamp: new Date().toISOString(), message: { role: "assistant", content: [{ type: "text", text }] } };
  appendFileSync(transcriptOf(realpathSync(SIA_FOLDER), SIA_SESSION_ID), `${JSON.stringify(entry)}\n`);
}

export function runnerEnv(): Record<string, string> {
  return { FAKE_RUNNER_DIR: RUNNER_DIR, RUNNER_PORT: String(RUNNER_PORT) };
}

export function serverEnv(): Record<string, string> {
  return {
    RUNNER_PORT: String(RUNNER_PORT),
    VITE_RUNNER_ORIGIN: `http://127.0.0.1:${RUNNER_PORT}`,
    PROJECTS_FILE: path.join(ROOT, "share", "projects.json"),
    WORKTREE_META_FILE: path.join(ROOT, "share", "worktrees.json"),
    TODO_FILE: path.join(ROOT, "share", "todos.json"),
    SKETCH_FILE: path.join(ROOT, "share", "sketches.json"),
    CLAUDE_PROJECTS_DIR: path.join(ROOT, "projects"),
    SIA_ASK_FILE: path.join(ROOT, "share", "ask-threads.json"),
    SB_FILE: path.join(ROOT, "share", "bookmarks.jsonl"),
    INTENT_DIFF_ARCHIVE_DIR: path.join(ROOT, "share", "intent-diff"),
    CURSOR_SETTINGS_FILE: path.join(ROOT, "share", "cursor-settings.json"),
    SIA_LOG_FILE: path.join(ROOT, "share", "app.log"),
    SIA_CACHE_DIR: path.join(ROOT, "share", "cache"),
    SIA_USAGE_API: "off",
  };
}
