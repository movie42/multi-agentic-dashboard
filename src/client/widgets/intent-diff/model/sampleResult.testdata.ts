import type { FileDiff, HunkRef, IntentDiffResult, IntentGroup } from "@/common/intentDiff/types";

function fileDiff(file: string, hunks: number): FileDiff {
  return {
    file,
    oldFile: null,
    change: "modified",
    binary: false,
    hunks: Array.from({ length: hunks }, (_, index) => ({ id: `${file}#${index}`, file, header: "", oldStart: 1, newStart: 1, lines: [] })),
  };
}

function group(id: string, hunks: HunkRef[]): IntentGroup {
  return { id, title: id, source: "todo", notes: [], sessionId: "s", startedAt: 0, hunks, outsidePlanFiles: [] };
}

export function sampleResult(): IntentDiffResult {
  return {
    range: { worktreePath: "/r", branch: "main", base: "b", baseLabel: "HEAD", head: null, since: 0, until: null },
    sessionCount: 1,
    snapshotCount: 1,
    archivedCount: 0,
    files: [fileDiff("src/a.ts", 2), fileDiff("src/b.ts", 1), fileDiff("src/c.ts", 1), fileDiff("yarn.lock", 1), fileDiff("src/d.ts", 1)],
    plan: {
      taskKey: "t",
      title: "계획",
      phases: [
        {
          id: "P1",
          title: "Phase 1 · 데이터",
          items: [
            {
              id: "P1-1",
              title: "목록 계산",
              done: true,
              files: [],
              completedAt: null,
              groups: [group("g1", [{ hunkId: "src/a.ts#0", precision: "exact" }, { hunkId: "src/a.ts#1", precision: "file" }])],
            },
            { id: "P1-2", title: "빈 항목", done: false, files: [], completedAt: null, groups: [] },
          ],
        },
      ],
    },
    groups: [],
    unplanned: [group("u1", [{ hunkId: "src/b.ts#0", precision: "exact" }])],
    missing: [],
    mechanical: [{ file: "yarn.lock", hunkId: "yarn.lock#0", reason: "lockfile" }],
    unknown: [{ hunkId: "src/c.ts#0", precision: "none" }],
    featureMap: {
      files: {},
      clusters: [{ id: "c1", title: "목록", entries: ["src/a.ts"], files: ["src/a.ts", "src/b.ts"], phases: ["P1"] }],
      loose: ["src/d.ts"],
    },
    flow: { symbols: {}, flows: {} },
    stats: { hunks: 6, exact: 2, file: 1, none: 1, mechanical: 1 },
  };
}
