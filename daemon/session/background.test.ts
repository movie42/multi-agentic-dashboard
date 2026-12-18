import { describe, expect, it } from "vitest";
import { backgroundOnScreen } from "./background.ts";

const screen = (...footer: string[]) => [...Array.from({ length: 20 }, () => ""), "╭────╮", "│ >  │", "╰────╯", ...footer];

describe("backgroundOnScreen", () => {
  it("sees a background task in the footer under the prompt box", () => {
    expect(backgroundOnScreen(screen("  ⏵⏵ bypass permissions on (shift+tab to cycle) · 1 background task · ↓ to manage"))).toBe(true);
    expect(backgroundOnScreen(screen("  ⏵⏵ bypass permissions on · 2 background tasks"))).toBe(true);
    expect(backgroundOnScreen(screen("  ⏵⏵ bypass permissions on · 1 shell · ↓ to view"))).toBe(true);
    expect(backgroundOnScreen(screen("  ⏵⏵ bypass permissions on · 3 bashes running"))).toBe(true);
  });

  it("sees nothing once the footer no longer shows one", () => {
    expect(backgroundOnScreen(screen("  ⏵⏵ bypass permissions on (shift+tab to cycle)"))).toBe(false);
    expect(backgroundOnScreen(screen("  ? for shortcuts"))).toBe(false);
  });

  it("ignores conversation text above the footer", () => {
    const lines = ["Started 1 background task", ...Array.from({ length: 10 }, () => "")];
    expect(backgroundOnScreen(lines)).toBe(false);
  });
});
