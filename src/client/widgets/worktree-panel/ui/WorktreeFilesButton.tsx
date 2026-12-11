"use client";

import { filesHref } from "@/client/entities/files";
import { useUncommittedCount } from "@/client/entities/git-graph";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";

interface WorktreeFilesButtonProps {
  worktreePath: string;
  size: "strip" | "header";
}

/** Opens the worktree's one window for files and git; the count of uncommitted files rides on the same button. */
export function WorktreeFilesButton({ worktreePath, size }: WorktreeFilesButtonProps) {
  const changeCount = useUncommittedCount(worktreePath);
  const label = changeCount > 0 ? `파일 · 깃 그래프 · 커밋 안 한 변경 ${changeCount}개` : "파일 · 깃 그래프";
  return (
    <button
      type="button"
      onClick={() => window.open(filesHref(worktreePath), "_blank", "noopener")}
      aria-label={label}
      title={`${label} — 새 창으로 열기`}
      className={`flex shrink-0 cursor-pointer items-center gap-1 rounded-md text-muted hover:bg-tint-2 hover:text-fg ${size === "strip" ? "ml-2 p-0.5" : "p-1"}`}
    >
      {ACTION_ICONS.files}
      {changeCount > 0 && <span className="text-[12px] leading-none font-semibold text-ask tabular-nums">{changeCount}</span>}
    </button>
  );
}
