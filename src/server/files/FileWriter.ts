import "server-only";
import { lstat, mkdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { isMissingPath } from "@/server/shared/ports";

export type WriteError = { ok: false; status: 400 | 403 | 404 | 409 };
export type WriteResult = { ok: true } | WriteError;

interface FileWriterOptions {
  worktreePaths: (options?: { fresh?: boolean }) => Promise<string[]>;
}

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch (error) {
    if (isMissingPath(error)) return false;
    throw error;
  }
}

/** The deepest existing ancestor of `target`, symlinks resolved, so a link cannot carry a write out of the worktree. */
async function realAncestor(target: string): Promise<string> {
  // eslint-disable-next-line no-restricted-syntax -- walks up until an existing folder
  let current = target;
  for (;;) {
    try {
      return await realpath(current);
    } catch (error) {
      if (!isMissingPath(error)) throw error;
      const parent = path.dirname(current);
      if (parent === current) return current;
      current = parent;
    }
  }
}

/** Writes files the person edits in the explorer window. Unlike reading, every write stays inside a known worktree. */
export class FileWriter {
  constructor(private readonly options: FileWriterOptions) {}

  async save(file: string, content: string, openedMtimeMs: number | null): Promise<{ ok: true; mtimeMs: number } | (WriteError & { mtimeMs?: number })> {
    const target = await this.inside(file);
    if (!target) return { ok: false, status: 403 };
    if (openedMtimeMs !== null && (await exists(target))) {
      const current = (await stat(target)).mtimeMs;
      if (current !== openedMtimeMs) return { ok: false, status: 409, mtimeMs: current };
    }
    await writeFile(target, content, "utf8");
    return { ok: true, mtimeMs: (await stat(target)).mtimeMs };
  }

  async createFile(file: string): Promise<WriteResult> {
    const target = await this.inside(file);
    if (!target) return { ok: false, status: 403 };
    if (await exists(target)) return { ok: false, status: 409 };
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, "", { flag: "wx" });
    return { ok: true };
  }

  async createDir(dir: string): Promise<WriteResult> {
    const target = await this.inside(dir);
    if (!target) return { ok: false, status: 403 };
    if (await exists(target)) return { ok: false, status: 409 };
    await mkdir(target, { recursive: true });
    return { ok: true };
  }

  async rename(from: string, to: string): Promise<WriteResult> {
    const source = await this.inside(from);
    const target = await this.inside(to);
    if (!source || !target) return { ok: false, status: 403 };
    if (!(await exists(source))) return { ok: false, status: 404 };
    if (await exists(target)) return { ok: false, status: 409 };
    await mkdir(path.dirname(target), { recursive: true });
    await rename(source, target);
    return { ok: true };
  }

  async remove(targetPath: string): Promise<WriteResult> {
    const target = await this.inside(targetPath);
    if (!target) return { ok: false, status: 403 };
    if (!(await exists(target))) return { ok: false, status: 404 };
    await rm(target, { recursive: true, force: true });
    return { ok: true };
  }

  /** The normalized path when it lies strictly below a worktree root, else null. The root itself is never a target. */
  private async inside(requested: string): Promise<string | null> {
    if (!path.isAbsolute(requested)) return null;
    const target = path.resolve(requested);
    const real = await realAncestor(target);
    // The worktree's own .git entry (a gitdir pointer in a linked worktree) is never a target.
    const below = (roots: string[]) =>
      roots.some(
        (root) =>
          target.startsWith(root + path.sep) &&
          (real === root || real.startsWith(root + path.sep)) &&
          target.slice(root.length + 1).split(path.sep)[0] !== ".git",
      );
    if (below(await this.options.worktreePaths())) return target;
    return below(await this.options.worktreePaths({ fresh: true })) ? target : null;
  }
}
