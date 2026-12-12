import { describe, expect, it } from "vitest";
import type { HunkRef, IntentGroup } from "@/common/intentDiff/types";
import { sampleResult } from "./sampleResult.testdata";
import { chipFiles, featureSections, planSections } from "./sideLists";

describe("planSections", () => {
  it("lists each plan item's files under its phase, then the buckets", () => {
    expect(planSections(sampleResult())).toEqual([
      {
        title: "Phase 1 · 데이터",
        groups: [
          { key: "item:P1-1", label: "P1-1", title: "목록 계산", files: ["src/a.ts"] },
          { key: "item:P1-2", label: "P1-2", title: "빈 항목", files: [] },
        ],
      },
      {
        title: null,
        groups: [
          { key: "bucket:unplanned", label: null, title: "계획 밖 변경", files: ["src/b.ts"] },
          { key: "bucket:mechanical", label: null, title: "기계적 변경", files: ["yarn.lock"] },
          { key: "bucket:unknown", label: null, title: "의도 미상", files: ["src/c.ts"] },
        ],
      },
    ]);
  });

  it("lists files by session request when there is no plan, then the mechanical and unknown buckets", () => {
    const intent: IntentGroup = { id: "g1", title: "g1", source: "todo", notes: [], sessionId: "s", startedAt: 0, hunks: [{ hunkId: "src/a.ts#0", precision: "exact" } satisfies HunkRef], outsidePlanFiles: [] };
    const result = { ...sampleResult(), plan: null, groups: [intent] };
    expect(planSections(result)).toEqual([
      { title: "세션 요청", groups: [{ key: "group:g1", label: null, title: "g1", files: ["src/a.ts"] }] },
      {
        title: null,
        groups: [
          { key: "bucket:mechanical", label: null, title: "기계적 변경", files: ["yarn.lock"] },
          { key: "bucket:unknown", label: null, title: "의도 미상", files: ["src/c.ts"] },
        ],
      },
    ]);
  });
});

describe("featureSections", () => {
  it("lists each feature cluster's files, then the files with no import link", () => {
    expect(featureSections(sampleResult())).toEqual([
      {
        title: null,
        groups: [
          { key: "cluster:c1", label: null, title: "목록", files: ["src/a.ts", "src/b.ts"] },
          { key: null, label: null, title: "import 연결 없음", files: ["src/d.ts"] },
        ],
      },
    ]);
  });
});

describe("chipFiles", () => {
  it("names the files behind each stat chip", () => {
    const result = sampleResult();
    expect(chipFiles(result, "hunks")).toEqual(["src/a.ts", "src/b.ts", "src/c.ts", "yarn.lock", "src/d.ts"]);
    expect(chipFiles(result, "exact")).toEqual(["src/a.ts", "src/b.ts"]);
    expect(chipFiles(result, "file")).toEqual(["src/a.ts"]);
    expect(chipFiles(result, "none")).toEqual(["src/c.ts"]);
    expect(chipFiles(result, "mechanical")).toEqual(["yarn.lock"]);
  });
});
