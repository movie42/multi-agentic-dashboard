import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(import.meta.dirname, "..", "scripts", "install-skills.mjs");
const dirs: string[] = [];

const run = (target: string, ...args: string[]) => spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...process.env, CLAUDE_SKILLS_DIR: target }, encoding: "utf8" });

describe("install-skills", () => {
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it("installs the pstack skills the roles call for, next to sia's own", () => {
    const target = mkdtempSync(path.join(tmpdir(), "skills-"));
    dirs.push(target);
    expect(run(target).status).toBe(0);
    ["ac-worktree", "poteto-mode", "interrogate", "architect", "how"].forEach((name) => expect(existsSync(path.join(target, name, "SKILL.md"))).toBe(true));
    expect(existsSync(path.join(target, "poteto-mode", "playbooks", "feature.md"))).toBe(true);
  });

  it("removes the pstack skills with --uninstall", () => {
    const target = mkdtempSync(path.join(tmpdir(), "skills-"));
    dirs.push(target);
    run(target);
    expect(run(target, "--uninstall").status).toBe(0);
    expect(existsSync(path.join(target, "poteto-mode"))).toBe(false);
  });
});
