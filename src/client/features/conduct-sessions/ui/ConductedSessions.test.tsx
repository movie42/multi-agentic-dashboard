import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { ConductedSessions } from "./ConductedSessions";

const requestDock = vi.hoisted(() => vi.fn());
vi.mock("@/client/entities/agent", async (importOriginal) => ({ ...(await importOriginal<object>()), requestDock }));

describe("ConductedSessions", () => {
  beforeEach(() => requestDock.mockReset());

  it("lists the sessions a conductor conducts with their project and worktree, and opens one on click", async () => {
    const workers = [
      agentCard({ id: "w1", repo: "web", worktreeName: "COMP-659", title: "보안 패치 확인", state: "working" }),
      agentCard({ id: "w2", repo: "app", worktreeName: "COMP-660", title: "PR 정리", state: "done" }),
    ];
    render(<ConductedSessions workers={workers} />);
    expect(screen.getByText("지휘하는 세션 2")).toBeTruthy();
    expect(screen.getByText("web · COMP-659")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /PR 정리/ }));
    expect(requestDock).toHaveBeenCalledWith("w2");
  });

  it("lists the workers each conducted conductor opened one step in, and opens one on click", async () => {
    const conductor = agentCard({ id: "c1", repo: "web", worktreeName: "main", title: "웹 지휘" });
    const loner = agentCard({ id: "s1", repo: "app", worktreeName: "main", title: "혼자 일하는 세션" });
    const worker = agentCard({ id: "w1", repo: "web", worktreeName: "COMP-659", title: "보안 패치 확인", parentId: "c1" });
    render(<ConductedSessions workers={[conductor, loner]} workersOf={(id) => (id === "c1" ? [worker] : [])} />);

    expect(screen.getByText("지휘하는 세션 2")).toBeTruthy();
    const nested = screen.getByRole("list", { name: "웹 지휘 아래 세션" });
    expect(within(nested).getByText("web · COMP-659")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "혼자 일하는 세션 아래 세션" })).toBeNull();
    await userEvent.click(within(nested).getByRole("button", { name: /보안 패치 확인/ }));
    expect(requestDock).toHaveBeenCalledWith("w1");
  });

  it("shows nothing when the conductor conducts no session", () => {
    const { container } = render(<ConductedSessions workers={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
