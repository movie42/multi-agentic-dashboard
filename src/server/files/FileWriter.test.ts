import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileWriter } from "./FileWriter";

let root: string;
let outside: string;
let writer: FileWriter;

beforeEach(async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "file-writer-")));
  root = path.join(base, "repo");
  outside = path.join(base, "outside.txt");
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(path.join(root, "src/a.ts"), "const a = 1;\n");
  await writeFile(outside, "secret\n");
  writer = new FileWriter({ worktreePaths: async () => [root] });
});

afterEach(async () => {
  await rm(path.dirname(root), { recursive: true, force: true });
});

describe("FileWriter.save", () => {
  it("writes when the file still has the mtime the editor opened", async () => {
    const file = path.join(root, "src/a.ts");
    const opened = (await stat(file)).mtimeMs;
    const result = await writer.save(file, "const a = 2;\n", opened);
    expect(result.ok).toBe(true);
    expect(await readFile(file, "utf8")).toBe("const a = 2;\n");
  });

  it("refuses with 409 when the file changed on disk after it was opened", async () => {
    const file = path.join(root, "src/a.ts");
    const opened = (await stat(file)).mtimeMs;
    await writeFile(file, "agent edit\n");
    await utimes(file, new Date(), new Date(Date.now() + 5_000));
    const result = await writer.save(file, "mine\n", opened);
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(await readFile(file, "utf8")).toBe("agent edit\n");
  });

  it("overwrites when no mtime is given (the person chose 덮어쓰기)", async () => {
    const file = path.join(root, "src/a.ts");
    await writer.save(file, "forced\n", null);
    expect(await readFile(file, "utf8")).toBe("forced\n");
  });

  it("refuses a file outside every worktree", async () => {
    expect(await writer.save(outside, "x", null)).toEqual({ ok: false, status: 403 });
    expect(await readFile(outside, "utf8")).toBe("secret\n");
  });
});

describe("FileWriter file operations", () => {
  it("creates a file and a folder, and refuses one that already exists", async () => {
    expect((await writer.createFile(path.join(root, "src/new.ts"))).ok).toBe(true);
    expect(await readFile(path.join(root, "src/new.ts"), "utf8")).toBe("");
    expect((await writer.createDir(path.join(root, "lib/deep"))).ok).toBe(true);
    expect((await stat(path.join(root, "lib/deep"))).isDirectory()).toBe(true);
    expect(await writer.createFile(path.join(root, "src/a.ts"))).toEqual({ ok: false, status: 409 });
  });

  it("renames inside the worktree and refuses a target that exists or lies outside", async () => {
    const from = path.join(root, "src/a.ts");
    expect((await writer.rename(from, path.join(root, "src/b.ts"))).ok).toBe(true);
    expect(await readFile(path.join(root, "src/b.ts"), "utf8")).toBe("const a = 1;\n");
    await writeFile(path.join(root, "src/c.ts"), "c\n");
    expect(await writer.rename(path.join(root, "src/b.ts"), path.join(root, "src/c.ts"))).toEqual({ ok: false, status: 409 });
    expect(await writer.rename(path.join(root, "src/b.ts"), path.join(path.dirname(root), "escaped.ts"))).toEqual({ ok: false, status: 403 });
  });

  it("removes a file or a folder but never the worktree root or anything outside", async () => {
    expect((await writer.remove(path.join(root, "src"))).ok).toBe(true);
    await expect(stat(path.join(root, "src"))).rejects.toThrow();
    expect(await writer.remove(root)).toEqual({ ok: false, status: 403 });
    expect(await writer.remove(outside)).toEqual({ ok: false, status: 403 });
    expect(await writer.remove(path.join(root, "../repo/../outside.txt"))).toEqual({ ok: false, status: 403 });
  });

  it("never removes or renames the worktree's .git entry", async () => {
    await writeFile(path.join(root, ".git"), "gitdir: /elsewhere\n");
    expect(await writer.remove(path.join(root, ".git"))).toEqual({ ok: false, status: 403 });
    expect(await writer.rename(path.join(root, ".git"), path.join(root, "git-backup"))).toEqual({ ok: false, status: 403 });
    expect(await writer.rename(path.join(root, "src/a.ts"), path.join(root, ".git"))).toEqual({ ok: false, status: 403 });
    expect(await readFile(path.join(root, ".git"), "utf8")).toBe("gitdir: /elsewhere\n");
  });
});
