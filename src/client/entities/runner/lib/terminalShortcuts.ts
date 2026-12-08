import type { FocusSide, SplitDirection } from "./paneTree";

export interface ShortcutKey {
  code: string;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

export type TerminalShortcut =
  | { type: "new-tab" }
  | { type: "split"; direction: SplitDirection }
  | { type: "close" }
  | { type: "focus"; side: FocusSide }
  | { type: "zoom" }
  | { type: "step-tab"; delta: 1 | -1 }
  | { type: "select-tab"; index: number };

const ARROW_SIDES: Record<string, FocusSide> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

/** Ghostty's default key bindings; `code` keeps them on the same physical keys under a Korean input source. */
export function terminalShortcutOf({ code, metaKey, shiftKey, altKey, ctrlKey }: ShortcutKey): TerminalShortcut | null {
  if (!metaKey || ctrlKey) return null;
  const side = ARROW_SIDES[code];
  if (altKey) return side && !shiftKey ? { type: "focus", side } : null;
  if (code === "KeyD") return { type: "split", direction: shiftKey ? "column" : "row" };
  if (code === "Enter" && shiftKey) return { type: "zoom" };
  if (shiftKey && code === "BracketLeft") return { type: "step-tab", delta: -1 };
  if (shiftKey && code === "BracketRight") return { type: "step-tab", delta: 1 };
  if (shiftKey) return null;
  if (code === "KeyT") return { type: "new-tab" };
  if (code === "KeyW") return { type: "close" };
  const digit = /^Digit([1-9])$/.exec(code);
  if (digit) return { type: "select-tab", index: Number(digit[1]) - 1 };
  return null;
}
