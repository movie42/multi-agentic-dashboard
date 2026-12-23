import { describe, expect, it } from "vitest";
import { reposNamed } from "./findPlaces";

describe("reposNamed", () => {
  const repos = ["shop", "shop-admin", "blog"];

  it("takes the project typed in full alone, or every project whose name holds what was typed", () => {
    expect(reposNamed(repos, "Shop")).toEqual(["shop"]);
    expect(reposNamed(repos, "sho")).toEqual(["shop", "shop-admin"]);
  });

  it("is empty when no project is named so, or nothing was typed", () => {
    expect(reposNamed(repos, "결제")).toEqual([]);
    expect(reposNamed(repos, "  ")).toEqual([]);
  });
});
