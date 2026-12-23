import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentCard } from "@/common/board/types";
import { defaultBoard } from "@/common/todos/board";
import { applyTodoOp, todoOpSchema, type TodoOp } from "@/common/todos/ops";
import type { TodoBoard } from "@/common/todos/types";
import { agentCard, todoCard } from "../../../../../test/fixtures";
import { WorkLogPage } from "./WorkLogPage";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";
const ENDED = "1c9d2b8f-1234-4abc-8def-0123456789ab";

let board: TodoBoard;
let posted: TodoOp[];

function fakeServer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "/api/todos" && init?.method === "POST") {
    const op = todoOpSchema.parse(JSON.parse(String(init.body)));
    posted.push(op);
    const result = applyTodoOp(board, op, { now: 1, newId: () => "card-new" });
    board = result.board;
    return Promise.resolve(new Response(JSON.stringify({ ok: true, board, createdId: result.createdId })));
  }
  if (url === "/api/todos") return Promise.resolve(new Response(JSON.stringify({ ok: true, board })));
  if (url.startsWith("/api/sessions")) return Promise.resolve(new Response(JSON.stringify({ ok: true, sessions: [] })));
  return Promise.resolve(new Response(JSON.stringify({ ok: false, error: "unexpected" })));
}

function renderPage(agents: AgentCard[] = []) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <WorkLogPage agents={agents} worktrees={[]} now={1000} onAction={async () => undefined} onJumpToAgent={() => undefined} />
    </QueryClientProvider>,
  );
}

const waiting = agentCard({ id: "pane-1", state: "waiting", session: { id: SESSION, title: "구현 세션", titleSource: "ai", bookmark: null } });

beforeEach(() => {
  board = defaultBoard();
  posted = [];
  vi.stubGlobal("fetch", vi.fn(fakeServer));
});

describe("WorkLogPage", () => {
  it("puts a new to-do's text back when adding it fails", async () => {
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => (init?.method === "POST" ? Promise.resolve(Response.json({ ok: false, error: "실패" }, { status: 500 })) : fakeServer(input, init))));
    renderPage();
    const box = await screen.findByPlaceholderText<HTMLInputElement>("할 일을 적고 Enter");
    await userEvent.type(box, "환불 확인{Enter}");
    await waitFor(() => expect(box.value).toBe("환불 확인"));
  });

  it("shows sia's brief, then the groups in order", async () => {
    board = {
      ...board,
      brief: { text: "내 차례 1개예요.", at: 900 },
      cards: [todoCard({ id: "a", title: "로그인 문구" }), todoCard({ id: "b", title: "결제 화면", sessionIds: [SESSION] })],
    };
    renderPage([waiting]);
    expect(await screen.findByText("내 차례 1개예요.")).toBeTruthy();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["내 차례 1", "열려 있음 1"]);
  });

  it("lists the open sessions of a to-do under it and folds the ended ones into a count", async () => {
    board = { ...board, cards: [todoCard({ id: "b", title: "결제 화면", sessionIds: [ENDED, SESSION] })] };
    renderPage([waiting]);
    const line = (await screen.findByText("결제 화면")).closest("li");
    if (!line) throw new Error("no line");
    expect(within(line).getByRole("button", { name: /구현 세션 · 기다림/ })).toBeTruthy();
    expect(within(line).queryByText(/세션 1c9d2b8f · 끝남/)).toBeNull();
    await userEvent.click(within(line).getByRole("button", { name: "끝난 세션 1개" }));
    expect(within(line).getByText(/세션 1c9d2b8f · 끝남/)).toBeTruthy();
  });

  it("adds a to-do from the empty line on Enter", async () => {
    renderPage();
    await userEvent.type(await screen.findByRole("textbox", { name: "할 일 적기" }), "토큰 버그{Enter}");
    await waitFor(() => expect(posted).toEqual([{ type: "card-create", title: "토큰 버그" }]));
  });

  it("moves a ticked to-do to the last status", async () => {
    board = { ...board, cards: [todoCard({ id: "a", title: "로그인 문구" })] };
    renderPage();
    await userEvent.click(await screen.findByRole("checkbox", { name: "로그인 문구" }));
    await waitFor(() => expect(posted).toEqual([{ type: "card-move", cardId: "a", statusId: "st-done" }]));
  });

  it("detaches a session the person says is not this to-do's", async () => {
    board = { ...board, cards: [todoCard({ id: "b", title: "결제 화면", sessionIds: [SESSION] })] };
    renderPage([waiting]);
    await userEvent.click(await screen.findByRole("button", { name: "구현 세션 떼기" }));
    await waitFor(() => expect(posted).toEqual([{ type: "session-detach", cardId: "b", sessionId: SESSION }]));
  });
});
