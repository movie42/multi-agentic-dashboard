import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MenuItem } from "./ContextMenu";
import { MenuGroups } from "./MenuGroups";

function openGroup(panelTop: number) {
  // The side panel is 300px tall wherever it opens.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return this.getAttribute("aria-label") === "만들기" ? DOMRect.fromRect({ x: 300, y: panelTop, width: 240, height: 300 }) : DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 });
  });
  render(<MenuGroups at={{ x: 10, y: 10 }} groups={[{ label: "만들기", items: [<MenuItem key="a" onSelect={() => {}}>새 세션</MenuItem>, <MenuItem key="b" onSelect={() => {}}>터미널</MenuItem>]}]} />);
  fireEvent.mouseEnter(screen.getByText("만들기").closest("div")!);
  return screen.getByRole("menu", { name: "만들기" });
}

describe("MenuGroups", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens a group's items downward when they fit below", () => {
    vi.stubGlobal("innerHeight", 800);
    expect(openGroup(100).className).toContain("top-0");
  });

  it("opens a group's items upward when they would run off the bottom of the window", () => {
    vi.stubGlobal("innerHeight", 800);
    const panel = openGroup(600);
    expect(panel.className).toContain("bottom-0");
    expect(panel.className).not.toContain("top-0");
  });
});
