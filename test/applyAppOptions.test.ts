import { describe, expect, it } from "vitest";
import { mainCheckoutProblem, parseApplyArgs } from "../scripts/applyAppOptions.mjs";

describe("parseApplyArgs", () => {
  it("keeps the in-app button's plain run as it is", () => {
    expect(parseApplyArgs([])).toEqual({ fromMain: false, restartDaemon: false });
  });

  it("reads the redeploy flags", () => {
    expect(parseApplyArgs(["--from-main", "--restart-daemon"])).toEqual({ fromMain: true, restartDaemon: true });
  });
});

describe("mainCheckoutProblem", () => {
  it("refuses a checkout that is not on main", () => {
    expect(mainCheckoutProblem({ branch: "fix/canvas-sia-flow", changedFiles: [] })).toContain("fix/canvas-sia-flow");
  });

  it("refuses a main checkout with uncommitted changes", () => {
    expect(mainCheckoutProblem({ branch: "main", changedFiles: ["src/a.ts"] })).toContain("src/a.ts");
  });

  it("accepts a clean main checkout", () => {
    expect(mainCheckoutProblem({ branch: "main", changedFiles: [] })).toBeNull();
  });
});
