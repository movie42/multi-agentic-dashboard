import { describe, expect, it } from "vitest";
import type { GraphRef } from "@/common/gitGraph/types";
import { doubleClickAction, rowDoubleClickAction } from "./doubleClick";

const remote = (name: string): GraphRef => ({ kind: "remote", name, current: false });
const branch = (name: string, current = false): GraphRef => ({ kind: "branch", name, current });
const context = { checkedOut: { main: "/repo", feature: "/other" } };

describe("doubleClickAction", () => {
  it("syncs a remote branch", () => {
    expect(doubleClickAction(remote("origin/main"), context)).toEqual({ kind: "sync", remoteBranch: "origin/main" });
  });

  it("syncs the branch checked out here or in another worktree with origin", () => {
    expect(doubleClickAction(branch("main", true), context)).toEqual({ kind: "sync", remoteBranch: "origin/main" });
    expect(doubleClickAction(branch("feature"), context)).toEqual({ kind: "sync", remoteBranch: "origin/feature" });
  });

  it("switches to a local branch no worktree has checked out", () => {
    expect(doubleClickAction(branch("idle"), context)).toEqual({ kind: "switch", branch: "idle" });
  });

  it("does nothing for HEAD, tags and a remote's HEAD pointer", () => {
    expect(doubleClickAction({ kind: "head", name: "HEAD", current: true }, context)).toBeNull();
    expect(doubleClickAction({ kind: "tag", name: "v1", current: false }, context)).toBeNull();
    expect(doubleClickAction(remote("origin/HEAD"), context)).toBeNull();
  });
});

describe("rowDoubleClickAction", () => {
  it("prefers a remote ref on the row, then a local branch", () => {
    expect(rowDoubleClickAction([branch("idle"), remote("origin/main")], context)).toEqual({ kind: "sync", remoteBranch: "origin/main" });
    expect(rowDoubleClickAction([{ kind: "tag", name: "v1", current: false }, branch("idle")], context)).toEqual({ kind: "switch", branch: "idle" });
    expect(rowDoubleClickAction([], context)).toBeNull();
  });
});
