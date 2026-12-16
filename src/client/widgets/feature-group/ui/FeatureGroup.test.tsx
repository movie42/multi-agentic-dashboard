import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FeatureSummary } from "@/common/workflow/types";
import { FeatureGroup } from "./FeatureGroup";

function feature(state: "OPEN" | "MERGED" | "CLOSED", isDraft: boolean): FeatureSummary {
  return {
    id: "F1",
    title: "기능",
    root: null,
    docPath: "/docs/f1.json",
    repo: null,
    pageIndex: null,
    repoPath: null,
    rows: [],
    sharedWaits: [
      {
        item: "공용 훅",
        usedBy: [],
        reason: {
          kind: "pr",
          branch: "feat/shared",
          pullRequest: { kind: "found", number: 12, state, isDraft, url: "https://github.com/a/b/pull/12" },
        },
      },
    ],
  };
}

describe("FeatureGroup shared wait", () => {
  it("says a merged PR was merged instead of in review", () => {
    render(<FeatureGroup feature={feature("MERGED", false)} onAction={vi.fn()}>{null}</FeatureGroup>);
    expect(screen.getByText("공용 작업 대기 · 공용 훅 — feat/shared PR #12 머지됨")).toBeTruthy();
  });

  it("keeps the open and closed wording", () => {
    const { unmount } = render(<FeatureGroup feature={feature("OPEN", false)} onAction={vi.fn()}>{null}</FeatureGroup>);
    expect(screen.getByText("공용 작업 대기 · 공용 훅 — feat/shared PR #12 리뷰 중")).toBeTruthy();
    unmount();
    render(<FeatureGroup feature={feature("CLOSED", false)} onAction={vi.fn()}>{null}</FeatureGroup>);
    expect(screen.getByText("공용 작업 대기 · 공용 훅 — feat/shared PR #12 닫힘")).toBeTruthy();
  });
});
