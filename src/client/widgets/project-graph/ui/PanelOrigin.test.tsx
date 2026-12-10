import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { agentCard } from "../../../../../test/fixtures";
import { PanelOrigin } from "./PanelOrigin";

const scope = { kind: "app" as const, root: "/bots/sia", paths: [], projects: [] };
const sia = agentCard({
  id: "sia",
  title: "시아",
  orchestration: { conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: "sia" }, parentId: null, links: [] },
});
const conductor = agentCard({
  id: "c",
  title: "지휘자 A",
  parentId: "sia",
  orchestration: { conductor: { scope, knownProjects: [], worktreeRequest: null, projectRequest: null, bot: null }, parentId: "sia", links: [] },
});
const worker = agentCard({ id: "w", title: "작업 세션", parentId: "c" });

describe("PanelOrigin", () => {
  it("draws the opener chain topmost first and opens a name's session", () => {
    const onOpenSession = vi.fn();
    const onOpenSia = vi.fn();
    render(<PanelOrigin agent={worker} agents={[sia, conductor, worker]} cards={[]} onOpenSession={onOpenSession} onOpenSia={onOpenSia} onOpenCard={vi.fn()} />);
    expect(screen.getByText("지휘자가 열었어요")).toBeTruthy();
    const names = screen.getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual(["시아", "지휘자 A"]);
    fireEvent.click(screen.getByRole("button", { name: "지휘자 A" }));
    expect(onOpenSession).toHaveBeenCalledWith("c");
    fireEvent.click(screen.getByRole("button", { name: "시아" }));
    expect(onOpenSia).toHaveBeenCalledWith("sia");
  });

  it("says the person opened it when nobody is above", () => {
    render(<PanelOrigin agent={agentCard({ id: "m" })} agents={[]} cards={[]} onOpenSession={vi.fn()} onOpenSia={vi.fn()} onOpenCard={vi.fn()} />);
    expect(screen.getByText("내가 열었어요")).toBeTruthy();
  });

  it("lists linked to-do cards that open the card", () => {
    const onOpenCard = vi.fn();
    render(<PanelOrigin agent={worker} agents={[]} cards={[{ id: "k1", key: "COMP-1", status: "할일" }]} onOpenSession={vi.fn()} onOpenSia={vi.fn()} onOpenCard={onOpenCard} />);
    fireEvent.click(screen.getByRole("button", { name: /COMP-1/ }));
    expect(onOpenCard).toHaveBeenCalledWith("k1");
  });
});
