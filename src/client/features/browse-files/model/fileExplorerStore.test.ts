import { beforeEach, describe, expect, it } from "vitest";
import { useFileExplorerStore } from "./fileExplorerStore";

describe("fileExplorerStore", () => {
  beforeEach(() => useFileExplorerStore.setState({ expanded: {} }));

  it("keeps expanded folders per worktree", () => {
    const { toggleDir } = useFileExplorerStore.getState();
    toggleDir("/w/a", "/w/a/src");
    toggleDir("/w/b", "/w/b/docs");
    expect(useFileExplorerStore.getState().expanded).toEqual({ "/w/a": ["/w/a/src"], "/w/b": ["/w/b/docs"] });
    toggleDir("/w/b", "/w/b/docs");
    expect(useFileExplorerStore.getState().expanded["/w/b"]).toEqual([]);
  });

  it("reveals a file by expanding every folder above it", () => {
    useFileExplorerStore.getState().reveal("/w/a", "/w/a/src/client/x.ts");
    expect(useFileExplorerStore.getState().expanded["/w/a"]).toEqual(["/w/a/src", "/w/a/src/client"]);
  });

  it("collapses every folder of one worktree", () => {
    const { reveal, collapseAll } = useFileExplorerStore.getState();
    reveal("/w/a", "/w/a/src/client/x.ts");
    reveal("/w/b", "/w/b/lib/y.ts");
    collapseAll("/w/a");
    expect(useFileExplorerStore.getState().expanded).toEqual({ "/w/a": [], "/w/b": ["/w/b/lib"] });
  });
});
