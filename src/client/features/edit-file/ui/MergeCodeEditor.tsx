"use client";

import { MergeView, unifiedMergeView } from "@codemirror/merge";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { codeTheme, loadLanguage, usePrefersDark } from "../lib/codeMirror";
import { SaveNotices } from "./SaveNotices";
import { useBufferedEditor } from "./useBufferedEditor";

interface MergeCodeEditorProps {
  file: string;
  root: string;
  /** The version the change is read against, such as HEAD's; never edited. */
  original: string;
  /** The working copy on disk, edited on the right (or in the unified view); null for a deleted file. */
  disk: { content: string; mtimeMs: number } | null;
  layout: "split" | "unified";
  onDirtyChange?: (dirty: boolean) => void;
}

const COLLAPSE = { margin: 3, minSize: 6 };

/** A diff whose working side is a real editor: type in it, revert a chunk from the original, save with ⌘S. */
export function MergeCodeEditor({ file, root, original, disk, layout, onDirtyChange }: MergeCodeEditorProps) {
  const editing = useBufferedEditor({ file, root, disk, onDirtyChange });
  const { viewRef, textRef, extensionsRef } = editing;
  const hostRef = useRef<HTMLDivElement>(null);
  const dark = usePrefersDark();
  const editable = disk !== null;

  // Rebuilt when the original moves (a commit) or the layout changes; the unsaved text carries over through textRef.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const readOnly: Extension[] = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
    const working = (language: Compartment): Extension[] => [...(editable ? extensionsRef.current : readOnly), basicSetup, language.of([]), codeTheme(dark)];
    const scrollTop = host.querySelector(".cm-scroller")?.scrollTop ?? 0;
    host.replaceChildren();
    const workingLanguage = new Compartment();
    if (layout === "split") {
      const originalLanguage = new Compartment();
      const merge = new MergeView({
        parent: host,
        a: { doc: original, extensions: [...readOnly, basicSetup, originalLanguage.of([]), codeTheme(dark)] },
        b: { doc: textRef.current, extensions: working(workingLanguage) },
        revertControls: editable ? "a-to-b" : undefined,
        collapseUnchanged: COLLAPSE,
        gutter: true,
      });
      viewRef.current = merge.b;
      merge.b.scrollDOM.scrollTop = scrollTop;
      void loadLanguage(merge.a, originalLanguage, file);
      void loadLanguage(merge.b, workingLanguage, file);
      return () => {
        merge.destroy();
        viewRef.current = null;
      };
    }
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: textRef.current,
        extensions: [...working(workingLanguage), unifiedMergeView({ original, mergeControls: editable, collapseUnchanged: COLLAPSE })],
      }),
    });
    viewRef.current = view;
    view.scrollDOM.scrollTop = scrollTop;
    void loadLanguage(view, workingLanguage, file);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [file, original, layout, dark, editable, extensionsRef, textRef, viewRef]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SaveNotices buffer={editing.buffer} onOverwrite={() => editing.save(true)} onTakeDisk={editing.takeDisk} />
      <div ref={hostRef} className="min-h-0 flex-1 overflow-auto [&_.cm-mergeView]:h-full [&_.cm-mergeViewEditors]:min-h-full" />
    </div>
  );
}
