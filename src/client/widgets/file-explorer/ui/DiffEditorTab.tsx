"use client";

import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { fileReadQueryOptions, fileStatQueryOptions } from "@/client/entities/files";
import { headVersionQueryOptions } from "@/client/entities/git-graph";
import { useExplorerTabs } from "@/client/features/browse-files";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { relativeTo } from "@/client/shared/lib/paths";
import { codeTheme, loadLanguage, usePrefersDark } from "../lib/codeMirror";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface DiffEditorTabProps {
  file: string;
  root: string;
  active: boolean;
}

/** HEAD on the left, the working tree on the right, as VS Code's diff editor shows a changed file. */
export function DiffEditorTab({ file, root, active }: DiffEditorTabProps) {
  const relative = relativeTo(root, file);
  const head = useQuery({ ...headVersionQueryOptions(root, relative), enabled: active });
  const stat = useQuery({ ...fileStatQueryOptions(file), enabled: active });
  // A deleted file has no stat; its right side is empty.
  const deleted = stat.isError;
  const read = useQuery({ ...fileReadQueryOptions(file, stat.data?.mtimeMs ?? null), placeholderData: keepPreviousData });
  const [storedLayout, writeLayout] = useStoredList("agent-control:explorer-diff-layout");
  const layout = storedLayout[0] === "unified" ? "unified" : "split";
  const open = useExplorerTabs((state) => state.open);
  const content = read.data?.content ?? null;
  const working = deleted ? "" : content?.kind === "text" || content?.kind === "markdown" ? content.source : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <div className="flex items-center gap-3 border-b border-hair px-3 py-1 text-[12px]">
        <span className="min-w-0 flex-1 truncate text-muted">
          <span className="font-semibold text-fg">{relative}</span> · HEAD ↔ 지금 워크트리
        </span>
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
        {!deleted && (
          <button type="button" onClick={() => open({ kind: "file", path: file }, { preview: false })} className={`shrink-0 ${LINK}`}>
            파일 열기
          </button>
        )}
      </div>
      {head.error ? (
        <p className="px-5 py-8 text-[13px] text-muted">{head.error.message}</p>
      ) : content && working === null ? (
        <p className="px-5 py-8 text-[13px] text-muted">글자로 비교할 수 없는 파일이에요.</p>
      ) : head.data === undefined || working === null ? (
        <p className="px-5 py-8 text-[13px] text-muted">불러오는 중…</p>
      ) : (
        <MergeEditor key={layout} file={file} original={head.data} modified={working} layout={layout} />
      )}
    </div>
  );
}

interface MergeEditorProps {
  file: string;
  original: string;
  modified: string;
  layout: "split" | "unified";
}

function MergeEditor({ file, original, modified, layout }: MergeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const dark = usePrefersDark();

  // Read-only on both sides, so a fresh view on each content change loses nothing but the scroll, which is kept.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const language = new Compartment();
    const extensions = (): Extension[] => [basicSetup, EditorState.readOnly.of(true), EditorView.editable.of(false), language.of([]), codeTheme(dark)];
    const scrollTop = host.querySelector(".cm-scroller")?.scrollTop ?? 0;
    host.replaceChildren();
    if (layout === "split") {
      const merge = new MergeView({
        parent: host,
        a: { doc: original, extensions: extensions() },
        b: { doc: modified, extensions: extensions() },
        collapseUnchanged: { margin: 3, minSize: 6 },
        gutter: true,
      });
      void loadLanguage(merge.a, language, file);
      void loadLanguage(merge.b, language, file);
      return () => merge.destroy();
    }
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: modified,
        extensions: [...extensions(), unifiedMergeView({ original, mergeControls: false, collapseUnchanged: { margin: 3, minSize: 6 } })],
      }),
    });
    view.scrollDOM.scrollTop = scrollTop;
    void loadLanguage(view, language, file);
    return () => view.destroy();
  }, [file, original, modified, layout, dark]);

  return <div ref={hostRef} className="min-h-0 flex-1 overflow-auto [&_.cm-mergeView]:h-full [&_.cm-mergeViewEditors]:min-h-full" />;
}
