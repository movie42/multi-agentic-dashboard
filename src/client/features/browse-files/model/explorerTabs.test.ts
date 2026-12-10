import { beforeEach, describe, expect, it } from "vitest";
import { hasDirtyTabUnder, useExplorerTabs } from "./explorerTabs";

const state = () => useExplorerTabs.getState();

beforeEach(() => useExplorerTabs.setState({ tabs: [], active: null }));

describe("explorer tabs", () => {
  it("reuses the preview tab for the next single click and pins on a double click", () => {
    state().open({ kind: "file", path: "/r/a.ts" }, { preview: true });
    state().open({ kind: "file", path: "/r/b.ts" }, { preview: true });
    expect(state().tabs.map((tab) => tab.id)).toEqual(["file:/r/b.ts"]);
    state().open({ kind: "file", path: "/r/b.ts" }, { preview: false });
    state().open({ kind: "file", path: "/r/c.ts" }, { preview: true });
    expect(state().tabs.map((tab) => [tab.id, tab.preview])).toEqual([
      ["file:/r/b.ts", false],
      ["file:/r/c.ts", true],
    ]);
    expect(state().active).toBe("file:/r/c.ts");
  });

  it("keeps a file tab and a diff tab of the same file apart", () => {
    state().open({ kind: "file", path: "/r/a.ts" }, { preview: false });
    state().open({ kind: "diff", path: "/r/a.ts" }, { preview: false });
    expect(state().tabs.map((tab) => tab.id)).toEqual(["file:/r/a.ts", "diff:/r/a.ts"]);
  });

  it("pins a preview tab once it has unsaved edits, so the next click does not throw them away", () => {
    state().open({ kind: "file", path: "/r/a.ts" }, { preview: true });
    state().setDirty("file:/r/a.ts", true);
    state().open({ kind: "file", path: "/r/b.ts" }, { preview: true });
    expect(state().tabs.map((tab) => [tab.id, tab.dirty])).toEqual([
      ["file:/r/a.ts", true],
      ["file:/r/b.ts", false],
    ]);
  });

  it("activates the neighbour when the active tab closes", () => {
    state().open({ kind: "file", path: "/r/a.ts" }, { preview: false });
    state().open({ kind: "file", path: "/r/b.ts" }, { preview: false });
    state().open({ kind: "file", path: "/r/c.ts" }, { preview: false });
    state().activate("file:/r/b.ts");
    state().close("file:/r/b.ts");
    expect(state().active).toBe("file:/r/c.ts");
    state().close("file:/r/c.ts");
    expect(state().active).toBe("file:/r/a.ts");
  });

  it("follows a rename and drops tabs under a removed folder", () => {
    state().open({ kind: "file", path: "/r/src/a.ts" }, { preview: false });
    state().open({ kind: "file", path: "/r/lib/b.ts" }, { preview: false });
    state().renamed("/r/src", "/r/app");
    expect(state().tabs.map((tab) => tab.id)).toEqual(["file:/r/app/a.ts", "file:/r/lib/b.ts"]);
    state().removed("/r/lib");
    expect(state().tabs.map((tab) => tab.id)).toEqual(["file:/r/app/a.ts"]);
  });

  it("tells whether a path to rename holds a tab with unsaved edits", () => {
    state().open({ kind: "file", path: "/r/src/a.ts" }, { preview: false });
    state().open({ kind: "file", path: "/r/lib/b.ts" }, { preview: false });
    state().setDirty("file:/r/src/a.ts", true);
    expect(hasDirtyTabUnder(state().tabs, "/r/src")).toBe(true);
    expect(hasDirtyTabUnder(state().tabs, "/r/src/a.ts")).toBe(true);
    expect(hasDirtyTabUnder(state().tabs, "/r/lib")).toBe(false);
    expect(hasDirtyTabUnder(state().tabs, "/r/sr")).toBe(false);
  });
});
