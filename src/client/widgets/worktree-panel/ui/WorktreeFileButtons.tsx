"use client";

import { filesHref } from "@/client/entities/files";
import { useUncommittedCount } from "@/client/entities/git-graph";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";

interface WorktreeFileButtonsProps {
  worktreePath: string;
  size: "strip" | "header";
}

/** Opens the worktree's explorer window; a second button with the count shows only while there are uncommitted changes. */
export function WorktreeFileButtons({ worktreePath, size }: WorktreeFileButtonsProps) {
  const changeCount = useUncommittedCount(worktreePath);
  const iconButton = `shrink-0 cursor-pointer rounded-md text-muted hover:bg-tint-2 hover:text-fg ${size === "strip" ? "ml-2 p-0.5" : "p-1"}`;
  return (
    <>
      <button
        type="button"
        onClick={() => window.open(filesHref(worktreePath), "_blank", "noopener")}
        aria-label="파일 탐색기"
        title="파일 탐색기를 새 창으로 열기"
        className={iconButton}
      >
        {ACTION_ICONS.files}
      </button>
      {changeCount > 0 && (
        <button
          type="button"
          onClick={() => window.open(filesHref(worktreePath, { view: "changes", range: "working" }), "_blank", "noopener")}
          aria-label={`커밋 안 한 변경 ${changeCount}개`}
          title={`커밋 안 한 변경 ${changeCount}개 (스테이지 안 한 파일 포함)`}
          className={`flex items-center gap-1 ${iconButton}`}
        >
          {ACTION_ICONS.diff}
          <span className="text-[12px] leading-none font-semibold text-ask tabular-nums">{changeCount}</span>
        </button>
      )}
    </>
  );
}
