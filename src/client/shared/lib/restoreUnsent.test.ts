import { describe, expect, it } from "vitest";
import { restoreUnsent } from "./restoreUnsent";

describe("restoreUnsent", () => {
  it("puts unsent text back into an empty box", () => {
    expect(restoreUnsent("", "보내려던 글")).toBe("보내려던 글");
    expect(restoreUnsent("  ", "보내려던 글")).toBe("보내려던 글");
  });

  it("keeps what was written meanwhile after the unsent text", () => {
    expect(restoreUnsent("새 글", "보내려던 글")).toBe("보내려던 글\n새 글");
  });
});
