import { homedir } from "node:os";
import path from "node:path";
import { appEnv } from "@/common/app/env";

export const PROJECTS_DIR = process.env.CLAUDE_PROJECTS_DIR ?? path.join(homedir(), ".claude", "projects");
export const CLAUDE_SESSIONS_DIR = path.join(homedir(), ".claude", "sessions");
export const SESSION_CACHE_FILE = path.join(
  appEnv("CACHE_DIR") ?? path.join(process.cwd(), "node_modules", ".cache", "agent-control"),
  "claude-sessions.json",
);
export const BOOKMARK_FILE =
  process.env.SB_FILE ?? path.join(homedir(), ".local", "share", "session-bookmark", "bookmarks.jsonl");

export function projectDirOf(projectsDir: string, cwd: string): string {
  return path.join(projectsDir, cwd.replace(/[^A-Za-z0-9]/g, "-"));
}
