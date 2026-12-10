import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { siaTemplate } from "@/common/bots/types";
import { BotSettings } from "./BotSettings";

afterEach(() => vi.unstubAllGlobals());

function wrap(node: React.ReactNode) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;
}

describe("BotSettings Slack check", () => {
  it("saves the DM test switch with the rest of the settings", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const onSave = vi.fn(async () => {});
    render(wrap(<BotSettings bot={siaTemplate(0)} projects={[]} onSave={onSave} />));
    fireEvent.click(screen.getByRole("checkbox", { name: "내 DM도 읽기 (시험용)" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ readDms: true })));
  });

  it("asks the daemon to wake sia for a Slack check right away", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    render(wrap(<BotSettings bot={siaTemplate(0)} projects={[]} onSave={async () => {}} />));
    fireEvent.click(screen.getByRole("button", { name: "지금 확인" }));
    await waitFor(() => expect(fetchMock.mock.calls.map((call) => String((call as unknown as [string])[0]))).toContainEqual(expect.stringMatching(/\/bots\/sia\/check$/)));
  });

  it("saves no limit until the person turns one on, then the number they set", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const onSave = vi.fn(async () => {});
    render(wrap(<BotSettings bot={siaTemplate(0)} projects={[]} onSave={onSave} />));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ workerLimit: null })));
    fireEvent.click(screen.getByRole("checkbox", { name: "이 시아의 세션 상한 켜기" }));
    fireEvent.change(screen.getByRole("textbox", { name: "이 시아의 세션 상한" }), { target: { value: "4" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ workerLimit: 4 })));
  });

  it("turns her own timetable on, weekdays 8 to 17 hourly", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
    const onSave = vi.fn(async () => {});
    render(wrap(<BotSettings bot={siaTemplate(0)} projects={[]} onSave={onSave} />));
    fireEvent.click(screen.getByRole("checkbox", { name: "정한 때에 스스로 깨어나기 (평일 8–17시, 한 시간마다)" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ trigger: expect.objectContaining({ on: true }) })));
  });
});
