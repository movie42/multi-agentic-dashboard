import { describe, expect, it } from "vitest";
import { projectFoldersOf } from "./projectWorktrees.ts";

describe("projectFoldersOf", () => {
  it("reads the absolute project folders from the dashboard's projects.json and skips broken entries", () => {
    const saved = { projects: [{ path: "/code/shop", name: "shop" }, { path: "relative" }, { name: "no path" }, null, { path: "/code/skills" }] };
    expect(projectFoldersOf(saved)).toEqual(["/code/shop", "/code/skills"]);
  });

  it("reads nothing from a file that is missing or not projects.json", () => {
    expect(projectFoldersOf(null)).toEqual([]);
    expect(projectFoldersOf({ projects: "x" })).toEqual([]);
  });
});
