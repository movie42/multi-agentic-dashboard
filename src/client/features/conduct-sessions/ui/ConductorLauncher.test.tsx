import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_SESSION_INPUT } from "@/common/actions/limits";
import { siaTemplate, type BotDefinition } from "@/common/bots/types";
import { boardKeys } from "@/client/entities/board";
import { botKeys } from "@/client/entities/runner";
import { useToastStore } from "@/client/shared/model/toastStore";
import { ConductorLauncher } from "./ConductorLauncher";

const compose: BotDefinition = { ...siaTemplate(1), id: "compose", name: "컴포즈", scopeProjects: ["/code/compose"] };

function renderLauncher(props: Partial<React.ComponentProps<typeof ConductorLauncher>> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.all, [compose]);
  client.setQueryData(boardKeys.all, {
    agents: [],
    worktrees: [
      { path: "/code/compose/wt", projectPath: "/code/compose", repo: "compose" },
      { path: "/code/dash", projectPath: "/code/dash", repo: "dash" },
    ],
  });
  return render(
    <QueryClientProvider client={client}>
      <ConductorLauncher worktreePath="/code/compose/wt" scope="worktree" scopeName="wt" onClose={() => {}} {...props} />
    </QueryClientProvider>,
  );
}

/** The daemon: /bots/new echoes the sia it was given, everything else says ok. */
function daemon() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    new Response(JSON.stringify(url.endsWith("/bots/new") ? { ok: true, bot: JSON.parse(String(init?.body)) } : { ok: true }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const calls = () => fetchMock.mock.calls.map(([url, init]) => ({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null }));
  return { fetchMock, calls };
}

afterEach(() => vi.unstubAllGlobals());

describe("ConductorLauncher", () => {
  it("makes a new sia named from the task and wakes her with it, reaching every project on the board", async () => {
    const { calls } = daemon();
    renderLauncher();
    fireEvent.change(screen.getByRole("textbox", { name: "맡길 일" }), { target: { value: "환불 버그 봐 줘" } });
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(calls()).toHaveLength(2));
    const [made, woke] = calls();
    expect(made?.url).toMatch(/\/bots\/new$/);
    expect(made?.body).toMatchObject({ id: "sia-1", name: "환불 버그 봐 줘" });
    expect(made?.body).not.toHaveProperty("isDefault");
    expect(woke?.url).toMatch(/\/bots\/sia-1\/wake$/);
    expect(woke?.body).toMatchObject({ prompt: "환불 버그 봐 줘", projects: ["/code/compose", "/code/dash"] });
  });

  it("makes no sia when the task is over the limit, and keeps the text", async () => {
    const { calls } = daemon();
    renderLauncher();
    const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "맡길 일" });
    fireEvent.change(box, { target: { value: "가".repeat(MAX_SESSION_INPUT + 1) } });
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)?.message).toContain("보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)"));
    expect(calls()).toEqual([]);
    expect(box.value.length).toBe(MAX_SESSION_INPUT + 1);
  });

  it("offers no project presets: a sia is named by the person or from her task, tied to no project", async () => {
    const { calls } = daemon();
    renderLauncher();
    expect(screen.queryByRole("group", { name: "틀" })).toBeNull();
    fireEvent.change(screen.getByRole("textbox", { name: "이름" }), { target: { value: "주문 담당" } });
    fireEvent.change(screen.getByRole("textbox", { name: "맡길 일" }), { target: { value: "주문 목록" } });
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(calls()).toHaveLength(2));
    expect(calls()[0]?.body).toMatchObject({ name: "주문 담당", presetId: null });
  });

  it("tells which sia it made before waking her, so the canvas can keep her spot", async () => {
    const { calls } = daemon();
    const onMade = vi.fn(() => expect(calls()).toHaveLength(1));
    renderLauncher({ onMade });
    fireEvent.change(screen.getByRole("textbox", { name: "맡길 일" }), { target: { value: "환불 버그 봐 줘" } });
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(calls()).toHaveLength(2));
    expect(onMade).toHaveBeenCalledWith("sia-1");
  });

  it("never wakes an existing sia when opened from 시아 열기", () => {
    daemon();
    renderLauncher();
    expect(screen.queryByRole("group", { name: "맡을 시아" })).toBeNull();
  });
});

describe("ConductorLauncher for a card", () => {
  it("hands the card to an existing sia the person picks", async () => {
    const { calls } = daemon();
    renderLauncher({ card: { id: "card-7", title: "환불 버그" } });
    fireEvent.click(screen.getByRole("radio", { name: "컴포즈" }));
    fireEvent.click(screen.getByRole("button", { name: "맡기기" }));
    await waitFor(() => expect(calls()).toHaveLength(1));
    expect(calls()[0]).toMatchObject({ body: { cardId: "card-7" } });
    expect(calls()[0]?.url).toMatch(/\/bots\/compose\/dispatch$/);
  });

  it("makes a new sia named after the card and hands it to her", async () => {
    const { calls } = daemon();
    renderLauncher({ card: { id: "card-7", title: "환불 버그" } });
    expect((screen.getByRole("radio", { name: "새 시아" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "맡기기" }));
    await waitFor(() => expect(calls()).toHaveLength(2));
    expect(calls()[0]?.body).toMatchObject({ id: "sia-1", name: "환불 버그" });
    expect(calls()[1]?.url).toMatch(/\/bots\/sia-1\/dispatch$/);
  });
});
