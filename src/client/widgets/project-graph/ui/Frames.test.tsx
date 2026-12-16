import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FlowTaskSummary, JiraIssueInfo, PullRequestInfo } from "@/common/workflow/types";
import { flowTask, worktreeSummary } from "../../../../../test/fixtures";
import { ClusterFrame } from "./Frames";

function renderFrame(name: string, jira: JiraIssueInfo, roundDoc: string | null = null, flowTasks: FlowTaskSummary[] = [], onOpenDoc = vi.fn(), onOpen = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <svg>
        <ClusterFrame
          id="cluster"
          rect={{ x: 0, y: 0, w: 800, h: 400 }}
          worktree={worktreeSummary({ name, jira, flowTasks })}
          steps={null}
          roundDoc={roundDoc}
          sessions={1}
          empty={false}
          onOpen={onOpen}
          onOpenDoc={onOpenDoc}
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

  it("keeps the Jira slot with the common empty text for a branch without an issue key", () => {
    renderFrame("main", { kind: "not-applicable" });
    expect(screen.getByTestId("frame-jira").textContent).toBe("Jira 없음");
  });
});

describe("ClusterFrame PR slot", () => {
  function renderWithPullRequest(pullRequest: PullRequestInfo) {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <svg>
          <ClusterFrame
            id="cluster"
            rect={{ x: 0, y: 0, w: 800, h: 400 }}
            worktree={worktreeSummary({ name: "feat-x", pullRequest })}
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
    return screen.getByTestId("frame-pr").textContent;
  }

  it("tells a failed lookup and a running one apart from a branch without a PR", () => {
    expect(renderWithPullRequest({ kind: "unknown" })).toBe("PR 확인 실패");
    cleanup();
    expect(renderWithPullRequest({ kind: "loading" })).toBe("PR 확인 중");
    cleanup();
    expect(renderWithPullRequest({ kind: "none" })).toBe("PR 없음");
  });

  it("shows the PR state next to its number the way GitHub names it", () => {
    const found = (state: "OPEN" | "MERGED" | "CLOSED", isDraft: boolean): PullRequestInfo => ({
      kind: "found",
      number: 32,
      state,
      isDraft,
      url: "https://github.com/a/b/pull/32",
    });
    expect(renderWithPullRequest(found("OPEN", true))).toBe("PR #32 · draft");
    cleanup();
    expect(renderWithPullRequest(found("OPEN", false))).toBe("PR #32 · review");
    cleanup();
    expect(renderWithPullRequest(found("MERGED", false))).toBe("PR #32 · merge");
    cleanup();
    expect(renderWithPullRequest(found("CLOSED", false))).toBe("PR #32 · closed");
  });
});

describe("ClusterFrame header", () => {
  it("keeps every slot on a quiet worktree, each empty one with the common empty text", () => {
    renderFrame("main", { kind: "not-applicable" });
    const info = screen.getByTestId("frame-info");
    expect(["frame-jira", "frame-flow", "frame-pr", "frame-ports"].map((id) => within(info).getByTestId(id).textContent)).toEqual(["Jira 없음", "진행 없음", "PR 없음", "포트 없음"]);
  });

  it("keeps the session and change counts on the first row, even at zero", () => {
    renderFrame("main", { kind: "not-applicable" });
    const title = screen.getByTestId("frame-title");
    expect(within(title).getByText("세션 1")).toBeTruthy();
    expect(within(title).getByText("변경 0")).toBeTruthy();
  });

  it("opens the worktree from the session count", () => {
    const onOpen = vi.fn();
    renderFrame("main", { kind: "not-applicable" }, null, [], vi.fn(), onOpen);
    fireEvent.click(within(screen.getByTestId("frame-title")).getByRole("button", { name: "세션 1" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens the changes side of the explorer window from the change count", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderFrame("main", { kind: "not-applicable" });
    fireEvent.click(within(screen.getByTestId("frame-title")).getByRole("button", { name: "변경 0" }));
    expect(open).toHaveBeenCalledWith(expect.stringContaining("view=changes"), "_blank", "noopener");
    open.mockRestore();
  });

  it("keeps its buttons as icons in place, greying out 문서 열기 while no question waits", () => {
    renderFrame("main", { kind: "not-applicable" });
    const title = screen.getByTestId("frame-title");
    expect((within(title).getByRole("button", { name: "문서 열기" }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(title).getByRole("button", { name: "파일 · 깃" }) as HTMLButtonElement).disabled).toBe(false);
    expect((within(title).getByRole("button", { name: "워크트리 열기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("turns 문서 열기 on while a question round waits", () => {
    renderFrame("main", { kind: "not-applicable" }, "/docs/round.html");
    expect((screen.getByRole("button", { name: "문서 열기" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("opens the linked flow document from 문서 열기 when no question waits", () => {
    const onOpenDoc = vi.fn();
    renderFrame("feat/COMP-605", { kind: "not-applicable" }, null, [flowTask({ pageIndex: "/docs/COMP-605/index.html", grillPage: null })], onOpenDoc);
    const button = screen.getByRole("button", { name: "문서 열기" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onOpenDoc).toHaveBeenCalledWith("/docs/COMP-605/index.html");
  });

  it("offers every linked flow document from 문서 열기 when there are several", () => {
    const onOpenDoc = vi.fn();
    renderFrame("feat/COMP-605", { kind: "not-applicable" }, null, [flowTask({ pageIndex: "/docs/index.html", grillPage: "/docs/02-grill.html" })], onOpenDoc);
    fireEvent.click(screen.getByRole("button", { name: "문서 열기" }));
    fireEvent.click(screen.getByText("질문 라운드"));
    expect(onOpenDoc).toHaveBeenCalledWith("/docs/02-grill.html");
  });
});
