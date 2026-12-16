"use client";

import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useRef } from "react";
import { contentSearchQueryOptions, FileIcon } from "@/client/entities/files";
import { baseName } from "@/client/shared/lib/paths";

interface SearchPanelProps {
  root: string;
  /** Bumped by ⌘⇧F so the input takes focus again. */
  focusKey: number;
  /** The query and its case setting live in the window, so the agent panel can attach the search. */
  query: string;
  onQuery: (query: string) => void;
  caseSensitive: boolean;
  onCaseSensitive: (caseSensitive: boolean) => void;
  onOpen: (file: string, line: number, preview: boolean) => void;
}

/** ⌘⇧F: text across the worktree's files, grouped by file, as VS Code's search view. */
export function SearchPanel({ root, focusKey, query, onQuery, caseSensitive, onCaseSensitive, onOpen }: SearchPanelProps) {
  const deferred = useDeferredValue(query.trim());
  const inputRef = useRef<HTMLInputElement>(null);
  const { data, error, isFetching } = useQuery(contentSearchQueryOptions(root, deferred, caseSensitive));
  const total = data?.files.reduce((sum, file) => sum + file.matches.length, 0) ?? 0;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusKey]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-1.5 border-b border-hair px-2 py-2">
        <div className="flex items-center gap-1">
          <input
            ref={inputRef}
            value={query}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => onQuery(event.target.value)}
            placeholder="파일 내용에서 찾기"
            aria-label="파일 내용에서 찾기"
            className="min-w-0 flex-1 rounded-md bg-tint px-2 py-1 text-[13px] outline-none placeholder:text-muted focus:ring-1 focus:ring-now"
          />
          <button
            type="button"
            aria-pressed={caseSensitive}
            title="대소문자 구분"
            onClick={() => onCaseSensitive(!caseSensitive)}
            className={`shrink-0 rounded px-1.5 py-1 font-mono text-[12px] ${caseSensitive ? "bg-fg text-bg" : "text-muted hover:bg-tint-2"}`}
          >
            Aa
          </button>
        </div>
        <p className="px-1 text-[11px] text-muted">
          {!deferred
            ? "gitignore된 파일은 찾지 않아요"
            : isFetching && !data
              ? "찾는 중…"
              : data
                ? `${data.files.length}개 파일 · ${total}줄${data.truncated ? " (앞쪽 500줄만)" : ""}`
                : ""}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-1.5 py-1.5 text-[13px]">
        {error && <p className="px-2 py-1 text-[12px] text-accent">{error.message}</p>}
        {data?.files.map((file) => {
          const absolute = `${root}/${file.path}`;
          const slash = file.path.lastIndexOf("/");
          return (
            <details key={file.path} open className="mb-1">
              <summary className="flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-[3px] hover:bg-tint">
                <FileIcon name={baseName(file.path)} />
                <span className="shrink-0">{baseName(file.path)}</span>
                {slash > 0 && <span className="truncate text-[12px] text-muted">{file.path.slice(0, slash)}</span>}
                <span className="ml-auto shrink-0 rounded-full bg-tint-2 px-1.5 text-[11px] text-muted">{file.matches.length}</span>
              </summary>
              <ul>
                {file.matches.map((match) => (
                  <li key={match.line}>
                    <button
                      type="button"
                      onClick={() => onOpen(absolute, match.line, true)}
                      onDoubleClick={() => onOpen(absolute, match.line, false)}
                      className="flex w-full min-w-0 items-baseline gap-2 rounded py-[2px] pr-1.5 pl-6 text-left hover:bg-tint"
                    >
                      <span className="w-8 shrink-0 text-right font-mono text-[11px] text-faint">{match.line}</span>
                      <span className="truncate font-mono text-[12px]">{match.text.trim()}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </div>
  );
}
