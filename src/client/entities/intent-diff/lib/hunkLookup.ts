"use client";

import { createContext } from "react";
import type { FeatureFile, FileDiff, Hunk, IntentDiffResult } from "@/common/intentDiff/types";

export interface HunkEntry {
  file: FileDiff;
  hunk: Hunk;
  /** The file's place in the import graph of changed files. */
  node: FeatureFile | null;
}

export const HunkLookup = createContext<Map<string, HunkEntry>>(new Map());

export function hunkLookupOf(result: IntentDiffResult): Map<string, HunkEntry> {
  return new Map(result.files.flatMap((file) => file.hunks.map((hunk) => [hunk.id, { file, hunk, node: result.featureMap.files[file.file] ?? null }] as const)));
}
