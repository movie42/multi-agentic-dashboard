import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JiraIssueInfo } from "@/common/workflow/types";
import { worktreeSummary } from "../../../../../test/fixtures";
import { ClusterFrame } from "./Frames";

function renderFrame(name: string, jira: JiraIssueInfo) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <svg>
        <ClusterFrame
          id="cluster"
          rect={{ x: 0, y: 0, w: 800, h: 400 }}
          worktree={worktreeSummary({ name, jira })}
          steps={null}
          roundDoc={null}
          sessions={1}
          empty={false}
          onOpen={vi.fn()}
          onOpenDoc={vi.fn()}
        />
      </svg>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
});

describe("ClusterFrame Jira status", () => {
  it("shows a Jira chip with the issue key and status, even when the worktree is named after the issue", () => {
    renderFrame("COMP-798", { kind: "found", key: "COMP-798", url: null, status: "[DEV] 개발 완료" });
    const chip = screen.getByTestId("frame-jira");
    expect(chip.textContent).toBe("JiraCOMP-798 · [DEV] 개발 완료");
  });

  it("says the lookup failed when Jira gave no status", () => {
    renderFrame("COMP-798", { kind: "unknown", key: "COMP-798", url: null });
    expect(screen.getByTestId("frame-jira").textContent).toBe("JiraCOMP-798 · 조회 실패");
  });

  it("shows nothing about Jira for a branch without an issue key", () => {
    renderFrame("main", { kind: "not-applicable" });
    expect(screen.queryByTestId("frame-jira")).toBeNull();
  });
});
