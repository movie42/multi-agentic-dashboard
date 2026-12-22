"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { isHtml } from "@/common/files/imageTypes";
import type { FileContent } from "@/common/files/types";
import { fileReadQueryOptions, fileStatQueryOptions, rawFileUrl, SvgBeside } from "@/client/entities/files";
import { useExplorerTabs } from "@/client/features/browse-files";
import { CodeEditor, type LineSelection } from "@/client/features/edit-file";
import { HtmlPreview } from "@/client/features/view-doc";
import { postAction } from "@/client/shared/api/actions";
import { relativeTo } from "@/client/shared/lib/paths";
import { toastError } from "@/client/shared/model/toastStore";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface EditorTabProps {
  tabId: string;
  file: string;
  root: string;
  /** Only the visible tab keeps checking the file for changes. */
  active: boolean;
  /** A line to put the cursor on, from a content search hit. */
  line: number | null;
  onSelectLines: (selection: LineSelection | null) => void;
}

export function EditorTab({ tabId, file, root, active, line, onSelectLines }: EditorTabProps) {
  const stat = useQuery({ ...fileStatQueryOptions(file), enabled: active });
  // The previous read stays on screen while a newer mtime loads, so the editor and its unsaved edits are not torn down.
  const read = useQuery({ ...fileReadQueryOptions(file, stat.data?.mtimeMs ?? null), placeholderData: keepPreviousData });
  const content = read.data?.content ?? null;
  const crumbs = relativeTo(root, file).split("/");
  const setDirty = useExplorerTabs((state) => state.setDirty);
  const dirty = useExplorerTabs((state) => state.tabs.some((tab) => tab.id === tabId && tab.dirty));
  const html = isHtml(file);
  // A search hit points at a line of code, so each new hit brings the code back.
  const [choice, setChoice] = useState<{ line: number | null; asCode: boolean } | null>(null);
  const asCode = dirty || (choice?.line === line ? choice.asCode : line !== null);

  const openInEditor = async () => {
    try {
      await postAction({ type: "open-artifact", target: file });
    } catch (error) {
      toastError("open-in-editor", error, { file });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <div className="flex items-center gap-3 border-b border-hair px-3 py-1 text-[12px]">
        <nav aria-label="파일 경로" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-muted">
          {crumbs.map((crumb, index) => (
            <span key={`${index}-${crumb}`} className="flex min-w-0 shrink items-center gap-1 last:shrink-0">
              {index > 0 && <span aria-hidden>›</span>}
              <span className={`truncate ${index === crumbs.length - 1 ? "font-semibold text-fg" : ""}`}>{crumb}</span>
            </span>
          ))}
        </nav>
        {html && content && (
          <button type="button" disabled={dirty} onClick={() => setChoice({ line, asCode: !asCode })} className={`shrink-0 disabled:opacity-50 ${LINK}`}>
            {asCode ? "미리보기" : "편집"}
          </button>
        )}
        <button type="button" onClick={() => void openInEditor()} className={`shrink-0 ${LINK}`}>
          {html ? "브라우저로 열기" : "에디터로 열기"}
        </button>
      </div>
      {stat.error || read.error ? (
        <p className="px-5 py-8 text-[13px] text-muted">{(stat.error ?? read.error)?.message}</p>
      ) : !content || !read.data ? (
        <p className="px-5 py-8 text-[13px] text-muted">불러오는 중…</p>
      ) : html && !asCode ? (
        <HtmlPreview file={file} mtimeMs={read.data.mtimeMs} />
      ) : content.kind === "text" || content.kind === "markdown" ? (
        <SvgBeside file={file} mtimeMs={read.data.mtimeMs}>
          <CodeEditor
            file={file}
            root={root}
            disk={{ content: content.source, mtimeMs: read.data.mtimeMs }}
            line={line}
            onDirtyChange={(dirty) => setDirty(tabId, dirty)}
            onSelectLines={onSelectLines}
          />
        </SvgBeside>
      ) : (
        <OtherContent file={file} content={content} mtimeMs={read.data.mtimeMs} onOpenInEditor={() => void openInEditor()} />
      )}
    </div>
  );
}

interface OtherContentProps {
  file: string;
  content: Exclude<FileContent, { kind: "text" } | { kind: "markdown" }>;
  mtimeMs: number;
  onOpenInEditor: () => void;
}

function OtherContent({ file, content, mtimeMs, onOpenInEditor }: OtherContentProps) {
  if (content.kind === "image") {
    return (
      <div className="flex justify-center overflow-auto p-6">
        <img src={`${rawFileUrl(file)}&v=${mtimeMs}`} alt={file} className="max-w-full border border-hair" />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2 px-5 py-8 text-[13px] text-muted">
      <p>{content.kind === "binary" ? "글자로 읽을 수 없는 파일이라 편집기로 열지 않아요." : "너무 큰 파일이라 편집기로 열지 않아요."}</p>
      <button type="button" onClick={onOpenInEditor} className={`text-fg ${LINK}`}>
        에디터로 열기
      </button>
    </div>
  );
}
