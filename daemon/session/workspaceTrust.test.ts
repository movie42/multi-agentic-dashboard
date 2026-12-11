import { chmod, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { claudeConfigFile, trustFolder } from "./workspaceTrust.ts";

async function configWith(body: string): Promise<string> {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "trust-")), ".claude.json");
  await writeFile(file, body);
  await chmod(file, 0o600);
  return file;
}

async function projectsOf(file: string): Promise<Record<string, Record<string, unknown>>> {
  const body: { projects: Record<string, Record<string, unknown>> } = JSON.parse(await readFile(file, "utf8"));
  return body.projects;
}

describe("trustFolder", () => {
  it("records the folder as trusted and keeps every other key and project field", async () => {
    const file = await configWith(
      JSON.stringify({ numStartups: 3, projects: { "/p/app": { hasTrustDialogAccepted: true }, "/data/bots": { allowedTools: ["Read"], hasTrustDialogAccepted: false } } }),
    );
    expect(await trustFolder(file, "/data/bots")).toBe("trusted");
    const body = JSON.parse(await readFile(file, "utf8"));
    expect(body.numStartups).toBe(3);
    expect(body.projects["/p/app"]).toEqual({ hasTrustDialogAccepted: true });
    expect(body.projects["/data/bots"]).toEqual({ allowedTools: ["Read"], hasTrustDialogAccepted: true });
  });

  it("adds a projects map when the config has none", async () => {
    const file = await configWith(JSON.stringify({ numStartups: 1 }));
    expect(await trustFolder(file, "/data/bots")).toBe("trusted");
    expect((await projectsOf(file))["/data/bots"]).toEqual({ hasTrustDialogAccepted: true });
  });

  it("leaves the file byte for byte as it was when the folder is already trusted", async () => {
    const body = '{"projects":{"/data/bots":{"hasTrustDialogAccepted":true}},  "odd":1}';
    const file = await configWith(body);
    expect(await trustFolder(file, "/data/bots")).toBe("already");
    expect(await readFile(file, "utf8")).toBe(body);
  });

  it("keeps the file private to its owner after writing", async () => {
    const file = await configWith(JSON.stringify({ projects: {} }));
    await trustFolder(file, "/data/bots");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("does not create a config Claude Code has not written yet", async () => {
    const file = path.join(await mkdtemp(path.join(tmpdir(), "trust-")), ".claude.json");
    expect(await trustFolder(file, "/data/bots")).toBe("no-config");
    await expect(stat(file)).rejects.toThrow();
  });

  it("leaves a config it cannot parse untouched", async () => {
    const file = await configWith('{"projects": {');
    expect(await trustFolder(file, "/data/bots")).toBe("unreadable");
    expect(await readFile(file, "utf8")).toBe('{"projects": {');
  });
});

describe("claudeConfigFile", () => {
  it("is .claude.json in the home folder by default and in CLAUDE_CONFIG_DIR when that is set", () => {
    expect(claudeConfigFile({}, "/Users/me")).toBe("/Users/me/.claude.json");
    expect(claudeConfigFile({ CLAUDE_CONFIG_DIR: "/cfg" }, "/Users/me")).toBe("/cfg/.claude.json");
  });
});
