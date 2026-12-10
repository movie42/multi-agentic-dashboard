import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsWindow } from "./SettingsWindow";

function renderWindow(site: string | null) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const body = init?.method === "PUT" ? JSON.parse(String(init.body)) : null;
    return Response.json({ ok: true, settings: { jira: { site: body ? body.jiraSite : site } } });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SettingsWindow />
    </QueryClientProvider>,
  );
  const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(String(init?.body)));
  return { puts };
}

describe("SettingsWindow · Jira 기본 주소", () => {
  it("shows the saved site and saves a new one", async () => {
    const { puts } = renderWindow("https://old.atlassian.net");
    const input = await screen.findByDisplayValue("https://old.atlassian.net");
    fireEvent.change(input, { target: { value: "https://abc.atlassian.net/jira/for-you" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(puts()).toEqual([{ jiraSite: "https://abc.atlassian.net/jira/for-you" }]));
    expect(await screen.findByText("저장했어요")).toBeTruthy();
  });

  it("does not save an address that is not https, and says why", async () => {
    const { puts } = renderWindow(null);
    fireEvent.change(await screen.findByLabelText("Jira 기본 주소"), { target: { value: "abc.atlassian.net" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("https:// 로 시작하는 주소를 넣어 주세요")).toBeTruthy();
    expect(puts()).toEqual([]);
  });

  it("clears the default site when saved empty", async () => {
    const { puts } = renderWindow("https://old.atlassian.net");
    fireEvent.change(await screen.findByDisplayValue("https://old.atlassian.net"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(puts()).toEqual([{ jiraSite: null }]));
  });
});
