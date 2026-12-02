import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AskThread } from "@/common/bots/ask";
import { AskIndex } from "./AskIndex";

const thread = (id: string, question: string, overrides: Partial<AskThread> = {}): AskThread => ({
  id,
  segmentId: "seg-old",
  messageId: `${id}-m`,
  quote: "부분 환불은 7일 안에만",
  turns: [{ question, answer: "답", error: null, askedAt: 1, answeredAt: 2 }],
  conclusion: null,
  sentAt: null,
  createdAt: 1,
  updatedAt: 2,
  ...overrides,
});

describe("AskIndex", () => {
  it("shows nothing while no side question was asked", () => {
    const { container } = render(<AskIndex threads={[]} onPick={() => undefined} />);
    expect(container.textContent).toBe("");
  });

  it("lists every side question, newest first, and moves to the message it was asked about", async () => {
    const onPick = vi.fn();
    render(<AskIndex threads={[thread("a", "언제부터 세요?", { createdAt: 1 }), thread("b", "왜 7일?", { createdAt: 5, segmentId: "seg-now" })]} onPick={onPick} />);
    await userEvent.click(screen.getByRole("button", { name: "꼬리질문 2" }));
    const list = screen.getByRole("list", { name: "꼬리질문 목록" });
    expect(within(list).getAllByRole("button").map((row) => row.textContent)).toEqual([expect.stringContaining("왜 7일?"), expect.stringContaining("언제부터 세요?")]);
    await userEvent.click(within(list).getByRole("button", { name: /언제부터 세요/ }));
    expect(onPick).toHaveBeenCalledWith({ segmentId: "seg-old", messageId: "a-m" });
    expect(screen.queryByRole("list", { name: "꼬리질문 목록" })).toBeNull();
  });

  it("marks a question still waiting for its answer", async () => {
    render(<AskIndex threads={[thread("a", "언제?", { turns: [{ question: "언제?", answer: null, error: null, askedAt: 1, answeredAt: null }] })]} onPick={() => undefined} />);
    await userEvent.click(screen.getByRole("button", { name: "꼬리질문 1" }));
    expect(screen.getByRole("button", { name: /언제\?/ }).textContent).toContain("답 기다리는 중");
  });
});
