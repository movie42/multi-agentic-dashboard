export interface DirEntry {
  name: string;
  /** Absolute path. */
  path: string;
  kind: "dir" | "file" | "symlink";
}

export type DirListResponse =
  | { ok: true; path: string; mtimeMs: number; entries: DirEntry[] }
  | { ok: false; error: string };

export type FileContent =
  | { kind: "text"; source: string; lines: string[]; language: string | null }
  | { kind: "markdown"; source: string; lines: string[] }
  | { kind: "image" }
  | { kind: "binary" }
  | { kind: "too-large"; maxBytes: number };

export type FileReadResponse =
  | { ok: true; path: string; size: number; mtimeMs: number; content: FileContent }
  | { ok: false; error: string };

export interface FileStat {
  path: string;
  mtimeMs: number;
}

export type FileStatResponse = { ok: true; stat: FileStat } | { ok: false; error: string };

export type FileSearchResponse =
  | {
      ok: true;
      root: string;
      /** Paths relative to `root`. */
      files: string[];
      /** True when the walk stopped at the file cap. */
      truncated: boolean;
    }
  | { ok: false; error: string };

export interface ContentMatch {
  line: number;
  text: string;
}

/** Matches of a content search in one file; `path` is relative to the worktree root. */
export interface ContentMatchFile {
  path: string;
  matches: ContentMatch[];
}

export type ContentSearchResponse =
  | { ok: true; root: string; files: ContentMatchFile[]; truncated: boolean }
  | { ok: false; error: string };

export type FileSaveResponse = { ok: true; mtimeMs: number } | { ok: false; error: string; conflict?: boolean; mtimeMs?: number };

export type FileOperation =
  | { op: "create-file"; path: string }
  | { op: "create-dir"; path: string }
  | { op: "rename"; from: string; to: string }
  | { op: "remove"; path: string };

export type FileOperationResponse = { ok: true } | { ok: false; error: string };
