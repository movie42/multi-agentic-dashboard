"use client";

import type { LineSelection } from "../lib/lineSelection";
import { gotoLine } from "@codemirror/search";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { basicSetup } from "codemirror";
import { useEffect, useRef } from "react";
import { codeTheme, loadLanguage, usePrefersDark } from "../lib/codeMirror";
import { SaveNotices } from "./SaveNotices";
import { useBufferedEditor } from "./useBufferedEditor";

interface CodeEditorProps {
  file: string;
  root: string | null;
  disk: { content: string; mtimeMs: number };
  /** A line to put the cursor on, from a content search hit. */
  line?: number | null;
  onDirtyChange?: (dirty: boolean) => void;
  /** The lines under the selection; null for a bare cursor. */
  onSelectLines?: (selection: LineSelection | null) => void;
}

/** One file in an editable CodeMirror view; ⌘S saves it, refusing when the disk changed since it was read. */
export function CodeEditor({ file, root, disk, line = null, onDirtyChange, onSelectLines }: CodeEditorProps) {
  const editing = useBufferedEditor({ file, root, disk, onDirtyChange, onSelectLines });
  const { viewRef, textRef, extensionsRef } = editing;
  const hostRef = useRef<HTMLDivElement>(null);
  const themeRef = useRef(new Compartment());
  const dark = usePrefersDark();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const language = new Compartment();
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: textRef.current,
        extensions: [keymap.of([{ key: "Ctrl-g", preventDefault: true, run: gotoLine }]), ...extensionsRef.current, basicSetup, language.of([]), themeRef.current.of(codeTheme(false))],
      }),
    });
    viewRef.current = view;
    void loadLanguage(view, language, file);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [file, extensionsRef, textRef, viewRef]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeRef.current.reconfigure(codeTheme(dark)) });
  }, [dark, viewRef]);

  const loaded = editing.buffer.replace > 0;
  useEffect(() => {
    const view = viewRef.current;
    if (!view || line === null || !loaded) return;
    const target = view.state.doc.line(Math.max(1, Math.min(line, view.state.doc.lines)));
    view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "center" }) });
    view.focus();
  }, [line, loaded, viewRef]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <SaveNotices buffer={editing.buffer} onOverwrite={() => editing.save(true)} onTakeDisk={editing.takeDisk} />
      <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden" />
    </div>
  );
}
