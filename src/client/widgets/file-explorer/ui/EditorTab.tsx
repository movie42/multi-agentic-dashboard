"use client";

import { gotoLine } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { basicSetup } from "codemirror";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import type { FileContent } from "@/common/files/types";
import { fileKeys, fileReadQueryOptions, fileStatQueryOptions, rawFileUrl, saveFile } from "@/client/entities/files";
import { gitGraphKeys } from "@/client/entities/git-graph";
import { useExplorerTabs } from "@/client/features/browse-files";
import { postAction } from "@/client/shared/api/actions";
import { relativeTo } from "@/client/shared/lib/paths";
import { toastError } from "@/client/shared/model/toastStore";
import { codeTheme, loadLanguage, usePrefersDark } from "../lib/codeMirror";
import { bufferReducer, initialBuffer } from "../model/buffer";

const LINK = "underline decoration-faint underline-offset-[3px] hover:decoration-current";

interface EditorTabProps {
  tabId: string;
  file: string;
  root: string;
  /** Only the visible tab keeps checking the file for changes. */
  active: boolean;
  /** A line to put the cursor on, from a content search hit. */
  line: number | null;
}

export function EditorTab({ tabId, file, root, active, line }: EditorTabProps) {
  const stat = useQuery({ ...fileStatQueryOptions(file), enabled: active });
  // The previous read stays on screen while a newer mtime loads, so the editor and its unsaved edits are not torn down.
  const read = useQuery({ ...fileReadQueryOptions(file, stat.data?.mtimeMs ?? null), placeholderData: keepPreviousData });
  const content = read.data?.content ?? null;
  const crumbs = relativeTo(root, file).split("/");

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
        <button type="button" onClick={() => void openInEditor()} className={`shrink-0 ${LINK}`}>
          에디터로 열기
        </button>
      </div>
      {stat.error || read.error ? (
        <p className="px-5 py-8 text-[13px] text-muted">{(stat.error ?? read.error)?.message}</p>
      ) : !content || !read.data ? (
        <p className="px-5 py-8 text-[13px] text-muted">불러오는 중…</p>
      ) : content.kind === "text" || content.kind === "markdown" ? (
        <CodeEditor tabId={tabId} file={file} root={root} disk={{ content: content.source, mtimeMs: read.data.mtimeMs }} line={line} />
      ) : (
        <OtherContent file={file} content={content} mtimeMs={read.data.mtimeMs} onOpenInEditor={() => void openInEditor()} />
      )}
    </div>
  );
}

interface CodeEditorProps {
  tabId: string;
  file: string;
  root: string;
  disk: { content: string; mtimeMs: number };
  line: number | null;
}

function CodeEditor({ tabId, file, root, disk, line }: CodeEditorProps) {
  const [buffer, dispatch] = useReducer(bufferReducer, initialBuffer);
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeRef = useRef(new Compartment());
  const dark = usePrefersDark();
  const queryClient = useQueryClient();
  const setDirty = useExplorerTabs((state) => state.setDirty);

  const save = async (overwrite: boolean) => {
    const text = viewRef.current?.state.doc.toString() ?? buffer.text;
    try {
      const result = await saveFile(file, text, overwrite ? null : (buffer.baseline?.mtimeMs ?? null));
      if (result.ok) {
        dispatch({ type: "saved", content: text, mtimeMs: result.mtimeMs });
        queryClient.setQueryData(fileKeys.stat(file), { path: file, mtimeMs: result.mtimeMs });
        void queryClient.invalidateQueries({ queryKey: gitGraphKeys.working(root) });
      } else if (result.conflict) dispatch({ type: "conflict" });
      else toastError("save-file", new Error(result.error), { file });
    } catch (error) {
      toastError("save-file", error, { file });
    }
  };

  useEffect(() => {
    dispatch({ type: "loaded", content: disk.content, mtimeMs: disk.mtimeMs });
  }, [disk.content, disk.mtimeMs]);

  useEffect(() => {
    setDirty(tabId, buffer.dirty);
  }, [tabId, buffer.dirty, setDirty]);

  const onEdit = useEffectEvent((text: string) => dispatch({ type: "edited", text }));
  const onSaveKey = useEffectEvent(() => void save(false));

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const language = new Compartment();
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: "",
        extensions: [
          keymap.of([
            { key: "Mod-s", preventDefault: true, run: () => (onSaveKey(), true) },
            { key: "Ctrl-g", preventDefault: true, run: gotoLine },
          ]),
          basicSetup,
          language.of([]),
          themeRef.current.of(codeTheme(false)),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !update.transactions.some((transaction) => transaction.isUserEvent("flow.replace"))) {
              onEdit(update.state.doc.toString());
            }
          }),
        ],
      }),
    });
    viewRef.current = view;
    void loadLanguage(view, language, file);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [file]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeRef.current.reconfigure(codeTheme(dark)) });
  }, [dark]);

  // Text from disk replaces the document but keeps the cursor and scroll where the person left them.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || buffer.replace === 0) return;
    const current = view.state.doc.toString();
    if (current === buffer.text) return;
    const head = Math.min(view.state.selection.main.head, buffer.text.length);
    const scrollTop = view.scrollDOM.scrollTop;
    view.dispatch({ changes: { from: 0, to: current.length, insert: buffer.text }, selection: { anchor: head }, userEvent: "flow.replace" });
    view.scrollDOM.scrollTop = scrollTop;
  }, [buffer.replace, buffer.text]);

  const loaded = buffer.replace > 0;
  useEffect(() => {
    const view = viewRef.current;
    if (!view || line === null || !loaded) return;
    const target = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
    view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
    view.focus();
  }, [line, loaded]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {buffer.conflict && (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-hair bg-ask/15 px-3 py-1.5 text-[12px]">
          <span className="font-semibold">연 뒤에 디스크의 파일이 바뀌어서 저장하지 않았어요.</span>
          <button type="button" onClick={() => void save(true)} className={LINK}>
            내 내용으로 덮어쓰기
          </button>
          <button type="button" onClick={() => dispatch({ type: "take-disk" })} className={LINK}>
            디스크 내용 불러오기 (내 변경 버림)
          </button>
        </div>
      )}
      {!buffer.conflict && buffer.external && (
        <div role="status" className="flex flex-wrap items-center gap-3 border-b border-hair bg-tint px-3 py-1.5 text-[12px]">
          <span>저장하지 않은 변경이 있는 동안 디스크의 파일이 바뀌었어요.</span>
          <button type="button" onClick={() => dispatch({ type: "take-disk" })} className={LINK}>
            디스크 내용 불러오기 (내 변경 버림)
          </button>
        </div>
      )}
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden" />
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
        {/* eslint-disable-next-line @next/next/no-img-element -- a local file served by this app, not an optimizable asset */}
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
