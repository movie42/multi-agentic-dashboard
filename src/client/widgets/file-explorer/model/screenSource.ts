import type { ExplorerTab } from "@/client/features/browse-files";
import { relativeTo } from "@/client/shared/lib/paths";
import type { GraphCommit } from "@/common/gitGraph/types";

export type ScreenSource =
  | { kind: "file"; file: string }
  | { kind: "diff"; file: string }
  | { kind: "item"; key: string; title: string }
  | { kind: "commit"; commit: GraphCommit }
  | { kind: "search"; query: string };

interface ScreenInput {
  view: "files" | "search" | "changes" | "graph";
  worktreePath: string;
  activeTab: ExplorerTab | null;
  graph: { selected: GraphCommit | null; head: GraphCommit | null };
  searchQuery: string;
}

/** What the agent panel attaches by itself from the view in front of the reader. */
export function screenSource({ view, worktreePath, activeTab, graph, searchQuery }: ScreenInput): ScreenSource | null {
  if (view === "graph") {
    const commit = graph.selected ?? graph.head;
    return commit ? { kind: "commit", commit } : null;
  }
  if (view === "search") {
    const query = searchQuery.trim();
    return query ? { kind: "search", query } : null;
  }
  if (!activeTab) return null;
  if (activeTab.kind === "reading") return { kind: "item", key: activeTab.path, title: activeTab.title ?? activeTab.path };
  const file = relativeTo(worktreePath, activeTab.path);
  return activeTab.kind === "diff" ? { kind: "diff", file } : { kind: "file", file };
}
