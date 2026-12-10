import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSia, type BotDefinition } from "@/common/bots/types";
import { boardKeys } from "@/client/entities/board";
import { botKeys } from "@/client/entities/runner";
import { ConductorLauncher } from "./ConductorLauncher";

const compose: BotDefinition = { ...defaultSia(1), id: "compose", name: "컴포즈", isDefault: false, scopeProjects: ["/code/compose"] };

function renderLauncher() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.all, [defaultSia(1), compose]);
  client.setQueryData(boardKeys.all, { agents: [], worktrees: [{ path: "/code/compose/wt", projectPath: "/code/compose", repo: "compose" }] });
  return render(
    <QueryClientProvider client={client}>
      <ConductorLauncher worktreePath="/code/compose/wt" scope="worktree" scopeName="wt" onClose={() => {}} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("ConductorLauncher", () => {
  it("opens the sia whose scope holds the project, with what the person typed", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderLauncher();
    expect(screen.getByRole("button", { name: "컴포즈" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "환불 버그 봐 줘" } });
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/bots\/compose\/wake$/);
    expect(JSON.parse(String(init.body))).toMatchObject({ prompt: "환불 버그 봐 줘", projects: ["/code/compose"] });
  });

  it("offers every sia, since a sia belongs to no project, and never opens a conductor", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderLauncher();
    expect(screen.queryByRole("button", { name: "임시 시아" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "sia" }));
    fireEvent.click(screen.getByRole("button", { name: "시아 열기" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const urls = fetchMock.mock.calls.map((call) => String((call as unknown as [string])[0]));
    expect(urls[0]).toMatch(/\/bots\/sia\/wake$/);
    expect(urls).not.toContain("/api/actions");
  });
});
