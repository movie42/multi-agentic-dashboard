"use client";

import { ExplorerWindow, type ExplorerView } from "@/client/widgets/file-explorer";
import { GitGraphView } from "@/client/widgets/git-graph";
import { ChangesReading, ChangesSidebar, ReadingItem, type ChangeRange } from "@/client/widgets/intent-diff";

interface FilesWindowProps {
  worktreePath: string;
  view: ExplorerView;
  range: ChangeRange;
}

/** The explorer window with '변경 읽기' as its changes sidebar and the git graph as a view; widgets cannot import each other, so they meet here. */
export function FilesWindow({ worktreePath, view, range }: FilesWindowProps) {
  return (
    <ExplorerWindow
      worktreePath={worktreePath}
      initialView={view}
      wrapReading={(children, wanted) => (
        <ChangesReading worktreePath={worktreePath} initialRange={range} enabled={wanted}>
          {children}
        </ChangesReading>
      )}
      renderChangesSide={(actions) => <ChangesSidebar {...actions} />}
      renderReadingItem={(key) => <ReadingItem itemKey={key} />}
      renderGraph={({ onOpenDiff, onChangeBase }) => <GitGraphView worktreePath={worktreePath} onOpenDiff={onOpenDiff} onChangeBase={onChangeBase} />}
    />
  );
}
