import type { WorkingFile } from "@/common/gitGraph/types";

export type GitTone = "modified" | "added" | "deleted" | "untracked" | "conflicted" | "renamed";

export interface GitMark {
  letter: string;
  tone: GitTone;
  staged: boolean;
  unstaged: boolean;
}

export interface GitDecorations {
  /** Absolute path → mark. */
  files: Map<string, GitMark>;
  /** Absolute paths of folders holding a changed file. */
  dirs: Set<string>;
  /** Changed paths, each counted once however many index states it has. */
  count: number;
}

function markOf(file: WorkingFile): Pick<GitMark, "letter" | "tone"> {
  if (file.state === "conflicted") return { letter: "!", tone: "conflicted" };
  if (file.state === "untracked") return { letter: "U", tone: "untracked" };
  if (file.status === "A" || file.status === "C") return { letter: "A", tone: "added" };
  if (file.status === "D") return { letter: "D", tone: "deleted" };
  if (file.status === "R") return { letter: "R", tone: "renamed" };
  return { letter: "M", tone: "modified" };
}

/** `git status` paths are relative to the repository top, which is the worktree root the explorer shows. */
export function gitDecorations(root: string, workingFiles: readonly WorkingFile[]): GitDecorations {
  const files = new Map<string, GitMark>();
  const dirs = new Set<string>();
  for (const file of workingFiles) {
    const absolute = `${root}/${file.path}`;
    const staged = file.state === "staged";
    const previous = files.get(absolute);
    // The working-tree side is what the person sees on disk, so it decides the letter, as in VS Code.
    const mark = previous && staged ? previous : markOf(file);
    files.set(absolute, {
      ...mark,
      staged: staged || (previous?.staged ?? false),
      unstaged: !staged || (previous?.unstaged ?? false),
    });
    const parts = file.path.split("/").slice(0, -1);
    parts.forEach((_, index) => dirs.add(`${root}/${parts.slice(0, index + 1).join("/")}`));
  }
  return { files, dirs, count: files.size };
}

export type ChangeNode =
  | { kind: "dir"; name: string; path: string; children: ChangeNode[] }
  | { kind: "file"; name: string; path: string };

const byName = (a: ChangeNode, b: ChangeNode) =>
  a.kind !== b.kind ? (a.kind === "dir" ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

/** The tree '변경만' shows: changed files and the folders above them, nothing else. */
export function buildChangeTree(root: string, paths: readonly string[]): ChangeNode[] {
  const top: ChangeNode[] = [];
  for (const relative of new Set(paths)) {
    const parts = relative.split("/");
    // eslint-disable-next-line no-restricted-syntax -- descends one folder per path segment
    let level = top;
    parts.forEach((name, index) => {
      const path = `${root}/${parts.slice(0, index + 1).join("/")}`;
      if (index === parts.length - 1) {
        level.push({ kind: "file", name, path });
        return;
      }
      const existing = level.find((node): node is Extract<ChangeNode, { kind: "dir" }> => node.kind === "dir" && node.name === name);
      if (existing) level = existing.children;
      else {
        const dir: ChangeNode = { kind: "dir", name, path, children: [] };
        level.push(dir);
        level = dir.children;
      }
    });
  }
  const sort = (nodes: ChangeNode[]): ChangeNode[] =>
    nodes.sort(byName).map((node) => (node.kind === "dir" ? { ...node, children: sort(node.children) } : node));
  return sort(top);
}
