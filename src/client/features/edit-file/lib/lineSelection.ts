import type { EditorState } from "@codemirror/state";

export interface LineSelection {
  startLine: number;
  endLine: number;
  text: string;
}

/** The whole lines under the main selection; a selection ending at a line's first column does not take that line. */
export function lineSelectionOf(state: EditorState): LineSelection | null {
  const { from, to } = state.selection.main;
  if (from === to) return null;
  const first = state.doc.lineAt(from);
  const endsAtLineStart = state.doc.lineAt(to).from === to;
  const last = state.doc.lineAt(endsAtLineStart ? to - 1 : to);
  return { startLine: first.number, endLine: last.number, text: state.doc.sliceString(first.from, last.to) };
}
