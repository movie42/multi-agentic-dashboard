import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyDay, localDate, type BriefingDay } from "@/common/bots/types";
import { botKeys } from "@/client/entities/runner";
import { Briefing } from "./Briefing";

const today = localDate(Date.now());

function renderBriefing(day: BriefingDay = emptyDay(today)) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.today("sia"), { day, nextCheck: null });
  return render(
    <QueryClientProvider client={client}>
      <Briefing repoOf={(path) => path} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("Briefing", () => {
  it("builds a new briefing on 동기화, showing that it is at work until the new one is in", async () => {
    let finish: (response: Response) => void = () => undefined;
    const calls: string[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    });
    renderBriefing();
    await userEvent.click(screen.getByRole("button", { name: "동기화" }));
    expect(screen.getByRole("button", { name: /동기화 중/ })).toBeTruthy();
    expect(calls).toEqual([expect.stringMatching(/^POST .*\/bots\/sia\/briefings\/sync$/)]);

    const day: BriefingDay = { ...emptyDay(today), briefing: { markdown: "- 결제 화면 — PR #7 열림", at: Date.now() } };
    finish(new Response(JSON.stringify({ ok: true, day }), { status: 200 }));
    expect(await screen.findByText("결제 화면 — PR #7 열림")).toBeTruthy();
  });

  it("says why when the briefing could not be built", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ok: false, error: "할일 보드에 연결되지 않았어요." }), { status: 409 }));
    renderBriefing();
    await userEvent.click(screen.getByRole("button", { name: "동기화" }));
    expect(await screen.findByText(/브리핑을 새로 만들지 못했어요: 할일 보드에 연결되지 않았어요\./)).toBeTruthy();
  });
});
