import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { SessionOrchestration } from "@/common/orchestration/types";
import { boardKeys } from "@/client/entities/board";
import { agentCard, worktreeSummary } from "../../../../../test/fixtures";
import { OrchestrationPanel } from "./OrchestrationPanel";

const postAction = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/client/shared/api/actions", () => ({ postAction }));

const sia: SessionOrchestration = {
  conductor: {
    scope: { kind: "app", root: "/conductor", paths: [], projects: ["/repo/web"] },
    knownProjects: [],
    worktreeRequest: null,
    projectRequest: null,
    bot: "sia",
  },
  parentId: null,
  links: [],
};

const conductor: SessionOrchestration = {
  conductor: { scope: { kind: "project", root: "/repo/web", paths: [], projects: ["/repo/web"] }, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null },
  parentId: null,
  links: [],
};

function renderPanel(agents: AgentCard[], orchestration = sia, agentId = "sia-1", worktrees: WorktreeSummary[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(boardKeys.all, { fetchedAt: 0, projects: [], worktrees, agents, features: [] });
  const view = render(
    <QueryClientProvider client={client}>
      <OrchestrationPanel agentId={agentId} terminalHandle="term-sia" worktreePath="/repo/web" orchestration={orchestration} />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

const asking = (path: string): SessionOrchestration => ({
  ...conductor,
  conductor: { ...conductor.conductor!, projectRequest: { id: "p1", path, reason: "API 확인", requestedAt: 1 } },
});

const UNREGISTERED = "대시보드에 없는 프로젝트라 승인하면 새로 등록됩니다";

describe("OrchestrationPanel", () => {
  beforeEach(() => postAction.mockClear());

  it("lists what sia opened, with the workers each of her conductors opened one step in", () => {
    renderPanel([
      agentCard({ id: "sia-1", parentId: null, title: "시아" }),
      agentCard({ id: "c1", parentId: "sia-1", title: "웹 지휘" }),
      agentCard({ id: "w1", parentId: "c1", repo: "web", worktreeName: "COMP-659", title: "보안 패치 확인" }),
      agentCard({ id: "other", parentId: "elsewhere", title: "남의 세션" }),
    ]);

    expect(screen.getByText("지휘하는 세션 1")).toBeTruthy();
    const nested = screen.getByRole("list", { name: "웹 지휘 아래 세션" });
    expect(within(nested).getByText("보안 패치 확인")).toBeTruthy();
    expect(screen.queryByText("남의 세션")).toBeNull();
  });

  it("opens a new session in the conductor's worktree and hands it to the conductor when 추가 is pressed", async () => {
    renderPanel([agentCard({ id: "c1", parentId: null, title: "웹 지휘" })], conductor, "c1");
    await userEvent.click(screen.getByRole("button", { name: "지휘할 세션 추가" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith({ type: "launch-agent", worktreePath: "/repo/web", prompt: "", link: { from: "c1", kind: "delegate" } }));
  });

  it("closes a conducted session from its right-click menu", async () => {
    renderPanel([agentCard({ id: "c1", parentId: null }), agentCard({ id: "w1", parentId: "c1", terminalHandle: "term-w1", title: "보안 패치 확인" })], conductor, "c1");
    fireEvent.contextMenu(screen.getByRole("button", { name: /보안 패치 확인/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "세션 닫기" }));
    await waitFor(() => expect(postAction).toHaveBeenCalledWith({ type: "close-terminal", terminalHandle: "term-w1" }));
  });

  it("offers no 추가 button on sia, whose own folder is no place to work", () => {
    renderPanel([agentCard({ id: "sia-1", parentId: null })]);
    expect(screen.queryByRole("button", { name: "지휘할 세션 추가" })).toBeNull();
  });

  it("says a requested folder that is not a dashboard project gets registered on approval", () => {
    renderPanel([], asking("/repo/api"), "c1", [worktreeSummary({ path: "/repo/web", projectPath: "/repo/web" })]);
    expect(screen.getByText(UNREGISTERED)).toBeTruthy();
  });

  it("says nothing about registering a folder already on the dashboard", () => {
    renderPanel([], asking("/repo/web"), "c1", [worktreeSummary({ path: "/repo/web", projectPath: "/repo/web" })]);
    expect(screen.queryByText(UNREGISTERED)).toBeNull();
  });

  it("refreshes the board after a project request is approved, so a newly registered project shows up", async () => {
    const { client } = renderPanel([], asking("/repo/api"), "c1");
    await userEvent.click(screen.getByRole("button", { name: "맡기기" }));
    await waitFor(() => expect(client.getQueryState(boardKeys.all)?.isInvalidated).toBe(true));
  });
});
