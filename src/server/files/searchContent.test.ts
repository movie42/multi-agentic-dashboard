import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestRepo, type TestRepo } from "@/server/gitGraph/testRepo";
import { parseGrep, searchContent } from "./searchContent";

describe("parseGrep", () => {
  it("groups `path\\0line\\0text` lines by file, paths with colons included", () => {
    const out = ["a:b.ts\u00002\u0000  const hello = 1;", "a:b.ts\u00009\u0000hello()", "src/c.ts\u00001\u0000// hello", ""].join("\n");
    expect(parseGrep(out)).toEqual([
      { path: "a:b.ts", matches: [{ line: 2, text: "  const hello = 1;" }, { line: 9, text: "hello()" }] },
      { path: "src/c.ts", matches: [{ line: 1, text: "// hello" }] },
    ]);
  });
});

describe("searchContent", () => {
  let repo: TestRepo;
  beforeEach(() => {
    repo = createTestRepo();
    repo.commit("tracked.txt", "say Hello");
    writeFileSync(path.join(repo.dir, ".gitignore"), "ignored.txt\n");
    writeFileSync(path.join(repo.dir, "ignored.txt"), "hello from ignored\n");
    writeFileSync(path.join(repo.dir, "fresh.txt"), "hello from a new file\n");
  });
  afterEach(() => repo.cleanup());

  it("finds text in tracked and untracked files but skips ignored ones, case-insensitive by default", async () => {
    const result = await searchContent(repo.dir, { query: "hello", caseSensitive: false });
    expect(result.files.map((file) => file.path).sort()).toEqual(["fresh.txt", "tracked.txt"]);
    expect(result.truncated).toBe(false);
  });

  it("returns no files rather than failing when nothing matches", async () => {
    expect(await searchContent(repo.dir, { query: "nothing-here", caseSensitive: true })).toEqual({ files: [], truncated: false });
  });
});
