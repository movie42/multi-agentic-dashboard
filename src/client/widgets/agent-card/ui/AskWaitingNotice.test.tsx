import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { ActivityStep } from "@/common/sessions/types";
import { sessionKeys } from "@/client/entities/session";
import { AskWaitingNotice } from "./AskWaitingNotice";

const waitingCard: ActivityStep = { kind: "ui", id: "c", at: null, surfaceId: "c", messages: [], status: "ok", action: null };

function renderNotice(props: { steps: ActivityStep[]; asking: "question" | "tool" | null; onJump?: (index: number) => void }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(sessionKeys.chat("s1"), props.steps);
  return render(
    <QueryClientProvider client={client}>
      <AskWaitingNotice sessionId="s1" asking={props.asking} onJump={props.onJump ?? (() => undefined)} />
    </QueryClientProvider>,
  );
}

describe("AskWaitingNotice", () => {
  it("says a question waits and jumps to it when pressed", async () => {
    const onJump = vi.fn();
    renderNotice({ steps: [], asking: "question", onJump });
    await userEvent.click(screen.getByRole("button", { name: /답할 질문 1개/ }));
    expect(onJump).toHaveBeenCalledWith(0);
  });

  it("shows for a card in the chat still waiting for an answer", () => {
    renderNotice({ steps: [waitingCard], asking: null });
    expect(screen.getByRole("button", { name: /답할 질문 1개/ })).toBeTruthy();
  });

  it("counts every waiting card and the held question, and goes through them in turn", async () => {
    const onJump = vi.fn();
    renderNotice({ steps: [waitingCard, { ...waitingCard, id: "d", surfaceId: "d" }], asking: "question", onJump });
    const notice = screen.getByRole("button", { name: /답할 질문 3개/ });
    await userEvent.click(notice);
    await userEvent.click(notice);
    await userEvent.click(notice);
    await userEvent.click(notice);
    expect(onJump.mock.calls.map(([index]) => index)).toEqual([0, 1, 2, 0]);
    expect(notice.textContent).toContain("1/3");
  });

  it("drops a card once the person wrote after it", () => {
    const prompt: ActivityStep = { kind: "prompt", id: "p", at: null, text: "그냥 진행해" };
    renderNotice({ steps: [waitingCard, prompt], asking: null });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("names a tool request as waiting for permission", () => {
    renderNotice({ steps: [], asking: "tool" });
    expect(screen.getByRole("button", { name: /허락을 기다리는 요청이 있어요/ })).toBeTruthy();
  });

  it("stays away when nothing waits for the person", () => {
    renderNotice({ steps: [{ ...waitingCard, action: { surfaceId: "c", name: "x", context: {} } }], asking: null });
    expect(screen.queryByRole("button")).toBeNull();
  });
});
