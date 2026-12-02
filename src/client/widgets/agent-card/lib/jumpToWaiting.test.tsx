import { afterEach, describe, expect, it, vi } from "vitest";
import { jumpToWaiting } from "./jumpToWaiting";

function card(): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = '<p data-waiting-ask id="a"></p><p id="x"></p><p data-waiting-ask id="b"></p>';
  for (const element of root.querySelectorAll<HTMLElement>("p")) element.scrollIntoView = vi.fn();
  return root;
}

describe("jumpToWaiting", () => {
  afterEach(() => vi.useRealTimers());

  it("scrolls to the waiting question at that turn, top first, and marks it for a moment", () => {
    vi.useFakeTimers();
    const root = card();
    jumpToWaiting(root, 1);
    const b = root.querySelector<HTMLElement>("#b")!;
    expect(b.scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(b.hasAttribute("data-jumped")).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(b.hasAttribute("data-jumped")).toBe(false);
  });

  it("wraps around past the last one and does nothing when none waits", () => {
    const root = card();
    jumpToWaiting(root, 2);
    expect(root.querySelector<HTMLElement>("#a")!.scrollIntoView).toHaveBeenCalled();
    expect(() => jumpToWaiting(document.createElement("div"), 0)).not.toThrow();
    expect(() => jumpToWaiting(null, 0)).not.toThrow();
  });
});
