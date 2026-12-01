import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const BRIEFING_HEADING = "## sia 브리핑";
export const WRAPUP_HEADING = "## sia 하루 정리";
/** The section the scheduled daily-work-log writes; 시아's sections go right above it. */
const ANCHOR_HEADING = "## 한 일";

export function diaryFile(folder: string, date: string): string {
  const expanded = folder.startsWith("~/") ? path.join(homedir(), folder.slice(2)) : folder;
  return path.join(expanded, `업무일지 ${date}.md`);
}

/**
 * Puts `body` under `heading`, replacing only what was under that heading before. A missing heading
 * goes right above "## 한 일", or at the end without it. Everything else in the note stays as it was.
 */
export function withSection(note: string, heading: string, body: string): string {
  const lines = note.split("\n");
  const section = [heading, "", body.trim(), ""];
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start >= 0) {
    const after = lines.findIndex((line, index) => index > start && /^#{1,2}\s/.test(line));
    const end = after < 0 ? lines.length : after;
    return [...lines.slice(0, start), ...section, ...lines.slice(end)].join("\n");
  }
  const anchor = lines.findIndex((line) => line.trim() === ANCHOR_HEADING);
  if (anchor < 0) return [...lines, ...(lines.at(-1)?.trim() ? [""] : []), ...section].join("\n");
  return [...lines.slice(0, anchor), ...section, ...lines.slice(anchor)].join("\n");
}

/**
 * Writes one section of the day's note. The note comes from the vault's template, so a day without
 * one is skipped rather than created empty. Returns whether it wrote.
 */
export async function writeDiarySection(folder: string, date: string, heading: string, body: string): Promise<boolean> {
  const file = diaryFile(folder, date);
  const note = await readFile(file, "utf8").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  });
  if (note === null) {
    console.log("[bots] no diary note for", date, "— skipped");
    return false;
  }
  const next = withSection(note, heading, body);
  if (next !== note) await writeFile(file, next);
  return true;
}
