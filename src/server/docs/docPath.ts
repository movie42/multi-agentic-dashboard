import path from "node:path";

/** What a page may load, by extension; anything else is not served. */
export const PAGE_CONTENT_TYPES: Readonly<Record<string, string | undefined>> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

export type DocPathResult =
  | { ok: true; file: string; contentType: string }
  | { ok: false; reason: "type" | "outside" };

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function isUnderDocsFolder(file: string, home: string): boolean {
  if (!isInside(file, home)) return false;
  return path.relative(home, file).split(path.sep).slice(0, -1).includes("docs");
}

interface ResolveDocPathOptions {
  /** Given: a `docs/` folder anywhere in here is served too, for pages a session wrote outside its worktree. */
  home?: string;
}

/**
 * Only files under a known worktree's `docs/` folder, or a `docs/` folder inside the home folder, are
 * served, judged on the real path so a symlink inside `docs/` cannot reach outside it.
 */
export async function resolveDocPath(
  requested: string,
  roots: readonly string[],
  realpath: (target: string) => Promise<string>,
  { home }: ResolveDocPathOptions = {},
): Promise<DocPathResult> {
  const contentType = PAGE_CONTENT_TYPES[path.extname(requested).toLowerCase()];
  if (!contentType) return { ok: false, reason: "type" };
  const file = await realpath(path.resolve("/", requested));
  for (const root of roots) {
    const docs = path.join(await realpath(root).catch(() => root), "docs");
    if (isInside(file, docs)) return { ok: true, file, contentType };
  }
  if (home && isUnderDocsFolder(file, await realpath(home).catch(() => home))) return { ok: true, file, contentType };
  return { ok: false, reason: "outside" };
}
