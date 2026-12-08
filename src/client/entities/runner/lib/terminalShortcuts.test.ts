import { describe, expect, it } from "vitest";
import { terminalShortcutOf, type ShortcutKey } from "./terminalShortcuts";

function key(code: string, mods: Partial<Omit<ShortcutKey, "code">> = {}): ShortcutKey {
  return { code, metaKey: false, shiftKey: false, altKey: false, ctrlKey: false, ...mods };
}

describe("terminalShortcutOf", () => {
  it("maps Ghostty's default keys to terminal actions", () => {
    expect(terminalShortcutOf(key("KeyT", { metaKey: true }))).toEqual({ type: "new-tab" });
    expect(terminalShortcutOf(key("KeyD", { metaKey: true }))).toEqual({ type: "split", direction: "row" });
    expect(terminalShortcutOf(key("KeyD", { metaKey: true, shiftKey: true }))).toEqual({ type: "split", direction: "column" });
    expect(terminalShortcutOf(key("KeyW", { metaKey: true }))).toEqual({ type: "close" });
    expect(terminalShortcutOf(key("ArrowLeft", { metaKey: true, altKey: true }))).toEqual({ type: "focus", side: "left" });
    expect(terminalShortcutOf(key("ArrowDown", { metaKey: true, altKey: true }))).toEqual({ type: "focus", side: "down" });
    expect(terminalShortcutOf(key("Enter", { metaKey: true, shiftKey: true }))).toEqual({ type: "zoom" });
  });

  it("maps Ghostty's tab keys", () => {
    expect(terminalShortcutOf(key("BracketLeft", { metaKey: true, shiftKey: true }))).toEqual({ type: "step-tab", delta: -1 });
    expect(terminalShortcutOf(key("BracketRight", { metaKey: true, shiftKey: true }))).toEqual({ type: "step-tab", delta: 1 });
    expect(terminalShortcutOf(key("Digit1", { metaKey: true }))).toEqual({ type: "select-tab", index: 0 });
    expect(terminalShortcutOf(key("Digit9", { metaKey: true }))).toEqual({ type: "select-tab", index: 8 });
  });

  it("leaves every other key to the terminal", () => {
    expect(terminalShortcutOf(key("KeyD"))).toBeNull();
    expect(terminalShortcutOf(key("KeyD", { ctrlKey: true }))).toBeNull();
    expect(terminalShortcutOf(key("ArrowLeft", { metaKey: true }))).toBeNull();
    expect(terminalShortcutOf(key("KeyC", { metaKey: true }))).toBeNull();
    expect(terminalShortcutOf(key("Backquote", { ctrlKey: true }))).toBeNull();
    expect(terminalShortcutOf(key("Digit0", { metaKey: true }))).toBeNull();
  });
});
