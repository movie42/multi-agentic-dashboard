import { describe, expect, it } from "vitest";
import type { PanelAttachment } from "./panelAttachment";
import { attach, closeTab, detach, firstTabs, openTab, restoreTabs, saveTabs, setTarget, type PanelTabs } from "./panelTabs";

const commit = (sha: string): PanelAttachment => ({ kind: "commit", sha, subject: sha, refs: [] });

function twoTabs(): PanelTabs {
  return openTab(firstTabs("a"), "b");
}

describe("panel tabs", () => {
  it("opens a new tab next to the current one and makes it current", () => {
    const tabs = twoTabs();
    expect(tabs.tabs.map((tab) => tab.id)).toEqual(["a", "b"]);
    expect(tabs.activeId).toBe("b");
    expect(tabs.tabs[1]?.target).toEqual({ kind: "ask", threadId: null });
  });

  it("makes the neighbour current when the current tab closes", () => {
    const tabs = closeTab(twoTabs(), "b", "c");
    expect(tabs.tabs.map((tab) => tab.id)).toEqual(["a"]);
    expect(tabs.activeId).toBe("a");
  });

  it("leaves one fresh tab when the last one closes", () => {
    const tabs = closeTab(firstTabs("a"), "a", "c");
    expect(tabs.tabs.map((tab) => tab.id)).toEqual(["c"]);
    expect(tabs.activeId).toBe("c");
  });

  it("attaches only to the current tab, one per key", () => {
    const tabs = attach(attach(twoTabs(), commit("s1")), commit("s1"));
    expect(tabs.tabs[0]?.attachments).toEqual([]);
    expect(tabs.tabs[1]?.attachments).toEqual([commit("s1")]);
    expect(detach(tabs, "commit:s1").tabs[1]?.attachments).toEqual([]);
  });

  it("changes the target of the current tab only", () => {
    const tabs = setTarget(twoTabs(), { kind: "session", agentId: "agent-1" });
    expect(tabs.tabs[0]?.target).toEqual({ kind: "ask", threadId: null });
    expect(tabs.tabs[1]?.target).toEqual({ kind: "session", agentId: "agent-1" });
  });

  it("restores the tabs and their targets after a reload, without attachments", () => {
    const saved = saveTabs(attach(setTarget(twoTabs(), { kind: "ask", threadId: "t1" }), commit("s1")));
    const restored = restoreTabs(saved, "fresh");
    expect(restored.activeId).toBe("b");
    expect(restored.tabs[1]?.target).toEqual({ kind: "ask", threadId: "t1" });
    expect(restored.tabs[1]?.attachments).toEqual([]);
  });

  it("starts with one fresh tab when nothing readable was saved", () => {
    expect(restoreTabs("{oops", "fresh")).toEqual(firstTabs("fresh"));
    expect(restoreTabs(null, "fresh")).toEqual(firstTabs("fresh"));
  });
});
