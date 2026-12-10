import path from "node:path";
import { runGit, tryGit } from "./git";

function checkInside(worktreePath: string, files: string[]): void {
  for (const file of files) {
    // A leading ':' is pathspec magic even under --literal-pathspecs.
    if (file.startsWith(":")) throw new Error(`파일 이름으로 쓸 수 없어요: ${file}`);
    const relative = path.relative(worktreePath, path.resolve(worktreePath, file));
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error(`워크트리 밖의 파일이에요: ${file}`);
  }
}

export async function stageFiles(worktreePath: string, files: string[]): Promise<void> {
  checkInside(worktreePath, files);
  await runGit(worktreePath, ["--literal-pathspecs", "add", "-A", "--", ...files]);
}

export async function unstageFiles(worktreePath: string, files: string[]): Promise<void> {
  checkInside(worktreePath, files);
  const hasHead = (await tryGit(worktreePath, ["rev-parse", "--verify", "--quiet", "HEAD"])) !== null;
  // Before the first commit there is no HEAD to restore from, so the index entry is dropped instead.
  if (hasHead) await runGit(worktreePath, ["--literal-pathspecs", "restore", "--staged", "--", ...files]);
  else await runGit(worktreePath, ["--literal-pathspecs", "rm", "--cached", "-r", "-q", "--", ...files]);
}

/** The file as HEAD has it — the left side of a diff. A file HEAD does not have reads as empty. */
export async function readHeadVersion(worktreePath: string, file: string): Promise<string> {
  checkInside(worktreePath, [file]);
  const top = (await runGit(worktreePath, ["rev-parse", "--show-toplevel"])).trim();
  const fromTop = path.relative(top, path.resolve(worktreePath, file)).split(path.sep).join("/");
  const exists = await tryGit(top, ["cat-file", "-e", `HEAD:${fromTop}`]);
  if (exists === null) return "";
  return runGit(top, ["show", `HEAD:${fromTop}`]);
}
