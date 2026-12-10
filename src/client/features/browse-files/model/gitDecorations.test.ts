import { describe, expect, it } from "vitest";
import type { WorkingFile } from "@/common/gitGraph/types";
import { buildChangeTree, gitDecorations } from "./gitDecorations";

const ROOT = "/repo";
const file = (path: string, state: WorkingFile["state"], status: WorkingFile["status"]): WorkingFile => ({ path, from: null, state, status });

describe("gitDecorations", () => {
  it("marks each changed file with VS Code's letter, the working-tree side winning over the index", () => {
    const { files } = gitDecorations(ROOT, [
      file("src/both.ts", "staged", "M"),
      file("src/both.ts", "unstaged", "M"),
      file("src/added.ts", "staged", "A"),
      file("new.md", "untracked", "?"),
      file("old.ts", "unstaged", "D"),
      file("clash.ts", "conflicted", "U"),
    ]);
    expect(files.get("/repo/src/both.ts")).toEqual({ letter: "M", tone: "modified", staged: true, unstaged: true });
    expect(files.get("/repo/src/added.ts")).toEqual({ letter: "A", tone: "added", staged: true, unstaged: false });
    expect(files.get("/repo/new.md")).toEqual({ letter: "U", tone: "untracked", staged: false, unstaged: true });
    expect(files.get("/repo/old.ts")).toEqual({ letter: "D", tone: "deleted", staged: false, unstaged: true });
    expect(files.get("/repo/clash.ts")).toEqual({ letter: "!", tone: "conflicted", staged: false, unstaged: true });
  });

  it("puts a dot on every folder above a changed file, and counts each path once", () => {
    const result = gitDecorations(ROOT, [file("a/b/c.ts", "staged", "M"), file("a/b/c.ts", "unstaged", "M"), file("a/d.ts", "untracked", "?")]);
    expect([...result.dirs].sort()).toEqual(["/repo/a", "/repo/a/b"]);
    expect(result.count).toBe(2);
  });
});

describe("buildChangeTree", () => {
  it("keeps only changed files and the folders that hold them, folders first", () => {
    const tree = buildChangeTree(ROOT, ["src/ui/b.tsx", "README.md", "src/a.ts", "src/ui/a.tsx"]);
    expect(tree).toEqual([
      {
        kind: "dir",
        name: "src",
        path: "/repo/src",
        children: [
          {
            kind: "dir",
            name: "ui",
            path: "/repo/src/ui",
            children: [
              { kind: "file", name: "a.tsx", path: "/repo/src/ui/a.tsx" },
              { kind: "file", name: "b.tsx", path: "/repo/src/ui/b.tsx" },
            ],
          },
          { kind: "file", name: "a.ts", path: "/repo/src/a.ts" },
        ],
      },
      { kind: "file", name: "README.md", path: "/repo/README.md" },
    ]);
  });
});
