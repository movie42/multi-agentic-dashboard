"use client";

import type { WorkingFile, WorkingFileState } from "@/common/gitGraph/types";
import { FileIcon } from "@/client/entities/files";
import { gitDecorations } from "@/client/features/browse-files";
import { baseName } from "@/client/shared/lib/paths";
import { GIT_TONE_TEXT } from "../lib/codeMirror";

const GROUPS: { state: WorkingFileState; label: string }[] = [
  { state: "conflicted", label: "충돌" },
  { state: "staged", label: "스테이지된 변경" },
  { state: "unstaged", label: "변경" },
  { state: "untracked", label: "새 파일" },
];

interface ChangeListProps {
  root: string;
  files: readonly WorkingFile[];
  onOpenDiff: (path: string) => void;
  /** Paths relative to the root. */
  onStage: (paths: string[], action: "stage" | "unstage") => void;
}

/** '파일 순서': uncommitted files grouped by index state, as VS Code's source control list. */
export function ChangeList({ root, files, onOpenDiff, onStage }: ChangeListProps) {
  if (files.length === 0) return <p className="text-[14px] text-muted">커밋 안 한 변경이 없어요.</p>;
  return (
    <div className="flex flex-col gap-6">
      {GROUPS.map(({ state, label }) => {
        const group = files.filter((file) => file.state === state);
        if (group.length === 0) return null;
        const action = state === "staged" ? "unstage" : "stage";
        const marks = gitDecorations(root, group).files;
        return (
          <section key={state} className="flex flex-col gap-1">
            <h2 className="flex items-center gap-2 text-[13px] font-semibold">
              {label} <span className="rounded-full bg-tint-2 px-1.5 text-[11px] text-muted">{group.length}</span>
              {state !== "conflicted" && (
                <button
                  type="button"
                  onClick={() => onStage(group.map((file) => file.path), action)}
                  className="ml-auto text-[12px] font-normal text-muted underline decoration-faint underline-offset-[3px] hover:text-fg"
                >
                  {action === "stage" ? "모두 스테이지" : "모두 스테이지 취소"}
                </button>
              )}
            </h2>
            <ul className="flex flex-col">
              {group.map((file) => {
                const mark = marks.get(`${root}/${file.path}`);
                const slash = file.path.lastIndexOf("/");
                return (
                  <li key={`${state}:${file.path}`} className="group flex items-center gap-1.5 rounded px-2 py-1 text-[13px] hover:bg-tint">
                    <button type="button" onClick={() => onOpenDiff(`${root}/${file.path}`)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                      <FileIcon name={baseName(file.path)} />
                      <span className={`shrink-0 ${mark ? GIT_TONE_TEXT[mark.tone] : ""} ${mark?.tone === "deleted" ? "line-through" : ""}`}>{baseName(file.path)}</span>
                      <span className="truncate text-[12px] text-muted">
                        {file.from ? `${file.from} → ` : ""}
                        {slash > 0 ? file.path.slice(0, slash) : ""}
                      </span>
                    </button>
                    {state !== "conflicted" && (
                      <button
                        type="button"
                        title={action === "stage" ? "스테이지" : "스테이지 취소"}
                        aria-label={`${baseName(file.path)} ${action === "stage" ? "스테이지" : "스테이지 취소"}`}
                        onClick={() => onStage([file.path], action)}
                        className="rounded px-1.5 font-mono text-[14px] leading-none text-muted opacity-0 group-hover:opacity-100 hover:bg-tint-2 hover:text-fg"
                      >
                        {action === "stage" ? "+" : "−"}
                      </button>
                    )}
                    {mark && <span className={`w-3 text-center font-mono text-[11px] font-semibold ${GIT_TONE_TEXT[mark.tone]}`}>{mark.letter}</span>}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
