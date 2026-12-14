import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Fragment, useContext } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentCard } from "@/common/board/types";
import type { AskThread } from "@/common/bots/ask";
import type { BotSegment, ThreadSearchHit } from "@/common/bots/thread";
import { siaTemplate, type BotDefinition } from "@/common/bots/types";
import type { ActivityStep } from "@/common/sessions/types";
import { botKeys } from "@/client/entities/runner";
import { todoKeys } from "@/client/entities/todo";
import { ChatTurnLens } from "@/client/shared/lib/chatTurnLens";
import { agentCard } from "../../../../../test/fixtures";
import { threadKeys } from "../api/threadQueries";
import { BotPage } from "./BotPage";

const at = (hour: number) => new Date(2026, 11, 1, hour).getTime();
const segment = (id: string, hour: number, extra: Partial<BotSegment> = {}): BotSegment => ({
  id,
  startedAt: at(hour),
  endedAt: at(hour) + 10 * 60_000,
  cause: "person",
  firstPrompt: `${id} 첫 말`,
  title: null,
  ...extra,
});
const said = (id: string, text: string): ActivityStep[] => [
  { kind: "prompt", id: `${id}-p`, at: null, text },
  { kind: "text", id: `${id}-a`, at: null, text: `${text}에 대한 답` },
];

function liveSia(conversationId: string): AgentCard {
  const card = agentCard({ id: "sia-session" });
  return { ...card, session: { id: conversationId, title: null, titleSource: "none", bookmark: null } };
}

/** Draws rows the way the real chat applies a screen's lens: only kept rows, with what goes before a turn. */
function LensSteps({ steps }: { steps: ActivityStep[] }) {
  const lens = useContext(ChatTurnLens);
  const view = lens ? lens(steps) : null;
  const keep = view?.keep ?? null;
  return (
    <ul>
      {steps
        .filter((step) => !keep || keep.has(step.id))
        .map((step) => (
          <Fragment key={step.id}>
            {view?.heads.get(step.id)}
            <li data-unit={view?.unitOf?.get(step.id)} data-unit-class={view?.unitClass?.get(view.unitOf?.get(step.id) ?? "")}>
              {"text" in step ? step.text : step.kind}
            </li>
          </Fragment>
        ))}
    </ul>
  );
}

const CARDS = [
  { id: "c-vip", title: "U+ VIP 쿠폰 문서", jira: [{ key: "COMP-671", url: "" }], sessionIds: [] },
  { id: "c-vip-fe", title: "[FE] U+ VIP콕 쿠폰 화면", jira: [{ key: "COMP-672", url: "" }], sessionIds: [] },
  { id: "c-scroll", title: "채팅 스크롤 버그", jira: [{ key: "AC-9", url: "" }], sessionIds: [] },
];

const sideQuestion: AskThread = {
  id: "ask-side",
  segmentId: "now",
  messageId: "now-a",
  quote: "답",
  turns: [{ question: "이건 뭐야?", answer: "그거", error: null, askedAt: 1, answeredAt: 2 }],
  conclusion: null,
  sentAt: null,
  createdAt: 1,
  updatedAt: 2,
};

function renderPage(
  session: AgentCard | null,
  segments: BotSegment[] = [],
  chats: Record<string, ActivityStep[]> = {},
  searches: Record<string, ThreadSearchHit[]> = {},
  asks: AskThread[] = [],
  extra: { bots?: BotDefinition[]; sessions?: Record<string, AgentCard>; members?: Record<string, AgentCard[]>; onJumpToAgent?: (agent: AgentCard) => void } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(botKeys.asks("sia"), asks);
  client.setQueryData(botKeys.all, extra.bots ?? [siaTemplate(1)]);
  (extra.bots ?? []).forEach((bot) => {
    client.setQueryData(botKeys.thread(bot.id), bot.id === "sia" ? segments : []);
    client.setQueryData(botKeys.asks(bot.id), []);
    client.setQueryData(botKeys.workers(bot.id), []);
  });
  client.setQueryData(botKeys.thread("sia"), segments);
  client.setQueryData(todoKeys.board(), { cards: CARDS });
  Object.entries(chats).forEach(([id, steps]) => client.setQueryData(threadKeys.past(id), steps));
  Object.entries(searches).forEach(([query, hits]) => client.setQueryData(botKeys.search("sia", query), hits));
  return render(
    <QueryClientProvider client={client}>
      <BotPage
        sessionOf={(botId) => extra.sessions?.[botId] ?? (botId === "sia" ? session : null)}
        membersOf={(botId) => extra.members?.[botId] ?? []}
        onJumpToAgent={extra.onJumpToAgent ?? (() => undefined)}
        worktrees={[]}
        now={at(18)}
        renderSteps={(steps) => <LensSteps steps={steps} />}
        renderSession={(agent, thread) => (
          <div>
            <header data-testid="card-header">{thread.headerAside}</header>
            {thread.chatLead}
            <p>{`chat of ${agent.id}`}</p>
          </div>
        )}
      />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

const compose: BotDefinition = { ...siaTemplate(1), id: "compose", name: "컴포즈" };

describe("BotPage with several sias", () => {
  it("lists the sias and shows the chat of the one picked", async () => {
    renderPage(liveSia("now"), [], {}, {}, [], { bots: [siaTemplate(1), compose], sessions: { compose: agentCard({ id: "compose-session" }) } });
    expect(screen.getByText("chat of sia-session")).toBeTruthy();
    await userEvent.click(within(screen.getByRole("group", { name: "시아 목록" })).getByRole("button", { name: "컴포즈" }));
    expect(screen.getByRole("heading", { name: "컴포즈" })).toBeTruthy();
    expect(screen.getByText("chat of compose-session")).toBeTruthy();
  });

  it("shows each sia's state, what she is on and her handed-out count in the list beside the chat", () => {
    const asking = agentCard({ id: "w", state: "waiting", title: "결제 화면" });
    renderPage(liveSia("now"), [], {}, {}, [], { bots: [siaTemplate(1), compose], members: { sia: [asking] } });
    const list = screen.getByRole("group", { name: "시아 목록" });
    const row = within(list).getByRole("button", { name: "sia" });
    expect(row.textContent).toContain("결제 화면");
    expect(row.textContent).toContain("내 차례 1");
    expect(within(list).getByRole("button", { name: "컴포즈" }).textContent).toContain("잠듦");
  });

  it("lists the sessions a sia opened on 맡긴 일, waiting ones first, and opens one", async () => {
    const jump = vi.fn();
    const busy = agentCard({ id: "w1", state: "working", title: "토큰 버그" });
    const asking = agentCard({ id: "w2", state: "waiting", title: "결제 화면" });
    renderPage(liveSia("now"), [], {}, {}, [], { members: { sia: [busy, asking] }, onJumpToAgent: jump });
    await userEvent.click(screen.getByRole("tab", { name: "맡긴 일 2" }));
    const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["내 차례 1", "일하는 중 1"]);
    await userEvent.click(screen.getByRole("button", { name: /결제 화면/ }));
    expect(jump).toHaveBeenCalledWith(asking);
  });

  it("makes a new sia from a preset, which fills in her area", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, bot: { ...compose, id: "slack", name: "Slack 감시" } }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderPage(liveSia("now"), [], {}, {}, [], { bots: [siaTemplate(1)] });
    await userEvent.click(screen.getByRole("button", { name: "+ 새 시아" }));
    await userEvent.click(screen.getByRole("button", { name: "Slack 감시 · 카드 정리 담당" }));
    expect((screen.getByRole("textbox", { name: "맡은 일" }) as HTMLTextAreaElement).value).toContain("감시 목록");
    await userEvent.click(screen.getByRole("button", { name: "만들기" }));
    const call = fetchMock.mock.calls.find((each) => String((each as unknown as [string])[0]).endsWith("/bots/new")) as unknown as [string, RequestInit] | undefined;
    expect(JSON.parse(String(call?.[1].body))).toMatchObject({ presetId: "slack-watch", trigger: { on: true } });
  });

  it("renames a sia from her name on top, and lists her under the new name", async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => new Response(JSON.stringify({ ok: true, bot: JSON.parse(String(init?.body)) }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    renderPage(liveSia("now"), [], {}, {}, [], { bots: [siaTemplate(1), compose], sessions: { compose: agentCard({ id: "compose-session" }) } });
    await userEvent.click(within(screen.getByRole("group", { name: "시아 목록" })).getByRole("button", { name: "컴포즈" }));
    await userEvent.click(screen.getByRole("button", { name: "시아 이름 바꾸기" }));
    const input = screen.getByRole("textbox", { name: "시아 이름" });
    await userEvent.clear(input);
    await userEvent.type(input, "배포 시아{Enter}");
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect(JSON.parse(String(call?.[1]?.body))).toMatchObject({ id: "compose", name: "배포 시아" });
    expect(await screen.findByRole("heading", { name: "배포 시아" })).toBeTruthy();
  });

  it("offers to remove any sia, the first one too", async () => {
    renderPage(liveSia("now"), [], {}, {}, [], { bots: [siaTemplate(1), compose] });
    await userEvent.click(screen.getByRole("tab", { name: "설정" }));
    expect(screen.getByRole("button", { name: "시아 지우기" })).toBeTruthy();
  });

  it("points to 시아 열기 when there is no sia yet, and still offers a new one", () => {
    renderPage(null, [], {}, {}, [], { bots: [] });
    expect(screen.getByText("아직 시아가 없어요. 왼쪽 메뉴의 시아나 + 새 시아로 만들어요.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ 새 시아" })).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
  });
});

describe("BotPage", () => {
  it("shows sia's own chat on the 대화 tab and her settings only on the 설정 tab", async () => {
    renderPage(liveSia("now"));
    expect(screen.getByRole("heading", { name: "sia" })).toBeTruthy();
    expect(screen.getByText("chat of sia-session")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "저장" })).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: "설정" }));
    expect(screen.queryByText("chat of sia-session")).toBeNull();
    expect(screen.getByRole("button", { name: "저장" })).toBeTruthy();
  });

  it("offers a box to wake her while she is asleep", () => {
    renderPage(null);
    expect(screen.getByRole("textbox", { name: "sia에게 말 걸기" })).toBeTruthy();
  });

  it("puts the conversation before the live one above it, with only a time line between them on the same day", () => {
    renderPage(liveSia("now"), [segment("old", 9), segment("before", 10), segment("now", 14)], { before: said("before", "아까 그거") });
    expect(screen.getByText("아까 그거")).toBeTruthy();
    expect(screen.getByText("오전 10:00")).toBeTruthy();
    expect(screen.getByText("오후 2:00")).toBeTruthy();
    expect(screen.queryByText("12월 1일 화요일")).toBeNull();
    expect(screen.queryByText(/닫혔|새 대화/)).toBeNull();
  });

  it("keeps the whole thread above the wake box while she is asleep, opening with the day it started", () => {
    renderPage(null, [segment("last", 10)], { last: said("last", "마지막 이야기") });
    expect(screen.getByText("마지막 이야기")).toBeTruthy();
    expect(screen.getByText("12월 1일 화요일")).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "sia에게 말 걸기" })).toBeTruthy();
  });

  it("lists past conversations newest first on the 지난 세션 tab and opens one alone", async () => {
    renderPage(liveSia("now"), [segment("old", 9, { title: "PR 정리" }), segment("check", 11, { cause: "check", firstPrompt: null }), segment("now", 14)], {
      old: said("old", "PR 세 건 봐 줘"),
    });
    await userEvent.click(screen.getByRole("tab", { name: "지난 세션" }));
    const rows = screen.getAllByRole("button", { name: /오전/ });
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("확인 요청"), expect.stringContaining("PR 정리")]);
    expect(screen.queryByText("now 첫 말")).toBeNull();

    await userEvent.click(rows[1]!);
    expect(screen.getByText("PR 세 건 봐 줘")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "목록으로" }));
    expect(within(screen.getByRole("list", { name: "지난 세션" })).getAllByRole("button")).toHaveLength(2);
  });

  it("finds a past message by keyword on the 지난 세션 tab and opens its conversation there", async () => {
    const hits: ThreadSearchHit[] = [{ messageId: "old-p", segmentId: "old", at: at(9), role: "person", snippet: "PR 세 건 봐 줘" }];
    renderPage(liveSia("now"), [segment("old", 9, { title: "PR 정리" }), segment("now", 14)], { old: said("old", "PR 세 건 봐 줘") }, { PR: hits });
    await userEvent.click(screen.getByRole("tab", { name: "지난 세션" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "지난 대화 찾기" }), "PR");
    const result = screen.getByRole("button", { name: /PR 세 건 봐 줘/ });
    expect(result.textContent).toContain("사람");
    await userEvent.click(result);
    expect(screen.getByRole("button", { name: "목록으로" })).toBeTruthy();
    expect(screen.getByText("PR 세 건 봐 줘에 대한 답")).toBeTruthy();
  });

  it("groups today's turns under short keywords above the chat and keeps only the picked keyword's turns until it is let go", async () => {
    const mixed: ActivityStep[] = [...said("vip", "COMP-671 어떻게 됐어?"), ...said("scroll", "AC-9 스크롤 버그 봐 줘"), ...said("fe", "COMP-672 화면은?")];
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], { before: mixed });
    const bar = screen.getByRole("group", { name: "주제" });
    expect(within(bar).getAllByRole("button").map((chip) => chip.textContent)).toEqual(["전체", "U+2", "채팅1"]);
    await userEvent.click(within(bar).getByRole("button", { name: /U\+/ }));
    expect(screen.getByText("COMP-672 화면은?에 대한 답")).toBeTruthy();
    expect(screen.queryByText("AC-9 스크롤 버그 봐 줘에 대한 답")).toBeNull();
    await userEvent.click(within(bar).getByRole("button", { name: "전체" }));
    expect(screen.getByText("AC-9 스크롤 버그 봐 줘에 대한 답")).toBeTruthy();
  });

  it("shows a picked keyword's turns one message and its answer at a time, each headed by the work it was about", async () => {
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], { before: [...said("vip", "COMP-671 봐 줘"), ...said("fe", "COMP-672 봐 줘")] });
    await userEvent.click(within(screen.getByRole("group", { name: "주제" })).getByRole("button", { name: /U\+/ }));
    const unitOf = (text: string) => screen.getByText(text).getAttribute("data-unit");
    expect(unitOf("COMP-671 봐 줘")).toBe(unitOf("COMP-671 봐 줘에 대한 답"));
    expect(unitOf("COMP-671 봐 줘")).not.toBe(unitOf("COMP-672 봐 줘"));
    expect([...document.querySelectorAll("[data-turn-head]")].map((head) => head.textContent)).toEqual(["U+ VIP 쿠폰 문서", "[FE] U+ VIP콕 쿠폰 화면"]);
  });

  it("marks where the keyword changes with chips at the start of a turn", () => {
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], {
      before: [...said("vip", "COMP-671 봐 줘"), ...said("fe", "COMP-672 봐 줘"), ...said("scroll", "AC-9 봐 줘")],
    });
    const chips = [...document.querySelectorAll("[data-turn-topics]")].map((row) => row.textContent);
    expect(chips).toEqual(["U+", "채팅"]);
  });

  it("boxes the run of turns under one keyword in that keyword's colour in 전체, and leaves a turn with no keyword loose", () => {
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], {
      before: [...said("vip", "COMP-671 봐 줘"), ...said("fe", "COMP-672 봐 줘"), ...said("misc", "vossian이 뭐야?"), ...said("scroll", "AC-9 봐 줘")],
    });
    const unitOf = (text: string) => screen.getByText(text).getAttribute("data-unit");
    expect(unitOf("COMP-671 봐 줘")).toBe(unitOf("COMP-672 봐 줘에 대한 답"));
    expect(unitOf("AC-9 봐 줘")).not.toBe(unitOf("COMP-671 봐 줘"));
    expect(unitOf("vossian이 뭐야?")).toBeNull();

    const bar = screen.getByRole("group", { name: "주제" });
    const tone = within(bar).getByRole("button", { name: /U\+/ }).getAttribute("data-topic-tone");
    expect(tone).toBeTruthy();
    expect(screen.getByText("COMP-671 봐 줘").getAttribute("data-unit-class")).toContain(`swatch-${tone}`);
  });

  it("files turns no keyword was found for under 기타", async () => {
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], { before: [...said("vip", "COMP-671 봐 줘"), ...said("misc", "vossian이 뭐야?")] });
    const bar = screen.getByRole("group", { name: "주제" });
    expect(within(bar).getAllByRole("button").map((chip) => chip.textContent)).toEqual(["전체", "U+1", "기타1"]);
    await userEvent.click(within(bar).getByRole("button", { name: /기타/ }));
    expect(screen.getByText("vossian이 뭐야?에 대한 답")).toBeTruthy();
    expect(screen.queryByText("COMP-671 봐 줘에 대한 답")).toBeNull();
  });

  it("lists the side questions above the chat and brings in the older conversation one was asked in", async () => {
    const ask: AskThread = {
      id: "ask-1",
      segmentId: "old",
      messageId: "old-a",
      quote: "PR 세 건",
      turns: [{ question: "세 건 다 머지됐어?", answer: "네", error: null, askedAt: 1, answeredAt: 2 }],
      conclusion: null,
      sentAt: null,
      createdAt: 1,
      updatedAt: 2,
    };
    renderPage(liveSia("now"), [segment("old", 9), segment("before", 10), segment("now", 14)], { old: said("old", "PR 세 건 봐 줘"), before: said("before", "아까 그거") }, {}, [ask]);
    expect(screen.queryByText("PR 세 건 봐 줘에 대한 답")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "꼬리질문 1" }));
    await userEvent.click(within(screen.getByRole("list", { name: "꼬리질문 목록" })).getByRole("button", { name: /세 건 다 머지됐어/ }));
    expect(screen.getByText("PR 세 건 봐 줘에 대한 답")).toBeTruthy();
  });

  it("puts the side-question button in the card header next to the chat / terminal switch, out of the keyword row", () => {
    renderPage(liveSia("now"), [segment("now", 14)], {}, {}, [sideQuestion]);
    expect(within(screen.getByTestId("card-header")).getByRole("button", { name: "꼬리질문 1" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "꼬리질문 1" })).toHaveLength(1);
  });

  it("keeps the side-question button above the chat while she is asleep, when there is no card header", () => {
    renderPage(null, [segment("last", 10)], {}, {}, [sideQuestion]);
    expect(screen.getByRole("button", { name: "꼬리질문 1" })).toBeTruthy();
  });

  it("searches the whole chat from above it and brings an older conversation's message in", async () => {
    const hits: ThreadSearchHit[] = [{ messageId: "old-p", segmentId: "old", at: at(9), role: "person", snippet: "PR 세 건 봐 줘" }];
    renderPage(liveSia("now"), [segment("old", 9), segment("before", 10), segment("now", 14)], { old: said("old", "PR 세 건 봐 줘"), before: said("before", "아까 그거") }, { PR: hits });
    expect(screen.queryByText("PR 세 건 봐 줘에 대한 답")).toBeNull();
    await userEvent.type(screen.getByRole("searchbox", { name: "대화 찾기" }), "PR");
    await userEvent.click(screen.getByRole("button", { name: /PR 세 건 봐 줘/ }));
    expect(screen.getByText("PR 세 건 봐 줘에 대한 답")).toBeTruthy();
    expect(screen.getByText("chat of sia-session")).toBeTruthy();
  });

  it("files a turn under the keyword sia set and keeps that labelling call out of the chat", () => {
    const labelled: ActivityStep[] = [
      { kind: "prompt", id: "m-p", at: null, text: "기록 옮겨 줘" },
      { kind: "tool", id: "m-t", at: null, name: "mcp__agent-control__set_topic", summary: null, detail: null, document: null, result: null, status: "ok", refs: { cardIds: [], sessionIds: [], topic: "새 컴퓨터로 기록 옮기기", keyword: "기록" } },
      { kind: "text", id: "m-a", at: null, text: "옮겼어요" },
    ];
    renderPage(liveSia("now"), [segment("before", 10), segment("now", 14)], { before: labelled });
    expect(within(screen.getByRole("group", { name: "주제" })).getByRole("button", { name: /^기록/ })).toBeTruthy();
    expect(screen.getByText("옮겼어요")).toBeTruthy();
    expect(screen.queryByText("tool")).toBeNull();
  });
});

