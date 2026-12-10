import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { AppSettings } from "./AppSettings";

describe("AppSettings", () => {
  it("has no default Jira site until one is saved, then keeps it in settings.json", async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), "agent-control-settings-")), "settings.json");
    const settings = new AppSettings(file, vi.fn());
    expect(await settings.read()).toEqual({ jira: { site: null } });
    await settings.setJiraSite("https://abc.atlassian.net");
    expect(await new AppSettings(file, vi.fn()).read()).toEqual({ jira: { site: "https://abc.atlassian.net" } });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ jira: { site: "https://abc.atlassian.net" } });
    await settings.setJiraSite(null);
    expect(await settings.read()).toEqual({ jira: { site: null } });
  });
});
