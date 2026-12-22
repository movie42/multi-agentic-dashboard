"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { isHtml } from "@/common/files/imageTypes";
import type { FileContent } from "@/common/files/types";
import { fileReadQueryOptions, fileStatQueryOptions, rawFileUrl, SvgBeside } from "@/client/entities/files";
import { CodeEditor } from "@/client/features/edit-file";
import { HtmlPreview } from "@/client/features/view-doc";
import { postAction } from "@/client/shared/api/actions";
import { toastError } from "@/client/shared/model/toastStore";
import { Markdown } from "@/client/shared/ui/Markdown";
import { relativeTo } from "@/client/shared/lib/paths";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface FileViewProps {
  file: string;
  /** Only the visible tab keeps checking the file for changes. */
  active: boolean;
  /** Worktree the breadcrumb starts from; the full path shows when the file is outside it. */
  root: string | null;
  className?: string;
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.ceil(bytes / 1024)}KB`;
}

export function FileView({ file, active, root, className = "" }: FileViewProps) {
  const stat = useQuery({ ...fileStatQueryOptions(file), enabled: active });
  const read = useQuery({ ...fileReadQueryOptions(file, stat.data?.mtimeMs ?? null), placeholderData: keepPreviousData });
  const [asCode, setAsCode] = useState(false);
  const [dirty, setDirty] = useState(false);
  const crumbs = (root && file.startsWith(root + "/") ? relativeTo(root, file) : file).split("/").filter(Boolean);

  const openInEditor = async () => {
    try {
      await postAction({ type: "open-artifact", target: file });
    } catch (error) {
      toastError("open-in-editor", error, { file });
    }
  };

  const revealInFinder = async () => {
    try {
      await postAction({ type: "reveal-in-finder", target: file });
    } catch (error) {
      toastError("reveal-in-finder", error, { file });
    }
  };

  const content = read.data?.content ?? null;
  const html = isHtml(file);
  const editable = content?.kind === "text" || (content?.kind === "markdown" && asCode) ? content.source : null;

  return (
    <div className={`flex min-h-0 flex-col bg-bg ${className}`}>
      <div className="flex items-center gap-3 border-b border-hair px-3 py-1.5 text-[12px]">
        <nav aria-label="파일 경로" className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-muted">
          {crumbs.map((crumb, index) => (
            <span key={`${index}-${crumb}`} className="flex min-w-0 shrink items-center gap-1 last:shrink-0">
              {index > 0 && <span aria-hidden>›</span>}
              <span className={`truncate ${index === crumbs.length - 1 ? "font-semibold text-fg" : ""}`}>{crumb}</span>
            </span>
          ))}
        </nav>
        {dirty && <span className="shrink-0 font-semibold text-ask" title="⌘S로 저장해요">저장 안 함</span>}
        {read.data && !stat.error && <span className="shrink-0 text-muted">{formatBytes(read.data.size)}</span>}
        {(content?.kind === "markdown" || (content && html)) && (
          <button type="button" disabled={dirty} onClick={() => setAsCode((value) => !value)} className={`shrink-0 disabled:opacity-50 ${LINK}`}>
            {asCode ? "미리보기" : "편집"}
          </button>
        )}
        <button type="button" onClick={() => void revealInFinder()} className={`shrink-0 ${LINK}`}>
          폴더 열기
        </button>
        <button type="button" onClick={() => void openInEditor()} className={`shrink-0 ${LINK}`}>
          {html ? "브라우저로 열기" : "에디터로 열기"}
        </button>
      </div>
      {stat.error || read.error ? (
        <Notice>{(stat.error ?? read.error)?.message}</Notice>
      ) : !content || !read.data ? (
        <Notice>불러오는 중…</Notice>
      ) : html && !asCode ? (
        <HtmlPreview file={file} mtimeMs={read.data.mtimeMs} />
      ) : editable !== null ? (
        <SvgBeside file={file} mtimeMs={read.data.mtimeMs}>
          <CodeEditor file={file} root={root} disk={{ content: editable, mtimeMs: read.data.mtimeMs }} onDirtyChange={setDirty} />
        </SvgBeside>
      ) : content.kind === "text" ? null : (
        <div className="min-h-0 flex-1 overflow-auto">
          <OtherContent file={file} content={content} mtimeMs={read.data.mtimeMs} onOpenInEditor={() => void openInEditor()} />
        </div>
      )}
    </div>
  );
}

interface NoticeProps {
  children: React.ReactNode;
}

function Notice({ children }: NoticeProps) {
  return <p className="px-5 py-8 text-[13px] text-muted">{children}</p>;
}

interface OtherContentProps {
  file: string;
  content: Exclude<FileContent, { kind: "text" }>;
  mtimeMs: number;
  onOpenInEditor: () => void;
}

function OtherContent({ file, content, mtimeMs, onOpenInEditor }: OtherContentProps) {
  if (content.kind === "markdown") {
    return (
      <div className="px-6 py-5">
        <Markdown text={content.source} />
      </div>
    );
  }
  if (content.kind === "image") {
    return (
      <div className="flex justify-center p-6">
        <img src={`${rawFileUrl(file)}&v=${mtimeMs}`} alt={file} className="max-w-full border border-hair" />
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2 px-5 py-8 text-[13px] text-muted">
      <p>
        {content.kind === "binary"
          ? "글자로 읽을 수 없는 파일이라 미리보기를 보여 주지 않아요."
          : `${formatBytes(content.maxBytes)}보다 큰 파일이라 미리보기를 보여 주지 않아요.`}
      </p>
      <button type="button" onClick={onOpenInEditor} className={`text-fg ${LINK}`}>
        에디터로 열기
      </button>
    </div>
  );
}
