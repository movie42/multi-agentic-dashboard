"use client";

import { ExplorerWindow, type ChangeRange, type ExplorerView } from "@/client/widgets/file-explorer";
import { IntentDiffView } from "@/client/widgets/intent-diff";

interface FilesWindowProps {
  worktreePath: string;
  view: ExplorerView;
  range: ChangeRange;
}

/** The explorer window with '변경 읽기' as its 변경 side; widgets cannot import each other, so they meet here. */
export function FilesWindow({ worktreePath, view, range }: FilesWindowProps) {
  return (
    <ExplorerWindow
      worktreePath={worktreePath}
      initialView={view}
      initialRange={range}
      renderChanges={(current, fileOrder) => (
        <IntentDiffView key={current} query={{ worktreePath, base: current === "working" ? "HEAD" : null }} fileOrder={fileOrder} />
      )}
    />
  );
}
