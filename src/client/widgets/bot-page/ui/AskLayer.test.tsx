import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useContext } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AskThread } from "@/common/bots/ask";
import { botKeys } from "@/client/entities/runner";
import { ChatStepAddon } from "@/client/shared/lib/chatStepAddon";
import { AskLayer } from "./AskLayer";

interface RowProps {
  id: string;
  text: string;
  kind: "prompt" | "text";
}

/** Stands in for the chat: each message carries its id and draws what the layer hangs under it. */
function Row({ id, text, kind }: RowProps) {
  const addon = useContext(ChatStepAddon);
  return (
    <li data-step={id} data-step-kind={kind}>
      <p>{text}</p>
      {addon?.(id)}
    </li>
  );
}

const thread = (overrides: Partial<AskThread> = {}): AskThread => ({
  id: "ask-1",
  segmentId: "seg",
  messageId: "m2",
  quote: "부분 환불은 7일 안에만",
  turns: [{ question: "언제부터 세요?", answer: "결제일부터 세요.", error: null, askedAt: 1, answeredAt: 2 }],
  conclusion: null,
  sentAt: null,
  createdAt: 1,
  updatedAt: 2,
  ...overrides,
});

function renderLayer(threads: AskThread[]) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.asks("sia"), threads);
  return render(
    <QueryClientProvider client={client}>
      <AskLayer botId="sia" liveSegmentId="seg">
        <ol>
          <Row id="m1" text="환불 정책 정리해 줘" kind="prompt" />
          <Row id="m2" text="부분 환불은 7일 안에만 돼요." kind="text" />
        </ol>
      </AskLayer>
    </QueryClientProvider>,
  );
}

function stubDaemon(reply: AskThread) {
  const calls: Array<{ url: string; body: unknown }> = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: init?.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify({ ok: true, thread: reply }), { status: 200 });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.getSelection()?.removeAllRanges();
});

describe("AskLayer", () => {
  it("hangs a folded side thread under the message it asked about, with its question and answer inside", async () => {
    renderLayer([thread()]);
    const line = screen.getByText(/꼬리질문/);
    expect(line.closest("summary")?.textContent).toContain("언제부터 세요?");
    await userEvent.click(line);
    expect(screen.getByText("결제일부터 세요.")).toBeTruthy();
  });

  it("offers 물어보기 for text dragged inside a message, and asks about that passage from under the message", async () => {
    const calls = stubDaemon(thread({ id: "ask-2", turns: [{ question: "왜 7일?", answer: null, error: null, askedAt: 3, answeredAt: null }] }));
    renderLayer([]);
    const passage = screen.getByText("부분 환불은 7일 안에만 돼요.");
    const range = document.createRange();
    range.setStart(passage.firstChild!, 0);
    range.setEnd(passage.firstChild!, 6);
    window.getSelection()?.addRange(range);
    fireEvent.mouseUp(passage);
    await userEvent.click(screen.getByRole("button", { name: "이 대목 물어보기" }));
    await userEvent.type(screen.getByRole("textbox", { name: "꼬리질문" }), "왜 7일?");
    await userEvent.click(screen.getByRole("button", { name: "묻기" }));
    expect(calls[0]?.url).toContain("/bots/sia/asks");
    expect(calls[0]?.body).toEqual({ segmentId: "seg", messageId: "m2", quote: "부분 환불은", question: "왜 7일?" });
  });

  it("offers 물어보기 on an answer the pointer rests on, before anything is dragged, and asks about the whole answer", async () => {
    const calls = stubDaemon(thread({ id: "ask-3", turns: [{ question: "왜?", answer: null, error: null, askedAt: 3, answeredAt: null }] }));
    renderLayer([]);
    fireEvent.mouseOver(screen.getByText("환불 정책 정리해 줘"));
    expect(screen.queryByRole("button", { name: "이 답 물어보기" })).toBeNull();
    fireEvent.mouseOver(screen.getByText("부분 환불은 7일 안에만 돼요."));
    await userEvent.click(screen.getByRole("button", { name: "이 답 물어보기" }));
    await userEvent.type(screen.getByRole("textbox", { name: "꼬리질문" }), "왜?");
    await userEvent.click(screen.getByRole("button", { name: "묻기" }));
    expect(calls[0]?.body).toEqual({ segmentId: "seg", messageId: "m2", quote: "부분 환불은 7일 안에만 돼요.", question: "왜?" });
  });

  it("names how many questions a side thread holds on its line", () => {
    const turn = { answer: "답", error: null, askedAt: 1, answeredAt: 2 };
    renderLayer([thread({ turns: [{ ...turn, question: "첫 질문" }, { ...turn, question: "이어 물음", askedAt: 3 }] })]);
    expect(screen.getByText("꼬리질문 2").closest("summary")?.textContent).toContain("첫 질문");
  });

  it("drafts a conclusion, lets the person edit it, and sends it into the main conversation", async () => {
    const calls = stubDaemon(thread({ conclusion: "결제일부터 7일이에요." }));
    renderLayer([thread()]);
    await userEvent.click(screen.getByText(/꼬리질문/));
    await userEvent.click(screen.getByRole("button", { name: "본 대화로 보내기" }));
    const draft = await screen.findByRole("textbox", { name: "보낼 결론" });
    expect((draft as HTMLTextAreaElement).value).toBe("결제일부터 7일이에요.");
    await userEvent.clear(draft);
    await userEvent.type(draft, "7일은 결제일부터.");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(calls.map((call) => call.url.split("/asks/")[1])).toEqual(["ask-1/draft", "ask-1/send"]);
    expect(calls[1]?.body).toEqual({ text: "7일은 결제일부터." });
  });

  it("marks a thread whose conclusion was sent", () => {
    renderLayer([thread({ conclusion: "7일은 결제일부터.", sentAt: 5 })]);
    expect(screen.getByText(/꼬리질문/).closest("summary")?.textContent).toContain("본 대화로 보냄");
  });
});
