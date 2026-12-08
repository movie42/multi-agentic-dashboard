import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { newLayout, splitFocused, toggleZoom } from "../lib/paneTree";
import { TerminalPanes } from "./TerminalPanes";

function setup(layout = splitFocused(newLayout("a"), "b", "row")) {
  const onFocus = vi.fn<(sessionId: string) => void>();
  const onResize = vi.fn<(path: readonly number[], ratio: number) => void>();
  render(<TerminalPanes layout={layout} renderPane={(id) => <span>셸 {id}</span>} onFocus={onFocus} onResize={onResize} />);
  return { onFocus, onResize };
}

describe("TerminalPanes", () => {
  it("draws one pane per shell and marks the focused one", () => {
    setup();
    expect(screen.getByText("셸 a")).not.toBeNull();
    expect(screen.getByText("셸 b").closest("[data-pane]")?.getAttribute("data-focused")).toBe("true");
    expect(screen.getByText("셸 a").closest("[data-pane]")?.getAttribute("data-focused")).toBe("false");
  });

  it("focuses a pane that is clicked", () => {
    const { onFocus } = setup();
    fireEvent.pointerDown(screen.getByText("셸 a"));
    expect(onFocus).toHaveBeenCalledWith("a");
  });

  it("moves the divider with the arrow keys", () => {
    const { onResize } = setup();
    fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowLeft" });
    expect(onResize).toHaveBeenCalledWith([], 0.45);
  });

  it("shows only the zoomed pane and keeps the others mounted", () => {
    setup(toggleZoom(splitFocused(newLayout("a"), "b", "row")));
    expect(screen.getByText("셸 a").closest("[data-pane]")?.classList.contains("hidden")).toBe(true);
    expect(screen.queryByRole("separator")).toBeNull();
  });
});
