import { describe, expect, it } from "vitest";
import type { PanelAttachment } from "./panelAttachment";
import { attach, claimLaunches, closeTab, detach, firstTabs, openTab, restoreTabs, saveTabs, setTabTarget, setTarget, type PanelTabs } from "./panelTabs";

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

  it("links each launching tab to its own new session, never one another tab holds", () => {
    const launching = (prompt: string) => ({ kind: "launching" as const, baseline: ["old"], prompt });
    const tabs: PanelTabs = {
      tabs: [
        { id: "a", target: launching("정리해 줘"), attachments: [] },
        { id: "b", target: launching("정리해 줘"), attachments: [] },
        { id: "c", target: { kind: "session", agentId: "taken" }, attachments: [] },
      ],
      activeId: "a",
    };
    const sessions = [
      { id: "old", prompt: "정리해 줘" },
      { id: "taken", prompt: "정리해 줘" },
      { id: "first", prompt: "정리해  줘" },
      { id: "second", prompt: "정리해 줘" },
    ];
    expect(claimLaunches(tabs, sessions).tabs.map((tab) => tab.target)).toEqual([
      { kind: "session", agentId: "first" },
      { kind: "session", agentId: "second" },
      { kind: "session", agentId: "taken" },
    ]);
  });

  it("keeps a launching tab waiting until its session shows up, across a reload", () => {
    const tabs = setTabTarget(twoTabs(), "a", { kind: "launching", baseline: [], prompt: "정리해 줘" });
    const restored = restoreTabs(saveTabs(tabs), "fresh");
    expect(restored.tabs[0]?.target).toEqual({ kind: "launching", baseline: [], prompt: "정리해 줘" });
    expect(claimLaunches(restored, [{ id: "x", prompt: "다른 일" }])).toEqual(restored);
  });

  it("starts with one fresh tab when nothing readable was saved", () => {
    expect(restoreTabs("{oops", "fresh")).toEqual(firstTabs("fresh"));
    expect(restoreTabs(null, "fresh")).toEqual(firstTabs("fresh"));
  });
});
