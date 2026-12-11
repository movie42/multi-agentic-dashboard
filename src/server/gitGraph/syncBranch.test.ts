import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { syncBranch } from "./syncBranch";
import { createTestRepo, type TestRepo } from "./testRepo";

let upstream: TestRepo;
let clone = "";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "Tester", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "Tester", GIT_COMMITTER_EMAIL: "t@example.com" },
  }).trim();

beforeEach(() => {
  upstream = createTestRepo();
  upstream.commit("a.txt", "first");
  clone = path.join(path.dirname(upstream.dir), "clone");
  execFileSync("git", ["clone", "-q", upstream.dir, clone]);
});

afterEach(() => upstream.cleanup());

describe("syncBranch", () => {
  it("fetches and fast-forwards the local branch checked out in this worktree", async () => {
    const latest = upstream.commit("b.txt", "second");
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/main" })).resolves.toEqual({ branch: "main", updated: true, worktreePath: clone });
    expect(git(clone, "rev-parse", "HEAD")).toBe(latest);
  });

  it("reports nothing to do when the local branch already matches", async () => {
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/main" })).resolves.toEqual({ branch: "main", updated: false, worktreePath: clone });
  });

  it("fast-forwards the branch in the worktree that has it checked out", async () => {
    git(clone, "switch", "-q", "-c", "feature");
    const other = path.join(path.dirname(clone), "other");
    git(clone, "worktree", "add", "-q", other, "main");
    const latest = upstream.commit("b.txt", "second");
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/main" })).resolves.toEqual({ branch: "main", updated: true, worktreePath: other });
    expect(git(other, "rev-parse", "HEAD")).toBe(latest);
  });

  it("moves a local branch no worktree has checked out without switching", async () => {
    git(clone, "switch", "-q", "-c", "feature");
    const latest = upstream.commit("b.txt", "second");
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/main" })).resolves.toEqual({ branch: "main", updated: true, worktreePath: null });
    expect(git(clone, "rev-parse", "main")).toBe(latest);
    expect(git(clone, "symbolic-ref", "--short", "HEAD")).toBe("feature");
  });

  it("refuses when the local branch has commits the remote does not", async () => {
    upstream.commit("b.txt", "second");
    writeFileSync(path.join(clone, "c.txt"), "mine\n");
    git(clone, "add", "c.txt");
    git(clone, "commit", "-q", "-m", "mine");
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/main" })).rejects.toThrow("갈라져");
  });

  it("creates and switches to a tracking branch when no local branch exists", async () => {
    upstream.git("branch", "release");
    await expect(syncBranch({ worktreePath: clone, remoteBranch: "origin/release" })).resolves.toEqual({ branch: "release", updated: true, worktreePath: clone });
    expect(git(clone, "symbolic-ref", "--short", "HEAD")).toBe("release");
  });
});
