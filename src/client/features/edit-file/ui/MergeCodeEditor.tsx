"use client";

import type { LineSelection } from "../lib/lineSelection";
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
  /** Fold the unchanged runs; false shows the whole file. */
  collapse: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  /** The working side's lines under the selection; null for a bare cursor. */
  onSelectLines?: (selection: LineSelection | null) => void;
}

const COLLAPSE = { margin: 3, minSize: 6 };

/** A diff whose working side is a real editor: type in it, revert a chunk from the original, save with ⌘S. */
export function MergeCodeEditor({ file, root, original, disk, layout, collapse, onDirtyChange, onSelectLines }: MergeCodeEditorProps) {
  const editing = useBufferedEditor({ file, root, disk, onDirtyChange, onSelectLines });
  const { viewRef, textRef, extensionsRef, selectionRef } = editing;
  const hostRef = useRef<HTMLDivElement>(null);
  const dark = usePrefersDark();
  const editable = disk !== null;

  // Rebuilt when the original moves (a commit), the layout changes, or text arrives from disk: CodeMirror folds the
  // unchanged runs only when a view is built, and a whole-document replace would unfold them. The unsaved text carries
  // over through textRef.
  const loads = editing.buffer.replace;
  const collapseUnchanged = collapse ? COLLAPSE : undefined;
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const readOnly: Extension[] = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
    const working = (language: Compartment): Extension[] => [...(editable ? extensionsRef.current : [...readOnly, selectionRef.current]), basicSetup, language.of([]), codeTheme(dark)];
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
        collapseUnchanged,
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
        extensions: [...working(workingLanguage), unifiedMergeView({ original, mergeControls: editable, collapseUnchanged })],
      }),
    });
    viewRef.current = view;
    view.scrollDOM.scrollTop = scrollTop;
    void loadLanguage(view, workingLanguage, file);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- collapseUnchanged follows collapse; loads rebuilds after a disk read
  }, [file, original, layout, collapse, loads, dark, editable, extensionsRef, selectionRef, textRef, viewRef]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SaveNotices buffer={editing.buffer} onOverwrite={() => editing.save(true)} onTakeDisk={editing.takeDisk} />
      <div ref={hostRef} className="min-h-0 flex-1 overflow-auto [&_.cm-mergeView]:h-full [&_.cm-mergeViewEditors]:min-h-full" />
    </div>
  );
}
