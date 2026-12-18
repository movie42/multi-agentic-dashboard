"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { fileReadQueryOptions, fileStatQueryOptions, rawFileUrl } from "@/client/entities/files";
import { headImageUrl, headVersionQueryOptions } from "@/client/entities/git-graph";
import { useExplorerTabs } from "@/client/features/browse-files";
import { MergeCodeEditor, type LineSelection } from "@/client/features/edit-file";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { relativeTo } from "@/client/shared/lib/paths";
import { imageTypeOf, isSvg } from "@/common/files/imageTypes";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface DiffEditorTabProps {
  tabId: string;
  file: string;
  root: string;
  active: boolean;
  onSelectLines: (selection: LineSelection | null) => void;
}

/** HEAD on the left, the working tree on the right, as VS Code's diff editor shows a changed file; the right side is editable. */
export function DiffEditorTab({ tabId, file, root, active, onSelectLines }: DiffEditorTabProps) {
  const relative = relativeTo(root, file);
  const image = imageTypeOf(file) !== null && !isSvg(file);
  const head = useQuery({ ...headVersionQueryOptions(root, relative), enabled: active && !image });
  const stat = useQuery({ ...fileStatQueryOptions(file), enabled: active });
  // A deleted file has no stat; its right side is empty.
  const deleted = stat.isError;
  const read = useQuery({ ...fileReadQueryOptions(file, stat.data?.mtimeMs ?? null), placeholderData: keepPreviousData });
  const [storedLayout, writeLayout] = useStoredList("agent-control:explorer-diff-layout");
  const layout = storedLayout[0] === "unified" ? "unified" : "split";
  const [storedExtent, writeExtent] = useStoredList("agent-control:explorer-diff-extent");
  const whole = storedExtent[0] === "whole";
  const open = useExplorerTabs((state) => state.open);
  const setDirty = useExplorerTabs((state) => state.setDirty);
  const content = read.data?.content ?? null;
  const working = deleted ? "" : content?.kind === "text" || content?.kind === "markdown" ? content.source : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <div className="flex items-center gap-3 border-b border-hair px-3 py-1 text-[12px]">
        <span className="min-w-0 flex-1 truncate text-muted">
          <span className="font-semibold text-fg">{relative}</span> · HEAD ↔ 지금 워크트리{!deleted && !image && " (오른쪽을 고치고 ⌘S로 저장)"}
        </span>
        {!image && (
          <>
            <div className="flex rounded-full bg-tint p-0.5 font-semibold">
              {(["split", "unified"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={layout === key}
                  onClick={() => writeLayout([key])}
                  className={`rounded-full px-2.5 py-0.5 leading-none ${layout === key ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
                >
                  {key === "split" ? "좌우" : "위아래"}
                </button>
              ))}
            </div>
            <div className="flex rounded-full bg-tint p-0.5 font-semibold">
              {(["changes", "whole"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={(key === "whole") === whole}
                  onClick={() => writeExtent([key])}
                  className={`rounded-full px-2.5 py-0.5 leading-none ${(key === "whole") === whole ? "bg-fg text-bg" : "text-muted hover:text-fg"}`}
                >
                  {key === "changes" ? "바뀐 부분만" : "전체 파일"}
                </button>
              ))}
            </div>
          </>
        )}
        {!deleted && (
          <button type="button" onClick={() => open({ kind: "file", path: file }, { preview: false })} className={`shrink-0 ${LINK}`}>
            파일 열기
          </button>
        )}
      </div>
      {image ? (
        <ImageSides
          headSrc={headImageUrl(root, relative)}
          workingSrc={deleted ? null : read.data ? `${rawFileUrl(file)}&v=${read.data.mtimeMs}` : undefined}
          relative={relative}
        />
      ) : head.error ? (
        <p className="px-5 py-8 text-[13px] text-muted">{head.error.message}</p>
      ) : content && working === null ? (
        <p className="px-5 py-8 text-[13px] text-muted">글자로 비교할 수 없는 파일이에요.</p>
      ) : head.data === undefined || working === null || (!deleted && !read.data) ? (
        <p className="px-5 py-8 text-[13px] text-muted">불러오는 중…</p>
      ) : (
        <MergeCodeEditor
          file={file}
          root={root}
          original={head.data}
          disk={deleted || !read.data ? null : { content: working, mtimeMs: read.data.mtimeMs }}
          layout={layout}
          collapse={!whole}
          onDirtyChange={(dirty) => setDirty(tabId, dirty)}
          onSelectLines={onSelectLines}
        />
      )}
    </div>
  );
}

interface ImageSidesProps {
  headSrc: string;
  /** null when the working tree deleted the file; undefined while it loads. */
  workingSrc: string | null | undefined;
  relative: string;
}

function ImageSides({ headSrc, workingSrc, relative }: ImageSidesProps) {
  const [headMissing, setHeadMissing] = useState(false);
  return (
    <div className="grid min-h-0 flex-1 grid-cols-2 divide-x divide-hair overflow-auto">
      <div className="flex flex-col items-center gap-2 p-6">
        <span className="text-[12px] text-muted">HEAD</span>
        {headMissing ? (
          <p className="py-8 text-[13px] text-muted">HEAD에 없는 새 파일이에요.</p>
        ) : (
          <img src={headSrc} alt={`HEAD ${relative}`} onError={() => setHeadMissing(true)} className="max-w-full border border-hair" />
        )}
      </div>
      <div className="flex flex-col items-center gap-2 p-6">
        <span className="text-[12px] text-muted">지금 워크트리</span>
        {workingSrc === null ? (
          <p className="py-8 text-[13px] text-muted">지금 워크트리에서 지운 파일이에요.</p>
        ) : workingSrc === undefined ? (
          <p className="py-8 text-[13px] text-muted">불러오는 중…</p>
        ) : (
          <img src={workingSrc} alt={`지금 워크트리 ${relative}`} className="max-w-full border border-hair" />
        )}
      </div>
    </div>
  );
}
