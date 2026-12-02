import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { AgentCard } from "@/common/board/types";
import type { SessionOrchestration } from "@/common/orchestration/types";
import { boardKeys } from "@/client/entities/board";
import { agentCard } from "../../../../../test/fixtures";
import { OrchestrationPanel } from "./OrchestrationPanel";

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

function renderPanel(agents: AgentCard[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(boardKeys.all, { fetchedAt: 0, projects: [], worktrees: [], agents, features: [] });
  return render(
    <QueryClientProvider client={client}>
      <OrchestrationPanel agentId="sia-1" terminalHandle="term-sia" orchestration={sia} />
    </QueryClientProvider>,
  );
}

describe("OrchestrationPanel", () => {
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
});
