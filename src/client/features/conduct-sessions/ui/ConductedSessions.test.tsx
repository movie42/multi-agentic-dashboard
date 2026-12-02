import { fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ConductedSessions } from "./ConductedSessions";

/** The first stroke of the icon every "new session" button draws. */
const newSessionIconPath = () => /d="([^"]+)"/.exec(renderToStaticMarkup(ACTION_ICONS.session))?.[1];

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

  it("closes a conducted session from its right-click menu", async () => {
    const onCloseSession = vi.fn();
    const workers = [agentCard({ id: "w1", terminalHandle: "term-w1", title: "보안 패치 확인" }), agentCard({ id: "w2", terminalHandle: "term-w2", title: "PR 정리" })];
    render(<ConductedSessions workers={workers} onCloseSession={onCloseSession} />);

    fireEvent.contextMenu(screen.getByRole("button", { name: /PR 정리/ }));
    const menu = screen.getByRole("menu", { name: "PR 정리 세션 메뉴" });
    await userEvent.click(within(menu).getByRole("menuitem", { name: "세션 닫기" }));

    expect(onCloseSession).toHaveBeenCalledWith("term-w2");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(requestDock).not.toHaveBeenCalled();
  });

  it("closes a session one step in from its right-click menu too", async () => {
    const onCloseSession = vi.fn();
    const conductor = agentCard({ id: "c1", terminalHandle: "term-c1", title: "웹 지휘" });
    const worker = agentCard({ id: "w1", terminalHandle: "term-w1", title: "보안 패치 확인", parentId: "c1" });
    render(<ConductedSessions workers={[conductor]} workersOf={(id) => (id === "c1" ? [worker] : [])} onCloseSession={onCloseSession} />);

    fireEvent.contextMenu(screen.getByRole("button", { name: /보안 패치 확인/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "세션 닫기" }));
    expect(onCloseSession).toHaveBeenCalledWith("term-w1");
  });

  it("offers no close item for a session without a terminal", () => {
    render(<ConductedSessions workers={[agentCard({ id: "w1", terminalHandle: null, title: "끝난 세션" })]} onCloseSession={vi.fn()} />);
    fireEvent.contextMenu(screen.getByRole("button", { name: /끝난 세션/ }));
    expect(screen.getByRole("menuitem", { name: "세션 닫기" }).hasAttribute("disabled")).toBe(true);
  });

  it("adds a session for the conductor to conduct with the new-session icon, even before it conducts any", async () => {
    const onAddSession = vi.fn();
    render(<ConductedSessions workers={[]} onAddSession={onAddSession} />);
    const add = screen.getByRole("button", { name: "지휘할 세션 추가" });
    expect(add.querySelector("svg path")?.getAttribute("d")).toBe(newSessionIconPath());
    await userEvent.click(add);
    expect(onAddSession).toHaveBeenCalledTimes(1);
  });

  it("shows nothing when the conductor conducts no session", () => {
    const { container } = render(<ConductedSessions workers={[]} />);
    expect(container.innerHTML).toBe("");
  });
});
