import { describe, expect, it } from "vitest";
import { addDigest } from "./briefing.ts";
import { emptyDay } from "../../src/common/bots/types.ts";

describe("digest", () => {
  it("gathers a project's digest lines through the day", () => {
    const day = addDigest(addDigest(emptyDay("2026-12-01"), "/p/shop", "- 첫 글", 1), "/p/shop", "- 둘째 글", 2);
    expect(day.digests).toEqual([{ project: "/p/shop", markdown: "- 첫 글\n- 둘째 글", at: 2 }]);
  });
});
