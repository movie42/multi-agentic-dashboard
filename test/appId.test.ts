import { describe, expect, it } from "vitest";
import { APP_ID, isOurApp } from "../desktop/appId.mjs";

describe("isOurApp", () => {
  it("answers as sia", () => {
    expect(APP_ID).toBe("sia");
  });

  it("knows its own server under the new and the old name, and nothing else", () => {
    expect(isOurApp("sia")).toBe(true);
    expect(isOurApp("agent-control")).toBe(true);
    expect(isOurApp("other-dev-server")).toBe(false);
    expect(isOurApp(undefined)).toBe(false);
  });
});
