import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readWorkingTree } from "./readWorkingTree";
import { readHeadBytes, readHeadVersion, stageFiles, unstageFiles } from "./stage";
import { createTestRepo, type TestRepo } from "./testRepo";

describe("stage · unstage", () => {
  let repo: TestRepo;
  beforeEach(() => {
    repo = createTestRepo();
    repo.commit("a.txt", "first");
  });
  afterEach(() => repo.cleanup());

  const states = async () => (await readWorkingTree(repo.dir)).files.map((file) => `${file.state}:${file.path}`).sort();

  it("moves an edit and a new file into the index and back out", async () => {
    writeFileSync(path.join(repo.dir, "a.txt"), "changed\n");
    writeFileSync(path.join(repo.dir, "new.txt"), "new\n");
    await stageFiles(repo.dir, ["a.txt", "new.txt"]);
    expect(await states()).toEqual(["staged:a.txt", "staged:new.txt"]);
    await unstageFiles(repo.dir, ["a.txt", "new.txt"]);
    expect(await states()).toEqual(["unstaged:a.txt", "untracked:new.txt"]);
  });

  it("stages a file name with glob characters as that one file, and refuses pathspec magic", async () => {
    writeFileSync(path.join(repo.dir, "a.txt"), "changed\n");
    writeFileSync(path.join(repo.dir, "[a].txt"), "new\n");
    await stageFiles(repo.dir, ["[a].txt"]);
    expect(await states()).toEqual(["staged:[a].txt", "unstaged:a.txt"]);
    await expect(stageFiles(repo.dir, [":(top)"])).rejects.toThrow();
    expect(await states()).toEqual(["staged:[a].txt", "unstaged:a.txt"]);
  });

  it("refuses a path outside the worktree", async () => {
    await expect(stageFiles(repo.dir, ["../escape.txt"])).rejects.toThrow();
  });
});

describe("readHeadVersion", () => {
  let repo: TestRepo;
  beforeEach(() => {
    repo = createTestRepo();
    repo.commit("a.txt", "first");
  });
  afterEach(() => repo.cleanup());

  it("reads the committed text, and empty text for a file HEAD does not have", async () => {
    writeFileSync(path.join(repo.dir, "a.txt"), "changed\n");
    expect(await readHeadVersion(repo.dir, "a.txt")).toBe("first\n");
    expect(await readHeadVersion(repo.dir, "brand-new.txt")).toBe("");
  });
});

describe("readHeadBytes", () => {
  let repo: TestRepo;
  beforeEach(() => {
    repo = createTestRepo();
  });
  afterEach(() => repo.cleanup());

  it("reads a committed binary byte for byte, and null for a file HEAD does not have", async () => {
    const bytes = Buffer.from([137, 80, 78, 71, 0, 255, 1]);
    writeFileSync(path.join(repo.dir, "logo.png"), bytes);
    repo.git("add", "logo.png");
    repo.git("commit", "-q", "-m", "logo");
    writeFileSync(path.join(repo.dir, "logo.png"), Buffer.from([1, 2]));
    expect(await readHeadBytes(repo.dir, "logo.png")).toEqual(bytes);
    expect(await readHeadBytes(repo.dir, "brand-new.png")).toBeNull();
  });
});
