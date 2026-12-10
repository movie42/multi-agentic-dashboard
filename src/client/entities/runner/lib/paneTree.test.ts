import { describe, expect, it } from "vitest";
import { closePane, keepSessions, moveFocus, newLayout, paneRects, resizeSplit, sessionIdsOf, splitFocused, toggleZoom, type PaneLayout } from "./paneTree";

function threeAcross(): PaneLayout {
  // a | b | c, focus on c
  return splitFocused(splitFocused(newLayout("a"), "b", "row"), "c", "row");
}

describe("splitFocused", () => {
  it("puts the new pane after the focused one and focuses it", () => {
    const layout = splitFocused(newLayout("a"), "b", "row");
    expect(layout.tree).toEqual({
      kind: "split",
      direction: "row",
      ratio: 0.5,
      first: { kind: "leaf", sessionId: "a" },
      second: { kind: "leaf", sessionId: "b" },
    });
    expect(layout.focusId).toBe("b");
  });

  it("keeps every session in exactly one pane", () => {
    const layout = splitFocused(threeAcross(), "d", "column");
    expect(sessionIdsOf(layout.tree)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("closePane", () => {
  it("lets the sibling take the space and moves focus to it", () => {
    const layout = closePane(splitFocused(newLayout("a"), "b", "row"), "b");
    expect(layout).toEqual({ tree: { kind: "leaf", sessionId: "a" }, focusId: "a", zoomedId: null });
  });

  it("moves focus into the closed pane's sibling, not the first pane", () => {
    // a | (b over c), focus on c; closing c leaves focus on b
    const layout = splitFocused(splitFocused(newLayout("a"), "b", "row"), "c", "column");
    expect(closePane(layout, "c")?.focusId).toBe("b");
  });

  it("returns null when the last pane closes", () => {
    expect(closePane(newLayout("a"), "a")).toBeNull();
  });

  it("clears the zoom when the zoomed pane closes", () => {
    const zoomed = toggleZoom(threeAcross());
    expect(zoomed.zoomedId).toBe("c");
    expect(closePane(zoomed, "c")?.zoomedId).toBeNull();
  });
});

describe("moveFocus", () => {
  it("moves to the pane that touches the focused one on that side", () => {
    const layout = threeAcross();
    expect(moveFocus(layout, "left").focusId).toBe("b");
    expect(moveFocus(moveFocus(layout, "left"), "left").focusId).toBe("a");
  });

  it("stays put when nothing is on that side", () => {
    expect(moveFocus(threeAcross(), "right").focusId).toBe("c");
  });

  it("moves between stacked panes", () => {
    const layout = splitFocused(newLayout("top"), "bottom", "column");
    expect(moveFocus(layout, "up").focusId).toBe("top");
  });
});

describe("resizeSplit", () => {
  it("changes the ratio of the split at the path, held between 0.1 and 0.9", () => {
    const layout = splitFocused(newLayout("a"), "b", "row");
    expect(resizeSplit(layout, [], 0.3).tree).toMatchObject({ ratio: 0.3 });
    expect(resizeSplit(layout, [], 0.99).tree).toMatchObject({ ratio: 0.9 });
    expect(resizeSplit(layout, [], 0).tree).toMatchObject({ ratio: 0.1 });
  });
});

describe("keepSessions", () => {
  it("drops panes whose session is gone", () => {
    expect(keepSessions(threeAcross(), new Set(["a", "c"]))?.tree).toMatchObject({
      first: { sessionId: "a" },
      second: { sessionId: "c" },
    });
  });

  it("returns null when no session is left", () => {
    expect(keepSessions(threeAcross(), new Set())).toBeNull();
  });
});

describe("paneRects", () => {
  it("places each pane and each divider as a share of the whole area", () => {
    // a | (b over c), split 30 / 70
    const layout = resizeSplit(splitFocused(splitFocused(newLayout("a"), "b", "row"), "c", "column"), [], 0.3);
    const { panes, dividers } = paneRects(layout.tree);
    expect(panes).toEqual([
      { sessionId: "a", left: 0, top: 0, right: 0.3, bottom: 1 },
      { sessionId: "b", left: 0.3, top: 0, right: 1, bottom: 0.5 },
      { sessionId: "c", left: 0.3, top: 0.5, right: 1, bottom: 1 },
    ]);
    expect(dividers).toEqual([
      { path: [], direction: "row", left: 0, top: 0, right: 1, bottom: 1, at: 0.3 },
      { path: [1], direction: "column", left: 0.3, top: 0, right: 1, bottom: 1, at: 0.5 },
    ]);
  });
});
