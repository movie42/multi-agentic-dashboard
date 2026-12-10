import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siaTemplate } from "@/common/bots/types";
import { boardKeys } from "@/client/entities/board";
import { botKeys } from "@/client/entities/runner";
import { useToastStore } from "@/client/shared/model/toastStore";
import { AssignToBotButton } from "./AssignToBotButton";

afterEach(() => {
  vi.unstubAllGlobals();
  useToastStore.setState({ toasts: [] });
});

function renderButton(assignee: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.all, [{ ...siaTemplate(1), id: "compose", name: "컴포즈" }]);
  client.setQueryData(boardKeys.all, { agents: [], worktrees: [] });
  render(
    <QueryClientProvider client={client}>
      <AssignToBotButton card={{ id: "card-7", title: "환불 버그", assignee }} />
    </QueryClientProvider>,
  );
}

describe("AssignToBotButton", () => {
  it("hands a card with an assignee sia straight to her through the daemon and shows what happened", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, message: "시아에게 넘겼어요" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderButton("compose");

    fireEvent.click(screen.getByRole("button", { name: "시아에게 맡기기" }));

    await waitFor(() => expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(["시아에게 넘겼어요"]));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/cards\/dispatch$/);
    expect(JSON.parse(String(init.body))).toEqual({ cardId: "card-7" });
  });

  it("asks which sia — an existing one or a new one — when the card names none", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderButton(null);
    fireEvent.click(screen.getByRole("button", { name: "시아에게 맡기기" }));
    expect(screen.getByRole("group", { name: "맡을 시아" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "컴포즈" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
