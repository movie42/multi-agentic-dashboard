import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { RunnerSession } from "../../src/common/runner/types.ts";

const PROJECTS_DIR = process.env.CLAUDE_PROJECTS_DIR ?? path.join(homedir(), ".claude", "projects");

/** Where Claude Code keeps the transcripts of sessions run in `cwd`. */
export function projectDirOf(cwd: string, projectsDir = PROJECTS_DIR): string {
  return path.join(projectsDir, cwd.replace(/[^A-Za-z0-9]/g, "-"));
}

export interface TranscriptSource {
  /** The transcript of the conversation the session is on now; null when there is none yet. */
  of: (session: RunnerSession) => Promise<string | null>;
  /** The most recently written transcript of any session run in `cwd`. */
  latest: (cwd: string) => Promise<string | null>;
}

const readOrNull = (file: string) => readFile(file, "utf8").catch(() => null);

export const claudeTranscripts: TranscriptSource = {
  of: (session) => readOrNull(path.join(projectDirOf(session.cwd), `${session.conversationId ?? session.id}.jsonl`)),
  latest: async (cwd) => {
    const dir = projectDirOf(cwd);
    const files = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".jsonl")).map((name) => path.join(dir, name));
    const times = await Promise.all(files.map(async (file) => ({ file, at: (await stat(file).catch(() => null))?.mtimeMs ?? 0 })));
    const newest = times.sort((a, b) => b.at - a.at)[0];
    return newest ? readOrNull(newest.file) : null;
  },
};
