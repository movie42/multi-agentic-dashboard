import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { useWorktreeWizard, WorktreeWizardPanel } from "./WorktreeWizard";

const SESSION = "0b8c1a7e-1234-4abc-8def-0123456789ab";

function Harness() {
  const wizard = useWorktreeWizard({ repoId: "/r", repo: "r", anchorPath: "/r", from: null });
  return (
    <>
      <button type="button" onClick={wizard.open}>
        열기
      </button>
      <WorktreeWizardPanel wizard={wizard} />
    </>
  );
}

const ask = (question: string) => Response.json({ ok: true, sessionId: SESSION, turn: { kind: "ask", question, options: [] } });

afterEach(() => vi.unstubAllGlobals());

it("keeps the answer in the box when sending it fails, and clears it once it went through", async () => {
  const fetchMock = vi
    .fn<() => Promise<Response>>()
    .mockResolvedValueOnce(ask("무슨 일이에요?"))
    .mockResolvedValueOnce(Response.json({ ok: false, error: "에이전트를 실행하지 못했어요" }, { status: 500 }))
    .mockResolvedValueOnce(ask("Jira 키는요?"));
  vi.stubGlobal("fetch", fetchMock);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness />
    </QueryClientProvider>,
  );
  const box = () => screen.findByPlaceholderText<HTMLInputElement>(/Enter 보내기/);
  await userEvent.click(screen.getByRole("button", { name: "열기" }));
  await userEvent.type(await box(), "길게 말한 답{Enter}");
  expect(await screen.findByText("에이전트를 실행하지 못했어요")).toBeTruthy();
  expect((await box()).value).toBe("길게 말한 답");
  await userEvent.click(screen.getByRole("button", { name: "보내기" }));
  expect(await screen.findByText("Jira 키는요?")).toBeTruthy();
  expect((await box()).value).toBe("");
});
