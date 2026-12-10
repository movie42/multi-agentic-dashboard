import "server-only";
import { execFile } from "node:child_process";
import type { ContentMatchFile } from "@/common/files/types";

const MAX_MATCHES = 500;

/** `git grep -n --null` prints `path\0line\0text` per match. */
export function parseGrep(stdout: string): ContentMatchFile[] {
  const files: ContentMatchFile[] = [];
  for (const row of stdout.split("\n")) {
    const [file, line, ...rest] = row.split("\0");
    if (!file || !line || rest.length === 0) continue;
    const match = { line: Number(line), text: rest.join("\0") };
    const last = files.at(-1);
    if (last?.path === file) last.matches.push(match);
    else files.push({ path: file, matches: [match] });
  }
  return files;
}

/** Finds `query` as plain text in tracked and untracked files; gitignored files and binaries are skipped. */
export function searchContent(
  root: string,
  { query, caseSensitive }: { query: string; caseSensitive: boolean },
): Promise<{ files: ContentMatchFile[]; truncated: boolean }> {
  const args = ["-C", root, "grep", "-n", "-I", "--untracked", "--null", "--no-color", "-F", ...(caseSensitive ? [] : ["-i"]), "-e", query];
  return new Promise((resolve, reject) => {
    execFile("git", args, { maxBuffer: 32 * 1024 * 1024, timeout: 15_000 }, (error, stdout, stderr) => {
      // git grep exits 1 when nothing matches.
      if (error && !(error.code === 1 && !stderr)) {
        reject(new Error(stderr.trim() || error.message));
        return;
      }
      const files = parseGrep(stdout);
      // eslint-disable-next-line no-restricted-syntax -- running total across files
      let count = 0;
      const kept: ContentMatchFile[] = [];
      for (const file of files) {
        if (count >= MAX_MATCHES) break;
        const matches = file.matches.slice(0, MAX_MATCHES - count);
        count += matches.length;
        kept.push({ path: file.path, matches });
      }
      resolve({ files: kept, truncated: files.reduce((sum, file) => sum + file.matches.length, 0) > count });
    });
  });
}
