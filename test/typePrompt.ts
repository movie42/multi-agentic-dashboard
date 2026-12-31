import { EditorView } from "@codemirror/view";
import { act, fireEvent } from "@testing-library/react";

/** Types into a PromptEditor. user-event moves jsdom's caret by itself, which CodeMirror does not follow, so letters get lost. */
export function typePrompt(box: HTMLElement, text: string): void {
  const view = EditorView.findFromDOM(box);
  if (!view) throw new Error("editor missing");
  for (const part of text.split(/(\{Enter\}|\{Shift\+Enter\})/)) {
    if (part.startsWith("{")) {
      fireEvent.keyDown(box, { key: "Enter", code: "Enter", keyCode: 13, shiftKey: part.includes("Shift") });
    } else if (part) {
      act(() => view.dispatch(view.state.replaceSelection(part), { userEvent: "input.type" }));
    }
  }
}
