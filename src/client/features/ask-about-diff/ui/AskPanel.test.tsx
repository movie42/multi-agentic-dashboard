import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { postAction } from "@/client/shared/api/actions";
import type { AgentCard } from "@/common/board/types";
import type { AskAnchor, AskContext, AskThread } from "@/common/intentDiff/types";
import { agentCard } from "../../../../../test/fixtures";
import type { PanelAttachment } from "../model/panelAttachment";
import { attach, firstTabs, setTarget, type PanelTabs } from "../model/panelTabs";
import { AskBoardContext, type AskBoard } from "../model/useAskBoard";
import { AskPanel, type ScreenContent } from "./AskPanel";

vi.mock("./AnswerMarkdown", () => ({ AnswerMarkdown: ({ text }: { text: string }) => <p>{text}</p> }));
vi.mock("./SessionConversation", () => ({ SessionConversation: ({ agent }: { agent: AgentCard }) => <p>세션 대화 {agent.id}</p> }));
vi.mock("@/client/shared/api/actions", () => ({ postAction: vi.fn() }));

const post = vi.mocked(postAction);
const anchor: AskAnchor = { kind: "lines", file: "src/a.ts", startLine: 3, endLine: 5 };
const context: AskContext = { label: "src/a.ts", planItem: null, intents: [], diff: " const a = 1;\n const b = 2;" };
const lines: PanelAttachment = { kind: "lines", pick: { anchor, context } };
const wholeFile: PanelAttachment = {
  kind: "lines",
  pick: { anchor: { kind: "lines", file: "src/b.ts", startLine: 1, endLine: 40 }, context: { label: "src/b.ts", planItem: null, intents: [], diff: " export const b = 1;" } },
};
const openFile: ScreenContent = { key: "lines:src/b.ts", label: "b.ts", detail: "src/b.ts", load: vi.fn(async () => wholeFile) };
const commit: PanelAttachment = { kind: "commit", sha: "abcdef1234567890", subject: "feat b", refs: ["feat/b"] };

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
const board = (threads: AskThread[] = []): AskBoard => ({ threads, live: {}, ask, reload: () => {}, writerOf: () => null });

interface HarnessProps {
  initial?: PanelTabs;
  screenContent?: ScreenContent | null;
  sessions?: AgentCard[];
  threads?: AskThread[];
  open?: boolean;
}

function withAttachments(attachments: PanelAttachment[]): PanelTabs {
  return attachments.reduce(attach, firstTabs("tab-1"));
}

function Harness({ initial = withAttachments([lines]), screenContent = openFile, sessions = [], threads = [], open = true }: HarnessProps) {
  const [tabs, setTabs] = useState(initial);
  return (
    <AskBoardContext value={board(threads)}>
      {open && <AskPanel
        worktreePath="/r"
        sessions={sessions}
        tabs={tabs}
        onTabs={(update) => setTabs(update)}
        screen={screenContent}
        focusKey={0}
        onClose={() => {}}
      />}
    </AskBoardContext>
  );
}

const input = () => screen.getByRole("textbox", { name: "에이전트에게 묻기" });

beforeEach(() => {
  ask.mockReset();
  post.mockReset();
  post.mockResolvedValue();
  window.sessionStorage.clear();
});

describe("AskPanel, a side panel like a browser agent's", () => {
  it("sends with Enter and starts a new conversation with the picked lines", async () => {
    render(<Harness />);
    expect(screen.getByText("a.ts:3–5")).toBeTruthy();
    await userEvent.type(input(), "이건 왜 이래?{Enter}");
    expect(ask).toHaveBeenCalledWith({ question: "이건 왜 이래?", attachments: [{ anchor, context }], writerSessionId: null, fresh: false }, expect.any(Function));
  });

  it("puts the question back after a failed send, before what was written meanwhile", async () => {
    const failing = { reject: (_error: Error) => {} };
    ask.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { failing.reject = reject; }));
    render(<Harness />);
    await userEvent.type(input(), "긴 질문{Enter}");
    expect((input() as HTMLTextAreaElement).value).toBe("");
    await userEvent.type(input(), "새 글");
    failing.reject(new Error("끊겼어요"));
    await waitFor(() => expect((input() as HTMLTextAreaElement).value).toBe("긴 질문\n새 글"));
  });

  it("puts a failed question back into the tab it was written in", async () => {
    const failing = { reject: (_error: Error) => {} };
    ask.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { failing.reject = reject; }));
    render(<Harness screenContent={null} />);
    await userEvent.type(input(), "긴 질문{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "새 탭" }));
    failing.reject(new Error("끊겼어요"));
    await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
    expect((input() as HTMLTextAreaElement).value).toBe("");
    await userEvent.click(screen.getAllByRole("tab")[0]!);
    await waitFor(() => expect((input() as HTMLTextAreaElement).value).toBe("긴 질문"));
  });

  it("keeps Shift+Enter as a line break", async () => {
    render(<Harness />);
    await userEvent.type(input(), "첫 줄{Shift>}{Enter}{/Shift}둘째 줄");
    expect(ask).not.toHaveBeenCalled();
    expect((input() as HTMLTextAreaElement).value).toBe("첫 줄\n둘째 줄");
  });

  it("attaches what is on screen by itself, and lets it be removed", async () => {
    render(<Harness initial={firstTabs("tab-1")} />);
    expect(screen.getByText("b.ts")).toBeTruthy();
    await userEvent.type(input(), "이 파일 설명해 줘{Enter}");
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.objectContaining({ attachments: [wholeFile.kind === "lines" ? wholeFile.pick : null] }), expect.any(Function)));
    await userEvent.click(screen.getByRole("button", { name: "b.ts 빼기" }));
    expect(screen.queryByText("b.ts")).toBeNull();
  });

  it("starts a conversation with nothing attached", async () => {
    render(<Harness initial={firstTabs("tab-1")} screenContent={null} />);
    await userEvent.type(input(), "이 브랜치에 남은 일은?{Enter}");
    expect(ask).toHaveBeenCalledWith({ question: "이 브랜치에 남은 일은?", attachments: [], writerSessionId: null, fresh: false }, expect.any(Function));
  });

  it("writes a commit in front of the question", async () => {
    render(<Harness initial={withAttachments([commit])} screenContent={null} />);
    expect(screen.getByText("abcdef1 feat b")).toBeTruthy();
    await userEvent.type(input(), "설명해 줘{Enter}");
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ question: '지금 보던 화면에서 붙인 것:\n- 커밋 abcdef1234 "feat b" (feat/b)\n\n설명해 줘', attachments: [] }),
      expect.any(Function),
    );
  });

  it("asks for a review of the attached code in one press", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "리뷰해 줘" }));
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ attachments: [{ anchor, context }], question: expect.stringContaining("리뷰") }), expect.any(Function));
  });

  it("keeps asking in the tab's conversation", async () => {
    render(<Harness initial={setTarget(withAttachments([lines]), { kind: "ask", threadId: "t1" })} threads={[threadOn("t1", "src/z.ts", 1)]} />);
    expect(screen.getByText("t1 답")).toBeTruthy();
    await userEvent.type(input(), "여기는?{Enter}");
    expect(ask).toHaveBeenCalledWith({ question: "여기는?", threadId: "t1", attachments: [{ anchor, context }] }, expect.any(Function));
  });

  it("opens conversations in tabs and switches between them", async () => {
    render(<Harness initial={setTarget(firstTabs("tab-1"), { kind: "ask", threadId: "t1" })} threads={[threadOn("t1", "src/a.ts", 1), threadOn("t2", "src/b.ts", 2)]} />);
    expect(screen.getByRole("tab", { name: /t1 질문/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "새 탭" }));
    expect(screen.getByRole("tab", { name: /새 대화/, selected: true })).toBeTruthy();
    expect(screen.queryByText("t1 답")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "대화 기록" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /t2 질문/ }));
    expect(screen.getByText("t2 답")).toBeTruthy();
    await userEvent.click(screen.getByRole("tab", { name: /t1 질문/ }));
    expect(screen.getByText("t1 답")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /t1 질문 탭 닫기/ }));
    expect(screen.getByRole("tab", { name: /t2 질문/, selected: true })).toBeTruthy();
  });

  it("sends to a running session of the worktree, with the attachments written in front", async () => {
    const session = agentCard({ id: "s1", terminalHandle: "term-1", prompt: "기존 세션" });
    render(<Harness initial={withAttachments([commit])} screenContent={null} sessions={[session]} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "s1");
    expect(screen.getByText("세션 대화 s1")).toBeTruthy();
    await userEvent.type(input(), "main 위로 리베이스해 줘{Enter}");
    expect(post).toHaveBeenCalledWith({
      type: "send-prompt",
      terminalHandle: "term-1",
      text: '지금 보던 화면에서 붙인 것:\n- 커밋 abcdef1234 "feat b" (feat/b)\n\nmain 위로 리베이스해 줘',
    });
    expect(ask).not.toHaveBeenCalled();
  });

  it("launches a new session and keeps talking to it once it shows up", async () => {
    const view = render(<Harness initial={firstTabs("tab-1")} screenContent={null} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "new-session");
    await userEvent.type(input(), "정리해 줘{Enter}");
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ type: "launch-agent", worktreePath: "/r", prompt: "정리해 줘" }));
    expect(await screen.findByText(/새 세션이 뜨기를 기다리는 중/)).toBeTruthy();
    view.rerender(<Harness initial={firstTabs("tab-1")} screenContent={null} sessions={[agentCard({ id: "fresh", terminalHandle: "term-new", prompt: "정리해 줘" })]} />);
    expect(await screen.findByText("세션 대화 fresh")).toBeTruthy();
    await userEvent.type(input(), "고마워{Enter}");
    expect(post).toHaveBeenLastCalledWith(expect.objectContaining({ type: "send-prompt", terminalHandle: "term-new" }));
  });

  it("keeps a launching tab off a session that someone else started meanwhile", async () => {
    const view = render(<Harness initial={firstTabs("tab-1")} screenContent={null} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "new-session");
    await userEvent.type(input(), "정리해 줘{Enter}");
    view.rerender(<Harness initial={firstTabs("tab-1")} screenContent={null} sessions={[agentCard({ id: "other", terminalHandle: "term-x", prompt: "다른 일" })]} />);
    expect(screen.queryByText("세션 대화 other")).toBeNull();
    expect(screen.getByText(/새 세션이 뜨기를 기다리는 중/)).toBeTruthy();
  });

  it("keeps waiting for the launched session after the panel closes and opens again", async () => {
    const view = render(<Harness initial={firstTabs("tab-1")} screenContent={null} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "new-session");
    await userEvent.type(input(), "정리해 줘{Enter}");
    view.rerender(<Harness initial={firstTabs("tab-1")} screenContent={null} open={false} />);
    view.rerender(<Harness initial={firstTabs("tab-1")} screenContent={null} />);
    expect(await screen.findByText(/새 세션이 뜨기를 기다리는 중/)).toBeTruthy();
    view.rerender(<Harness initial={firstTabs("tab-1")} screenContent={null} sessions={[agentCard({ id: "fresh", terminalHandle: "term-new", prompt: "정리해 줘" })]} />);
    expect(await screen.findByText("세션 대화 fresh")).toBeTruthy();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("lets a waiting tab pick where to send instead of locking it", async () => {
    const sessions = [agentCard({ id: "other", terminalHandle: "term-x", prompt: "다른 일" })];
    render(<Harness initial={firstTabs("tab-1")} screenContent={null} sessions={sessions} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "new-session");
    await userEvent.type(input(), "정리해 줘{Enter}");
    expect(await screen.findByText(/새 세션이 뜨기를 기다리는 중/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "보낼 곳" }), "other");
    expect(screen.getByText("세션 대화 other")).toBeTruthy();
  });

  it("waits for a restored conversation instead of starting a new one", async () => {
    render(<Harness initial={setTarget(firstTabs("tab-1"), { kind: "ask", threadId: "gone" })} screenContent={null} />);
    expect(screen.getByText(/대화를 불러오는 중이에요/)).toBeTruthy();
    await userEvent.type(input(), "이어서{Enter}");
    expect(ask).not.toHaveBeenCalled();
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
    render(<Harness initial={setTarget(firstTabs("tab-1"), { kind: "ask", threadId: "t1" })} screenContent={null} threads={[marked]} />);
    expect(screen.getByText("고침")).toBeTruthy();
    expect(screen.getByText("고칠 것")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "표시 들고 새 대화" }));
    const [sent] = ask.mock.calls[0] ?? [];
    expect(sent).toMatchObject({ writerSessionId: null, fresh: true });
    expect(sent?.threadId).toBeUndefined();
    expect(sent?.question).toContain("src/y.ts의 save에 재시도를 넣는다");
    expect(sent?.attachments?.map((item) => item.anchor.file)).toEqual(["src/z.ts", "src/y.ts"]);
  });
});
