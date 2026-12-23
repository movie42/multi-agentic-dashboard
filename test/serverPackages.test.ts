import { mkdtempSync, mkdirSync, existsSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { copyPackage } from "../scripts/serverPackages.mjs";

const made: string[] = [];
function folder() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "server-packages-"));
  made.push(dir);
  return dir;
}
function install(root: string, at: string, dependencies: Record<string, string> = {}) {
  const dir = path.join(root, "node_modules", at);
  mkdirSync(path.join(dir, "dist"), { recursive: true });
  writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: at, dependencies }));
  writeFileSync(path.join(dir, "dist", "index.js"), "");
}
afterEach(() => made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

it("copies a package with everything it needs, keeping a version nested for it", () => {
  const root = folder();
  const target = folder();
  install(root, "tool", { left: "1", nested: "2" });
  install(root, "left", { right: "1" });
  install(root, "right", { left: "1" });
  install(root, "nested");
  install(root, "tool/node_modules/nested");
  install(root, "unrelated");
  copyPackage(root, target, "tool");
  const has = (at: string) => existsSync(path.join(target, "node_modules", at, "dist", "index.js"));
  expect([has("tool"), has("left"), has("right"), has("tool/node_modules/nested")]).toEqual([true, true, true, true]);
  expect([has("nested"), has("unrelated")]).toEqual([false, false]);
});

it("says which package is missing", () => {
  const root = folder();
  install(root, "tool", { gone: "1" });
  expect(() => copyPackage(root, folder(), "tool")).toThrow("gone");
});
