/**
 * Shortcuts the board answers before Electron's default menu does: that menu's Reload (⌘R) would
 * reload the whole board and its Close (⌘W) would close the window, quitting the app, while a
 * panel is still open over the board. "held" is a ⌘W key repeat, swallowed so holding the keys
 * cannot run past the last panel into closing the window.
 *
 * @param {{ type: string; key: string; meta: boolean; shift: boolean; alt: boolean; isAutoRepeat: boolean }} input
 * @returns {"reload" | "close" | "held" | null}
 */
export function pageShortcutOf(input) {
  if (input.type !== "keyDown" || !input.meta || input.shift || input.alt) return null;
  const key = input.key.toLowerCase();
  if (key === "r") return "reload";
  if (key === "w") return input.isAutoRepeat ? "held" : "close";
  return null;
}
