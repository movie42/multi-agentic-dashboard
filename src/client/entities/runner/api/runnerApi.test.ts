import { describe, expect, it, vi } from "vitest";
import { launchShell } from "./runnerApi";

describe("launchShell", () => {
  it("asks the daemon for a shell in the given folder", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: true, session: { id: "s1" } }));
    await expect(launchShell("~")).resolves.toMatchObject({ id: "s1" });
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({ cwd: "~", kind: "shell" });
  });
});
