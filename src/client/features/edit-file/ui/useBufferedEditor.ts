"use client";

import { lineSelectionOf, type LineSelection } from "../lib/lineSelection";
import type { Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useReducer, useRef } from "react";
import { fileKeys, saveFile } from "@/client/entities/files";
import { gitGraphKeys } from "@/client/entities/git-graph";
import { toastError } from "@/client/shared/model/toastStore";
import { bufferReducer, initialBuffer } from "../model/buffer";

export interface BufferedEditorOptions {
  file: string;
  /** The worktree the file sits in; its git status is refreshed after a save. */
  root: string | null;
  /** What the disk has; null for a file that is gone, which is shown but not saved. */
  disk: { content: string; mtimeMs: number } | null;
  onDirtyChange?: (dirty: boolean) => void;
  /** The lines under the selection whenever it changes; null for a bare cursor. */
  onSelectLines?: (selection: LineSelection | null) => void;
}

/**
 * Holds one file's unsaved text next to its disk copy and binds it to whichever CodeMirror view the caller builds:
 * the caller puts `extensionsRef.current` in that view and assigns it to `viewRef`, both inside an effect.
 */
export function useBufferedEditor({ file, root, disk, onDirtyChange, onSelectLines }: BufferedEditorOptions) {
  const [buffer, dispatch] = useReducer(bufferReducer, initialBuffer);
  const viewRef = useRef<EditorView | null>(null);
  const textRef = useRef(buffer.text);
  const queryClient = useQueryClient();

  const save = async (overwrite: boolean) => {
    if (!disk) return;
    const text = viewRef.current?.state.doc.toString() ?? buffer.text;
    try {
      const result = await saveFile(file, text, overwrite ? null : (buffer.baseline?.mtimeMs ?? null));
      if (result.ok) {
        dispatch({ type: "saved", content: text, mtimeMs: result.mtimeMs });
        queryClient.setQueryData(fileKeys.stat(file), { path: file, mtimeMs: result.mtimeMs });
        if (root) {
          void queryClient.invalidateQueries({ queryKey: gitGraphKeys.working(root) });
          void queryClient.invalidateQueries({ queryKey: gitGraphKeys.workingDiff(root, file.slice(root.length + 1)) });
        }
      } else if (result.conflict) dispatch({ type: "conflict" });
      else toastError("save-file", new Error(result.error), { file });
    } catch (error) {
      toastError("save-file", error, { file });
    }
  };
  useEffect(() => {
    textRef.current = buffer.text;
  });

  // Built once, before the caller's own effects build a view, so views never need rebuilding when the buffer changes.
  const onSaveKey = useEffectEvent(() => void save(false));
  const reportSelection = useEffectEvent((selection: LineSelection | null) => onSelectLines?.(selection));
  const extensionsRef = useRef<Extension[]>([]);
  /** Also for read-only views, which leave out the editing extensions. */
  const selectionRef = useRef<Extension>([]);
  useEffect(() => {
    selectionRef.current = EditorView.updateListener.of((update) => {
      if (update.selectionSet) reportSelection(lineSelectionOf(update.state));
    });
    extensionsRef.current = [
      selectionRef.current,
      keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (onSaveKey(), true) }]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !update.transactions.some((transaction) => transaction.isUserEvent("flow.replace"))) {
          dispatch({ type: "edited", text: update.state.doc.toString() });
        }
      }),
    ];
  }, []);

  const diskContent = disk?.content ?? null;
  const diskMtime = disk?.mtimeMs ?? null;
  useEffect(() => {
    if (diskContent === null || diskMtime === null) return;
    dispatch({ type: "loaded", content: diskContent, mtimeMs: diskMtime });
  }, [diskContent, diskMtime]);

  const reportDirty = useEffectEvent((dirty: boolean) => onDirtyChange?.(dirty));
  useEffect(() => {
    reportDirty(buffer.dirty);
  }, [buffer.dirty]);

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

  return {
    buffer,
    viewRef,
    selectionRef,
    /** The text a freshly built view starts with: the unsaved edits survive a rebuild. */
    textRef,
    extensionsRef,
    save: (overwrite: boolean) => void save(overwrite),
    takeDisk: () => dispatch({ type: "take-disk" }),
  };
}
