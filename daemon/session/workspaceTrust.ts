import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";

export type TrustResult = "trusted" | "already" | "no-config" | "unreadable";

/** Claude Code keeps its global config, trust decisions included, here (see `CLAUDE_CONFIG_DIR` in its docs). */
export function claudeConfigFile(env: Readonly<Record<string, string | undefined>>, home: string): string {
  return path.join(env.CLAUDE_CONFIG_DIR || home, ".claude.json");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parsed(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Marks `folder` as trusted the way accepting Claude Code's trust dialog does: `projects[folder].hasTrustDialogAccepted`.
 * An interactive Claude Code has no flag or setting that skips the dialog (`--settings` cannot set this key), and trust
 * on a folder covers the folders under it that are not git repositories of their own.
 * Running Claude Code sessions rewrite the same file, so it is written only when the key is missing, through a
 * temporary file renamed over it; a file that is missing or does not parse is left for Claude Code to deal with.
 */
export async function trustFolder(configFile: string, folder: string): Promise<TrustResult> {
  const raw = await readFile(configFile, "utf8").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  });
  if (raw === null) return "no-config";
  const config = parsed(raw);
  if (!isRecord(config)) return "unreadable";
  const projects = isRecord(config.projects) ? config.projects : {};
  const current = isRecord(projects[folder]) ? projects[folder] : {};
  if (current.hasTrustDialogAccepted === true) return "already";
  const next = { ...config, projects: { ...projects, [folder]: { ...current, hasTrustDialogAccepted: true } } };
  const { mode } = await stat(configFile);
  const temporary = `${configFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(next, null, 2), { mode: mode & 0o777 });
  await rename(temporary, configFile);
  return "trusted";
}
