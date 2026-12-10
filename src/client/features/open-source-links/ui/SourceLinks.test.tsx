import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionRequest } from "@/common/actions/schema";
import { defaultBoard } from "@/common/todos/board";
import { applyTodoOp } from "@/common/todos/ops";
import type { TodoBoard, TodoCard } from "@/common/todos/types";
import { agentCard, flowTask, worktreeSummary } from "../../../../../test/fixtures";
import { SourceLinks } from "./SourceLinks";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";
const NOTION = "https://www.notion.so/team/Order-Payment-PRD-0123456789abcdef0123456789abcdef";
const FIGMA = "https://www.figma.com/design/KEY/Compose-Admin?node-id=1-2";
let board: TodoBoard;

function boardWithCard(card: Partial<TodoCard>): TodoBoard {
  const created = applyTodoOp(defaultBoard(), { type: "card-create", title: "카드" }, { now: 1, newId: () => "c1" }).board;
  return { ...created, cards: created.cards.map((each) => ({ ...each, ...card })) };
}

function renderLinks(props: Partial<React.ComponentProps<typeof SourceLinks>> = {}) {
  const onAction = vi.fn<(action: ActionRequest) => Promise<void>>(() => Promise.resolve());
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <SourceLinks
        agent={agentCard({ session: { id: SESSION, title: null, titleSource: "none", bookmark: null }, prompt: null })}
        worktree={worktreeSummary()}
        onAction={onAction}
        {...props}
      />
    </QueryClientProvider>,
  );
  return { ...view, onAction };
}

beforeEach(() => {
  board = boardWithCard({});
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true, board })))));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SourceLinks", () => {
  it("shows nothing for a session with no PRD, Jira or Figma link", () => {
    const { container } = renderLinks();
    expect(container.textContent).toBe("");
  });

  it("shows the PRD, Jira issue and Figma file a session leans on, and opens one on click", async () => {
    board = boardWithCard({ sessionIds: [SESSION], links: [{ kind: "figma", url: FIGMA }] });
    const user = userEvent.setup();
    const { onAction } = renderLinks({
      worktree: worktreeSummary({
        jira: { kind: "found", key: "COMP-12", url: "https://x.atlassian.net/browse/COMP-12", status: "진행 중" },
        flowTasks: [flowTask({ links: [{ label: "주문 결제 기획서", url: NOTION }] })],
      }),
    });
    expect(await screen.findByRole("button", { name: /Compose Admin/ })).toBeTruthy();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["PRD주문 결제 기획서", "JiraCOMP-12", "FigmaCompose Admin"]);
    await user.click(screen.getByRole("button", { name: /COMP-12/ }));
    expect(onAction).toHaveBeenCalledWith({ type: "open-source-link", url: "https://x.atlassian.net/browse/COMP-12" });
  });

  it("shows a Jira key whose site is unknown as plain text that cannot be opened", () => {
    renderLinks({ worktree: worktreeSummary({ jira: { kind: "loading", key: "COMP-7", url: null } }) });
    expect(screen.getByText("COMP-7")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("folds links past the third behind a count that unfolds them", async () => {
    const user = userEvent.setup();
    renderLinks({
      agent: agentCard({
        prompt: [1, 2, 3, 4, 5].map((n) => `https://www.figma.com/design/K${n}/File-${n}`).join(" "),
      }),
    });
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["FigmaFile 1", "FigmaFile 2", "FigmaFile 3", "+2"]);
    await user.click(screen.getByRole("button", { name: "+2" }));
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([1, 2, 3, 4, 5].map((n) => `FigmaFile ${n}`));
  });
});
