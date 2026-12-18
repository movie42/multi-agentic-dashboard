import { describe, expect, it } from "vitest";
import { focusScope } from "./focusScope";

const place = (repo: string, worktreeId: string) => ({ repo, worktreeId });

describe("focusScope", () => {
  it("lets everything in when nothing is focused", () => {
    const scope = focusScope([], []);
    expect(scope.active).toBe(false);
    expect(scope.includes(place("shop", "w1"))).toBe(true);
    expect(scope.includesRepo("shop")).toBe(true);
  });

  it("with only a worktree focused, keeps that worktree and its project", () => {
    const scope = focusScope([], [place("shop", "w1")]);
    expect(scope.includes(place("shop", "w1"))).toBe(true);
    expect(scope.includes(place("shop", "w2"))).toBe(false);
    expect(scope.includesRepo("shop")).toBe(true);
    expect(scope.includesRepo("blog")).toBe(false);
  });

  it("keeps the union of focused projects and focused worktrees", () => {
    const scope = focusScope(["blog"], [place("shop", "w1")]);
    expect(scope.includes(place("blog", "b9"))).toBe(true);
    expect(scope.includes(place("shop", "w1"))).toBe(true);
    expect(scope.includes(place("shop", "w2"))).toBe(false);
  });
});
