import { afterEach, describe, expect, it, vi } from "vitest";
import { appEnv } from "./env";

describe("appEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("reads the SIA_ variable first", () => {
    vi.stubEnv("SIA_DATA_DIR", "/new");
    vi.stubEnv("AGENT_CONTROL_DATA_DIR", "/old");
    expect(appEnv("DATA_DIR")).toBe("/new");
  });

  it("falls back to the variable named before the app became sia", () => {
    vi.stubEnv("SIA_DATA_DIR", undefined);
    vi.stubEnv("AGENT_CONTROL_DATA_DIR", "/old");
    expect(appEnv("DATA_DIR")).toBe("/old");
  });

  it("is undefined when neither is set", () => {
    vi.stubEnv("SIA_DATA_DIR", undefined);
    vi.stubEnv("AGENT_CONTROL_DATA_DIR", undefined);
    expect(appEnv("DATA_DIR")).toBeUndefined();
  });
});
