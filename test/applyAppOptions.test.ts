import { describe, expect, it } from "vitest";
import { changedFilesOf, mainCheckoutProblem, parseApplyArgs } from "../scripts/applyAppOptions.mjs";

describe("parseApplyArgs", () => {
  it("keeps the in-app button's plain run as it is", () => {
    expect(parseApplyArgs([])).toEqual({ fromMain: false, restartDaemon: false, relaunchOnly: false });
  });

  it("reads the redeploy flags", () => {
    expect(parseApplyArgs(["--from-main", "--restart-daemon"])).toEqual({ fromMain: true, restartDaemon: true, relaunchOnly: false });
    expect(parseApplyArgs(["--relaunch-only", "--restart-daemon"])).toEqual({ fromMain: false, restartDaemon: true, relaunchOnly: true });
  });
});

describe("mainCheckoutProblem", () => {
  it("refuses a checkout that is not on main", () => {
    expect(mainCheckoutProblem({ branch: "fix/canvas-sia-flow", changedFiles: [] })).toContain("fix/canvas-sia-flow");
  });

  it("refuses a main checkout with uncommitted changes", () => {
    expect(mainCheckoutProblem({ branch: "main", changedFiles: ["src/a.ts"] })).toContain("src/a.ts");
  });

  it("names a detached HEAD", () => {
    expect(mainCheckoutProblem({ branch: "", changedFiles: [] })).toContain("detached HEAD");
  });

  it("accepts a clean main checkout", () => {
    expect(mainCheckoutProblem({ branch: "main", changedFiles: [] })).toBeNull();
  });
});

describe("changedFilesOf", () => {
  it("reads every path of git status --porcelain, the first line's leading space included", () => {
    expect(changedFilesOf(" M src/a.ts\n?? notes.md\n")).toEqual(["src/a.ts", "notes.md"]);
  });
});
