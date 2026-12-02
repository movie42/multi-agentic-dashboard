import { describe, expect, it } from "vitest";
import { pageShortcutOf } from "../desktop/pageShortcut.mjs";

const key = (input: Partial<{ type: string; key: string; meta: boolean; shift: boolean; alt: boolean; isAutoRepeat: boolean }>) => ({
  type: "keyDown",
  key: "",
  meta: true,
  shift: false,
  alt: false,
  isAutoRepeat: false,
  ...input,
});

describe("pageShortcutOf", () => {
  it("hands ⌘R to the page", () => {
    expect(pageShortcutOf(key({ key: "r" }))).toBe("reload");
    expect(pageShortcutOf(key({ key: "R" }))).toBe("reload");
  });

  it("hands ⌘W to the page before the menu closes the window", () => {
    expect(pageShortcutOf(key({ key: "w" }))).toBe("close");
  });

  it("swallows a held ⌘W so it cannot run on into closing the window", () => {
    expect(pageShortcutOf(key({ key: "w", isAutoRepeat: true }))).toBe("held");
  });

  it("leaves other keys and modifier mixes to the menu", () => {
    expect(pageShortcutOf(key({ key: "w", shift: true }))).toBeNull();
    expect(pageShortcutOf(key({ key: "w", alt: true }))).toBeNull();
    expect(pageShortcutOf(key({ key: "w", meta: false }))).toBeNull();
    expect(pageShortcutOf(key({ key: "w", type: "keyUp" }))).toBeNull();
    expect(pageShortcutOf(key({ key: "q" }))).toBeNull();
  });
});
