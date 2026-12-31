import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { handoffText } from "@/common/bots/thread";
import type { ActivityStep } from "@/common/sessions/types";
import { ChatTurnLens } from "@/client/shared/lib/chatTurnLens";
import { ChatWorkerLabel } from "@/client/shared/lib/chatWorkerLabel";
import { ChatSteps } from "./ChatView";

const prompt = (id: string, text: string): ActivityStep => ({ kind: "prompt", id, at: null, text });
const tool = (id: string, name: string, summary: string, status: "ok" | "running" | "error" = "ok"): ActivityStep => ({
  kind: "tool",
  id,
  at: null,
  name,
  summary,
  detail: `${name} detail`,
  document: null,
  result: `${name} result`,
  status,
});

describe("ChatSteps", () => {
  it("draws what the person typed as a bubble", () => {
    render(<ChatSteps steps={[prompt("p", "안녕")]} working={false} />);
    expect(screen.getByText("안녕")).toBeTruthy();
  });

  it("draws the markdown a person sent as it looked in the box, line breaks included", () => {
    render(<ChatSteps steps={[prompt("p", "이렇게 **해줘**\n둘째 줄\n\n- [x] 배포\n- [ ] 확인")]} working={false} />);
    const bubble = document.querySelector("[data-prompt-bubble]")!;
    expect(bubble.querySelector("strong")?.textContent).toBe("해줘");
    expect(bubble.querySelector("p")?.textContent).toBe("이렇게 해줘\n둘째 줄");
    expect(screen.getAllByRole<HTMLInputElement>("checkbox").map((box) => box.checked)).toEqual([true, false]);
  });

  it.each([
    ["log", "error at 2*3*4\n    at snake_case (a.ts:1)"],
    ["indented script", "# 설치\nif true; then\n    echo a\nfi"],
    ["diff", "@@ -1 +1 @@\n-  const a = 1;\n+  const a = 2;"],
  ])("keeps a sent %s exactly as typed", (_name, text) => {
    render(<ChatSteps steps={[prompt("p", text)]} working={false} />);
    expect(document.querySelector("[data-prompt-bubble]")?.textContent).toBe(text);
  });

  it("keeps the marks of paths and sums next to formatted words, and breaks lines inside a table cell", () => {
    render(<ChatSteps steps={[prompt("p", "**봐줘** src/__init__.py 2*3*4\n\n| a | b |\n| --- | --- |\n| 1<br>2 | 3 |")]} working={false} />);
    const bubble = document.querySelector("[data-prompt-bubble]")!;
    expect(bubble.querySelector("p")?.textContent).toBe("봐줘 src/__init__.py 2*3*4");
    expect(bubble.querySelector("td br")).toBeTruthy();
    expect(bubble.textContent).not.toContain("<br>");
  });

  describe("attachments in the person's bubble", () => {
    const folder = "/tmp/agent-control/attachments/08d9bd87-e5cd-4d6d-9746-793166070689";
    const raw = (file: string) => `/api/attachments/raw?path=${encodeURIComponent(`${folder}/${file}`)}`;

    it("draws an image where its path stood, between the words around it", () => {
      render(<ChatSteps steps={[prompt("p", `이 화면 ${folder}/shot.png 을 고쳐줘`)]} working={false} />);
      const image = screen.getByRole("img", { name: "shot.png" });
      expect(image.getAttribute("src")).toBe(raw("shot.png"));
      const bubble = image.closest("[data-prompt-bubble]")!;
      expect(bubble.textContent).toContain("이 화면");
      expect(bubble.textContent).toContain("을 고쳐줘");
      expect(bubble.textContent).not.toContain(folder);
    });

    it("draws a video and a sound file as players", () => {
      render(<ChatSteps steps={[prompt("p", `${folder}/clip.mov ${folder}/memo.m4a`)]} working={false} />);
      expect(document.querySelector("video")?.getAttribute("src")).toBe(raw("clip.mov"));
      expect(document.querySelector("audio")?.getAttribute("src")).toBe(raw("memo.m4a"));
    });

    it("draws a PDF in a document frame", () => {
      render(<ChatSteps steps={[prompt("p", `기획서 ${folder}/spec.pdf`)]} working={false} />);
      expect(screen.getByTitle("spec.pdf").getAttribute("src")).toBe(raw("spec.pdf"));
    });

    it("draws any other file as a chip with its name", () => {
      render(<ChatSteps steps={[prompt("p", `${folder}/data.zip`)]} working={false} />);
      expect(screen.getByText("data.zip").closest("a")?.getAttribute("href")).toBe(raw("data.zip"));
    });

    it("draws the attachment the same way in a bubble still waiting its turn", () => {
      const queued: ActivityStep = { kind: "prompt", id: "q", at: null, text: `다음 ${folder}/shot.png`, queued: true };
      render(<ChatSteps steps={[queued]} working />);
      expect(screen.getByRole("img", { name: "shot.png" })).toBeTruthy();
    });
  });

  it("folds a daemon message into one line naming what it was, with the full text inside", () => {
    const check = "[Agent Control] Time for your hourly check (x).\n\nWhat to read…";
    render(<ChatSteps steps={[prompt("c", check)]} working={false} />);
    expect(screen.getByText("확인 요청")).toBeTruthy();
    expect(screen.getByText(/What to read…/).closest("details")).toBeTruthy();
  });

  it("shows the person's message a wake carried as their bubble, under a folded handoff line", () => {
    const text = handoffText("wake", { kind: "excerpt", text: "- 사람: 옛날" }, "회의 뭐였지?");
    render(<ChatSteps steps={[prompt("h", text)]} working={false} />);
    expect(screen.getByText("앞 대화 이어받음")).toBeTruthy();
    expect(screen.getByText("회의 뭐였지?").tagName).toBe("P");
  });

  it("folds daemon messages in every chat, not only the bot's", () => {
    render(<ChatSteps steps={[prompt("c", "[Agent Control] 무엇인가 다른 알림")]} working={false} />);
    expect(screen.getByText("알림")).toBeTruthy();
    expect(screen.getByText("[Agent Control] 무엇인가 다른 알림").closest("details")?.open).toBe(false);
  });

  it("folds back-to-back tool calls into one line naming how many ran, each tool's count and the latest call", async () => {
    render(<ChatSteps steps={[tool("t1", "Read", "seen.json"), tool("t2", "Bash", "ls"), tool("t3", "Read", "a.ts")]} working={false} />);
    const line = screen.getByText("도구 3번 실행").closest("summary")!;
    expect(line.textContent).toContain("Read ×2 · Bash");
    expect(line.textContent).toContain("a.ts");
    const group = line.closest("details")!;
    expect(group.open).toBe(false);
    await userEvent.click(line);
    expect(group.open).toBe(true);
    expect(within(group).getByText("ls")).toBeTruthy();
  });

  it("shows a lone tool call as its own line with the tool and what it ran on, not folded under a count", () => {
    render(<ChatSteps steps={[tool("t1", "Bash", "ls")]} working={false} />);
    expect(screen.queryByText(/도구 \d+번 실행/)).toBeNull();
    const line = screen.getByText("ls").closest("summary")!;
    expect(within(line).getByText("Bash")).toBeTruthy();
  });

  it("says how many failed and what ran last on the folded line", () => {
    render(<ChatSteps steps={[tool("t1", "Read", "a.ts", "error"), tool("t2", "Bash", "bun test", "running")]} working />);
    const line = screen.getByText("도구 2번 실행").closest("summary")!;
    expect(within(line).getByText("실패 1")).toBeTruthy();
    expect(line.textContent).toContain("bun test");
  });

  it("folds a worker's report into one line naming its worktree, how it ended and its first line", () => {
    const report = "[Agent Control] 세션 abc (/repo/wt)이 할 일을 마치고 보고했어요.\n\n환불 버튼 테스트 3개 추가하고 통과\n\n자세한 내용…";
    render(<ChatSteps steps={[prompt("r", report)]} working={false} />);
    const line = document.querySelector("[data-chat-steps] > li > details > summary")?.textContent ?? "";
    expect(line).toContain("wt");
    expect(line).toContain("끝냄");
    expect(line).toContain("환불 버튼 테스트 3개 추가하고 통과");
  });

  it("folds what Claude thought under a closed line labelled as a thought", () => {
    render(<ChatSteps steps={[{ kind: "thinking", id: "k", at: null, text: "I need to remember the cat's name" }]} working={false} />);
    const thought = screen.getByText("I need to remember the cat's name", { selector: "p" });
    const fold = thought.closest("details");
    expect(fold).not.toBeNull();
    expect(fold!.open).toBe(false);
    expect(within(fold!.querySelector("summary")!).getByText("생각")).toBeTruthy();
  });

  it("fades a turn nobody typed, such as a scheduled check, and keeps the person's turns as they are", () => {
    const steps: ActivityStep[] = [
      prompt("c", "[Agent Control] Time for your hourly check (x)."),
      { kind: "text", id: "c-answer", at: null, text: "정리했어요" },
      prompt("p", "고마워"),
      { kind: "text", id: "p-answer", at: null, text: "천만에요" },
    ];
    render(<ChatSteps steps={steps} working={false} />);
    expect(screen.getByText("정리했어요").closest("[data-quiet]")).not.toBeNull();
    expect(screen.getByText("천만에요").closest("[data-quiet]")).toBeNull();
    expect(screen.getByText("고마워").closest("[data-quiet]")).toBeNull();
  });

  it("groups each worker's reports into one line at its latest report, with the bot's turns after them inside", () => {
    const report = (id: string, worker: string, body: string) => prompt(id, `[Agent Control] 세션 ${worker} (/repo/${worker}-tree)이 할 일을 마치고 보고했어요.\n\n${body}`);
    const answer = (id: string, text: string): ActivityStep => ({ kind: "text", id, at: null, text });
    const steps: ActivityStep[] = [
      report("r1", "wa", "첫 보고"),
      answer("t1", "A 카드 고침"),
      report("r2", "wb", "B 보고"),
      answer("t2", "B 카드 고침"),
      report("r3", "wa", "둘째 보고"),
      { kind: "question", id: "q1", at: null, status: "running", questions: [{ question: "배포할까요?", header: "", options: [{ label: "네", description: "" }], multiSelect: false }], answers: null },
      answer("t3", "A 끝"),
    ];
    render(
      <ChatWorkerLabel.Provider value={(sessionId) => (sessionId === "wa" ? "환불 버튼" : null)}>
        <ChatSteps steps={steps} working={false} />
      </ChatWorkerLabel.Provider>,
    );
    const lines = [...document.querySelectorAll("[data-chat-steps] > li > details > summary")].map((summary) => summary.textContent ?? "");
    expect(lines).toEqual([expect.stringContaining("wb-tree"), expect.stringContaining("환불 버튼")]);
    expect(lines[0]).toContain("끝냄");
    expect(lines[0]).toContain("B 보고");
    expect(lines[1]).toContain("둘째 보고");
    expect(lines[1]).toContain("보고 2");
    expect(screen.getByText("A 카드 고침").closest("details")?.open).toBe(false);
    expect(screen.getByText("배포할까요?").closest("details")).toBeNull();
  });

  it("marks only the card still waiting for the person, not the answered one or one they typed past", () => {
    const card = (id: string, answered: boolean): ActivityStep => ({
      kind: "ui",
      id,
      at: null,
      surfaceId: id,
      status: "ok",
      action: answered ? { surfaceId: id, name: "choose", context: {} } : null,
      messages: [
        { version: "1.0", createSurface: { surfaceId: id, catalogId: "https://agent-control.local/a2ui/catalog/v1" } },
        { version: "1.0", updateComponents: { surfaceId: id, components: [{ id: "root", component: "Text", text: `카드 ${id}` }] } },
      ],
    });
    const { container } = render(
      <ChatSteps steps={[card("old", false), prompt("p", "그냥 진행해"), card("done", true), card("live", false)]} working={false} terminalHandle="term-1" />,
    );
    const waiting = [...container.querySelectorAll("[data-waiting-ask]")];
    expect(waiting).toHaveLength(1);
    expect(within(waiting[0] as HTMLElement).getByText("카드 live")).toBeTruthy();
  });

  it("keeps only the rows a screen's lens keeps, and draws what it puts before a turn", () => {
    const steps = [prompt("p1", "쿠폰"), { kind: "text" as const, id: "a1", at: null, text: "쿠폰 답" }, prompt("p2", "스크롤"), { kind: "text" as const, id: "a2", at: null, text: "스크롤 답" }];
    render(
      <ChatTurnLens.Provider value={() => ({ keep: new Set(["p2", "a2"]), heads: new Map([["p2", <span key="chip">스크롤 칩</span>]]) })}>
        <ChatSteps steps={steps} working={false} />
      </ChatTurnLens.Provider>,
    );
    expect(screen.queryByText("쿠폰 답")).toBeNull();
    expect(screen.getByText("스크롤 답")).toBeTruthy();
    expect(screen.getByText("스크롤 칩")).toBeTruthy();
  });

  it("draws each turn a lens marks as one unit, its head first, the person's words and the answer inside", () => {
    const steps = [prompt("p1", "쿠폰"), tool("t1", "Read", "a.ts"), { kind: "text" as const, id: "a1", at: null, text: "쿠폰 답" }, prompt("p2", "스크롤"), { kind: "text" as const, id: "a2", at: null, text: "스크롤 답" }];
    const unitOf = new Map([["p1", "p1"], ["t1", "p1"], ["a1", "p1"], ["p2", "p2"], ["a2", "p2"]]);
    render(
      <ChatTurnLens.Provider value={() => ({ keep: null, heads: new Map([["p1", <span key="h">쿠폰 머리</span>]]), unitOf })}>
        <ChatSteps steps={steps} working={false} />
      </ChatTurnLens.Provider>,
    );
    const units = [...document.querySelectorAll<HTMLElement>("[data-chat-unit]")];
    expect(units).toHaveLength(2);
    const first = units[0] as HTMLElement;
    expect(first.textContent?.startsWith("쿠폰 머리")).toBe(true);
    expect(within(first).getByText("쿠폰 답")).toBeTruthy();
    expect(within(first).queryByText("스크롤 답")).toBeNull();
    expect(within(units[1] as HTMLElement).getByText("스크롤 답")).toBeTruthy();
  });

  it("adds the class a lens gives a unit to that unit's box", () => {
    const steps = [prompt("p1", "쿠폰"), { kind: "text" as const, id: "a1", at: null, text: "쿠폰 답" }];
    const unitOf = new Map([["p1", "p1"], ["a1", "p1"]]);
    render(
      <ChatTurnLens.Provider value={() => ({ keep: null, heads: new Map(), unitOf, unitClass: new Map([["p1", "bg-swatch-teal/10"]]) })}>
        <ChatSteps steps={steps} working={false} />
      </ChatTurnLens.Provider>,
    );
    expect(document.querySelector("[data-chat-unit]")?.className).toContain("bg-swatch-teal/10");
  });
});


describe("Slack drafts in an answer", () => {
  const answer = [
    "백엔드에 보낼 Slack 초안입니다.",
    "",
    "```slack",
    "MIS 화면을 확인했습니다.",
    "",
    "| 항목 | 요청 |",
    "|---|---|",
    "| page | 1부터 |",
    "```",
    "",
    "초안은 검사를 통과했습니다.",
  ].join("\n");
  const text = (id: string, body: string): ActivityStep => ({ kind: "text", id, at: null, text: body });

  function stubClipboard() {
    const written: Record<string, Blob>[] = [];
    class FakeClipboardItem {
      constructor(readonly items: Record<string, Blob>) {}
    }
    Object.defineProperty(globalThis, "ClipboardItem", { value: FakeClipboardItem, configurable: true });
    Object.defineProperty(navigator, "clipboard", {
      value: { write: async (items: FakeClipboardItem[]) => void written.push(...items.map((item) => item.items)) },
      configurable: true,
    });
    return written;
  }

  it("draws the fenced draft as one box holding only the draft, with its own copy button", () => {
    render(<ChatSteps steps={[text("a", answer)]} working={false} />);
    const box = screen.getByRole("group", { name: "Slack 초안" });
    expect(within(box).getByText("MIS 화면을 확인했습니다.")).toBeTruthy();
    expect(within(box).getByRole("table")).toBeTruthy();
    expect(within(box).queryByText("백엔드에 보낼 Slack 초안입니다.")).toBeNull();
    expect(within(box).getByRole("button", { name: /Slack용 복사/ })).toBeTruthy();
    expect(screen.getByText("초안은 검사를 통과했습니다.")).toBeTruthy();
  });

  it("copies only the draft, as HTML with the table kept and as its markdown text, then says it copied", async () => {
    const written = stubClipboard();
    render(<ChatSteps steps={[text("a", answer)]} working={false} />);
    const box = screen.getByRole("group", { name: "Slack 초안" });
    await userEvent.click(within(box).getByRole("button", { name: /Slack용 복사/ }));

    const [copied] = written;
    const html = await copied!["text/html"]!.text();
    const plain = await copied!["text/plain"]!.text();
    expect(html).toContain("<table>");
    expect(html).toContain("MIS 화면을 확인했습니다.");
    expect(html).not.toContain("백엔드에 보낼");
    expect(html).not.toContain("Slack용 복사");
    expect(plain).toBe("MIS 화면을 확인했습니다.\n\n| 항목 | 요청 |\n|---|---|\n| page | 1부터 |");
    expect(within(box).getByRole("button", { name: /복사됨/ })).toBeTruthy();
  });

  it("keeps the whole-answer copy on the last answer under a label that does not read as the draft's", () => {
    render(<ChatSteps steps={[text("a", answer)]} working={false} />);
    expect(screen.getByRole("button", { name: /답 전체 복사/ })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /Slack용 복사/ })).toHaveLength(1);
  });

  it.each(["```Slack", "``` slack", "~~~slack"])("takes %s as a draft fence too", (open) => {
    const close = open.startsWith("~") ? "~~~" : "```";
    render(<ChatSteps steps={[text("a", ["초안이에요.", open, "배포 끝났습니다.", close].join("\n"))]} working={false} />);
    expect(within(screen.getByRole("group", { name: "Slack 초안" })).getByText("배포 끝났습니다.")).toBeTruthy();
  });

  it("keeps a draft open across a code block inside it", () => {
    const body = ["```slack", "배포 순서입니다.", "", "```text", "A → B", "```", "", "확인 부탁드립니다.", "```"].join("\n");
    render(<ChatSteps steps={[text("a", body)]} working={false} />);
    const box = screen.getByRole("group", { name: "Slack 초안" });
    expect(within(box).getByText("배포 순서입니다.")).toBeTruthy();
    expect(within(box).getByText("확인 부탁드립니다.")).toBeTruthy();
  });

  it("puts 답 전체 복사 on every finished answer, and only leaves it off the one still being written", () => {
    const steps = [text("a", "첫 답"), prompt("p", "다음"), text("b", "둘째 답")];
    const { rerender } = render(<ChatSteps steps={steps} working={false} />);
    expect(screen.getAllByRole("button", { name: /답 전체 복사/ })).toHaveLength(2);
    rerender(<ChatSteps steps={steps} working={true} />);
    expect(screen.getAllByRole("button", { name: /답 전체 복사/ })).toHaveLength(1);
  });

  it("draws a draft box on an earlier answer too, not only on the last one", () => {
    render(<ChatSteps steps={[text("a", answer), prompt("p", "다음"), text("b", "그 다음 답")]} working={false} />);
    expect(screen.getByRole("group", { name: "Slack 초안" })).toBeTruthy();
  });
});
