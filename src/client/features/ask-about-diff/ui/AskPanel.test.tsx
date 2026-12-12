import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AskAnchor, AskContext, AskThread } from "@/common/intentDiff/types";
import { AskBoardContext, type AskBoard } from "../model/useAskBoard";
import { AskPanel } from "./AskPanel";

vi.mock("./AnswerMarkdown", () => ({ AnswerMarkdown: ({ text }: { text: string }) => <p>{text}</p> }));

const anchor: AskAnchor = { kind: "lines", file: "src/a.ts", startLine: 3, endLine: 5 };
const context: AskContext = { label: "src/a.ts", planItem: null, intents: [], diff: " const a = 1;\n const b = 2;" };
const wholeFile = {
  anchor: { kind: "lines" as const, file: "src/b.ts", startLine: 1, endLine: 40 },
  context: { label: "src/b.ts", planItem: null, intents: [], diff: " export const b = 1;" },
};

function threadOn(id: string, file: string, updatedAt: number): AskThread {
  return {
    id,
    worktreePath: "/r",
    anchor: { kind: "lines", file, startLine: 1, endLine: 1 },
    label: file,
    target: { kind: "fresh", reason: "chosen" },
    sessionId: "s",
    cwd: "/r",
    turns: [{ question: `${id} 질문`, answer: `${id} 답`, error: null, askedAt: 1, answeredAt: 2 }],
    createdAt: 1,
    updatedAt,
  };
}

const ask = vi.fn<AskBoard["ask"]>(async () => {});
const loadFile = vi.fn(async () => wholeFile);
const onRemovePick = vi.fn();
const board = (threads: AskThread[] = []): AskBoard => ({ threads, live: {}, ask, reload: () => {}, writerOf: () => null });

function renderPanel(props: Partial<React.ComponentProps<typeof AskPanel>> = {}, threads: AskThread[] = []) {
  render(
    <AskBoardContext value={board(threads)}>
      <AskPanel picks={[{ anchor, context }]} onRemovePick={onRemovePick} onClearPicks={() => {}} focusId={null} currentFile="src/b.ts" loadFile={loadFile} onClose={() => {}} {...props} />
    </AskBoardContext>,
  );
}

beforeEach(() => {
  ask.mockReset();
  loadFile.mockClear();
  onRemovePick.mockClear();
});

describe("AskPanel, a chat like a browser agent's", () => {
  it("starts a new conversation with the dragged lines attached above the input", async () => {
    renderPanel();
    expect(screen.getByText("a.ts:3–5")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "에이전트에게 묻기" }), "이건 왜 이래?");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(ask).toHaveBeenCalledWith({ question: "이건 왜 이래?", attachments: [{ anchor, context }], writerSessionId: null, fresh: false }, expect.any(Function));
  });

  it("attaches the lines dragged in several files to one question", async () => {
    const second = { anchor: { kind: "lines" as const, file: "src/c.ts", startLine: 10, endLine: 12 }, context: { label: "src/c.ts", planItem: null, intents: [], diff: " const c = 3;" } };
    renderPanel({ picks: [{ anchor, context }, second] });
    expect(screen.getByText("a.ts:3–5")).toBeTruthy();
    expect(screen.getByText("c.ts:10–12")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "c.ts:10–12 빼기" }));
    expect(onRemovePick).toHaveBeenCalledWith("src/c.ts");
    await userEvent.type(screen.getByRole("textbox", { name: "에이전트에게 묻기" }), "둘이 어떻게 이어져?");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ attachments: [{ anchor, context }, second] }), expect.any(Function));
  });

  it("attaches the open file when nothing is dragged, and lets it be removed", async () => {
    renderPanel({ picks: [] });
    expect(screen.getByText("b.ts")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "에이전트에게 묻기" }), "이 파일 설명해 줘");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(loadFile).toHaveBeenCalledWith("src/b.ts");
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({ attachments: [wholeFile] }), expect.any(Function)));
    await userEvent.click(screen.getByRole("button", { name: "b.ts 빼기" }));
    expect(screen.queryByText("b.ts")).toBeNull();
  });

  it("asks for a review of the attached code in one press", async () => {
    renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "리뷰해 줘" }));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ attachments: [{ anchor, context }], question: expect.stringContaining("리뷰") }), expect.any(Function));
  });

  it("keeps asking in the open conversation with whatever code is attached now", async () => {
    renderPanel({ focusId: "t1" }, [threadOn("t1", "src/z.ts", 1)]);
    expect(screen.getByText("t1 질문", { selector: "p" })).toBeTruthy();
    expect(screen.getByText("t1 답")).toBeTruthy();
    await userEvent.type(screen.getByRole("textbox", { name: "에이전트에게 묻기" }), "여기는?");
    await userEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(ask).toHaveBeenCalledWith({ question: "여기는?", threadId: "t1", attachments: [{ anchor, context }] }, expect.any(Function));
  });

  it("switches between conversations and opens a new one", async () => {
    renderPanel({ picks: [], currentFile: null }, [threadOn("t1", "src/a.ts", 1), threadOn("t2", "src/b.ts", 2)]);
    expect(screen.getByText("t2 질문", { selector: "p" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "대화 목록" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([expect.stringContaining("t2 질문"), expect.stringContaining("t1 질문")]);
    await userEvent.click(screen.getByRole("menuitem", { name: /t1 질문/ }));
    expect(screen.getByText("t1 답")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "새 대화" }));
    expect(screen.queryByText("t1 답")).toBeNull();
    expect(screen.getByText("편집기에서 줄을 드래그하거나 파일을 열면 여기에 붙어요.")).toBeTruthy();
  });

  it("marks the fixes agreed in an answer and carries them into a new conversation", async () => {
    const marked: AskThread = {
      ...threadOn("t1", "src/z.ts", 1),
      turns: [
        { question: "t1 질문", anchors: [{ kind: "lines", file: "src/z.ts", startLine: 1, endLine: 1 }], answer: "t1 답", error: null, askedAt: 1, answeredAt: 2 },
        {
          question: "고쳐 줘",
          anchors: [{ kind: "lines", file: "src/y.ts", startLine: 4, endLine: 6 }],
          answer: "고쳤어요",
          error: null,
          askedAt: 3,
          answeredAt: 4,
          fixes: [
            { text: "src/z.ts의 load에서 빈 배열을 먼저 돌려준다", done: true },
            { text: "src/y.ts의 save에 재시도를 넣는다", done: false },
          ],
        },
      ],
    };
    renderPanel({ picks: [], currentFile: null, focusId: "t1" }, [marked]);
    expect(screen.getByText("src/z.ts의 load에서 빈 배열을 먼저 돌려준다")).toBeTruthy();
    expect(screen.getByText("고침")).toBeTruthy();
    expect(screen.getByText("고칠 것")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "표시 들고 새 대화" }));
    const [input] = ask.mock.calls[0] ?? [];
    expect(input).toMatchObject({ writerSessionId: null, fresh: true });
    expect(input?.threadId).toBeUndefined();
    expect(input?.question).toContain("src/y.ts의 save에 재시도를 넣는다");
    expect(input?.question).toContain("고침");
    expect(input?.attachments?.map((item) => item.anchor.file)).toEqual(["src/z.ts", "src/y.ts"]);
  });
});
