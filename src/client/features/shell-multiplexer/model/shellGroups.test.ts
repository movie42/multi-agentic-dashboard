import { describe, expect, it } from "vitest";
import { sessionIdsOf } from "@/client/entities/runner";
import { addTab, closeIn, groupWith, hiddenIdsOf, keepLive, leadOf, selectTab, splitIn, stepTab, type ShellGroup } from "./shellGroups";

const membersOf = (group: ShellGroup) => group.tabs.flatMap((tab) => sessionIdsOf(tab.tree));

describe("shell groups", () => {
  it("opens a new tab next to a lone shell and selects it", () => {
    const groups = addTab([], "a", "b");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.tabs).toHaveLength(2);
    expect(groups[0]?.active).toBe(1);
    expect(leadOf(groups[0]!)).toBe("a");
  });

  it("splits the active tab of the shell's group", () => {
    const groups = splitIn(addTab([], "a", "b"), "b", "c", "row");
    expect(groups[0]?.tabs[1]?.focusId).toBe("c");
    expect(membersOf(groups[0]!)).toEqual(["a", "b", "c"]);
  });

  it("closes a tab with its last pane and selects its neighbour", () => {
    const groups = closeIn(addTab(addTab([], "a", "b"), "a", "c"), "c");
    expect(groups[0]?.tabs).toHaveLength(2);
    expect(groups[0]?.active).toBe(1);
  });

  it("drops a group left with one shell in one pane", () => {
    expect(closeIn(addTab([], "a", "b"), "b")).toEqual([]);
    expect(closeIn(splitIn([], "a", "b", "column"), "a")).toEqual([]);
  });

  it("keeps one shell per group visible on the canvas", () => {
    const groups = splitIn(addTab([], "a", "b"), "b", "c", "row");
    expect([...hiddenIdsOf(groups)].sort()).toEqual(["b", "c"]);
  });

  it("hands the lead to the next shell when the lead exits", () => {
    const groups = keepLive(splitIn(addTab([], "a", "b"), "b", "c", "row"), new Set(["b", "c"]));
    expect(leadOf(groups[0]!)).toBe("b");
    expect([...hiddenIdsOf(groups)]).toEqual(["c"]);
  });

  it("selects and steps tabs with wrap-around", () => {
    const groups = addTab(addTab([], "a", "b"), "a", "c");
    expect(selectTab(groups, "a", 0)[0]?.active).toBe(0);
    expect(stepTab(groups, "b", 1)[0]?.active).toBe(0);
    expect(stepTab(selectTab(groups, "a", 0), "a", -1)[0]?.active).toBe(2);
  });

  it("finds the group of any member", () => {
    const groups = addTab([], "a", "b");
    expect(groupWith(groups, "b")).toBe(groups[0]);
    expect(groupWith(groups, "z")).toBeNull();
  });
});
