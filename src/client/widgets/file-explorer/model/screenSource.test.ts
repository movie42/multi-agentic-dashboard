import { describe, expect, it } from "vitest";
import type { ExplorerTab } from "@/client/features/browse-files";
import type { GraphCommit } from "@/common/gitGraph/types";
import { screenSource } from "./screenSource";

const tab = (kind: ExplorerTab["kind"], path: string, title: string | null = null): ExplorerTab => ({ id: `${kind}:${path}`, kind, path, preview: false, dirty: false, title });
const commit = (sha: string): GraphCommit => ({ sha, parents: [], author: "", time: 0, subject: `커밋 ${sha}`, refs: [{ kind: "branch", name: "feat/a", current: true }] });
const base = { worktreePath: "/w", activeTab: null, graph: { selected: null, head: null }, searchQuery: "" };

describe("screenSource, what ⌘E attaches from each view", () => {
  it("is the open file in a file tab", () => {
    expect(screenSource({ ...base, view: "files", activeTab: tab("file", "/w/src/a.ts") })).toEqual({ kind: "file", file: "src/a.ts" });
  });

  it("is the changed part in a diff tab", () => {
    expect(screenSource({ ...base, view: "changes", activeTab: tab("diff", "/w/src/a.ts") })).toEqual({ kind: "diff", file: "src/a.ts" });
  });

  it("is the item in a changes reading tab", () => {
    expect(screenSource({ ...base, view: "changes", activeTab: tab("reading", "item:P2", "P2 · 저장") })).toEqual({ kind: "item", key: "item:P2", title: "P2 · 저장" });
  });

  it("is the picked commit in the git graph, else the HEAD commit", () => {
    expect(screenSource({ ...base, view: "graph", graph: { selected: commit("b"), head: commit("a") } })).toEqual({ kind: "commit", commit: commit("b") });
    expect(screenSource({ ...base, view: "graph", graph: { selected: null, head: commit("a") } })).toEqual({ kind: "commit", commit: commit("a") });
  });

  it("is the query in the search view, and nothing before one is typed", () => {
    expect(screenSource({ ...base, view: "search", searchQuery: " useDraft " })).toEqual({ kind: "search", query: "useDraft" });
    expect(screenSource({ ...base, view: "search", searchQuery: "  " })).toBeNull();
  });

  it("is nothing when no tab is open", () => {
    expect(screenSource({ ...base, view: "files" })).toBeNull();
  });
});
