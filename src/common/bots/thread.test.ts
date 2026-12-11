import { describe, expect, it } from "vitest";
import { causeOf, handoffText, isNotice, messageIn, reportOf, searchHitsOf, segmentsOf, workerNamesOf } from "./thread";

describe("bot thread", () => {
  it("names why a conversation started from its first message", () => {
    expect(causeOf("어제 PR 리뷰 정리해 줘")).toBe("person");
    expect(causeOf("[Agent Control] Time for your hourly check (2026년 12월 1일 화요일 오후 2:00).")).toBe("check");
    expect(causeOf("[Agent Control] 세션 abc (/repo)이 할 일을 마치고 보고했어요.\n\n끝")).toBe("report");
    expect(causeOf("[Agent Control] The person approved card c1 ('제목').")).toBe("card");
    expect(causeOf("[Agent Control] 무엇인가 다른 알림")).toBe("other");
  });

  it("reads a handoff by its reason, and a wake handoff by the message it carries", () => {
    expect(causeOf(handoffText("context", { kind: "excerpt", text: "- 사람: 안녕" }, null))).toBe("context");
    expect(causeOf(handoffText("bot", { kind: "note", text: "PR 정리 끝" }, null))).toBe("bot");
    expect(causeOf(handoffText("check", null, "[Agent Control] Time for your hourly check (x)."))).toBe("check");
    expect(causeOf(handoffText("wake", { kind: "excerpt", text: "- 사람: 안녕" }, "오늘 일정 알려 줘"))).toBe("person");
    expect(causeOf(handoffText("wake", null, null))).toBe("other");
  });

  it("finds the message a handoff carries, and leaves other text as it is", () => {
    const text = handoffText("wake", { kind: "excerpt", text: "- 사람: 안녕" }, "오늘 일정 알려 줘");
    expect(messageIn(text)).toBe("오늘 일정 알려 줘");
    expect(messageIn(handoffText("context", null, null))).toBeNull();
    expect(messageIn("그냥 말")).toBe("그냥 말");
  });

  it("puts the previous conversation or the bot's own note into the handoff", () => {
    expect(handoffText("check", { kind: "excerpt", text: "- 사람: 안녕" }, null)).toContain("<previous-conversation>\n- 사람: 안녕\n</previous-conversation>");
    expect(handoffText("bot", { kind: "note", text: "PR 정리 끝" }, null)).toContain("<your-handoff-note>\nPR 정리 끝\n</your-handoff-note>");
  });

  it("tells daemon messages from what a person typed", () => {
    expect(isNotice("[Agent Control] Time for your hourly check")).toBe(true);
    expect(isNotice("  [Agent Control] x")).toBe(true);
    expect(isNotice("안녕")).toBe(false);
  });

  it("writes daemon messages with the sia prefix and still reads ones saved under the old app name", () => {
    expect(handoffText("check", null, null).startsWith("[sia] ")).toBe(true);
    expect(isNotice("[sia] Time for your hourly check")).toBe(true);
    expect(causeOf("[sia] The person approved card c1 ('제목').")).toBe("card");
    expect(causeOf("[Agent Control] Continuing in a fresh conversation (reason: context). x")).toBe("context");
    expect(reportOf("[sia] 세션 w1 (/repo)이 할 일을 마치고 보고했어요.\n\n끝")).toEqual({ sessionId: "w1", cwd: "/repo", kind: "done", body: "끝" });
    expect(reportOf("[sia] 맡긴 세션 w2 (/repo)이 사람의 답을 기다려요 (AskUserQuestion).")).toEqual({ sessionId: "w2", cwd: "/repo", kind: "waiting", body: "" });
  });

  it("reads the daemon's list of conversations, dropping malformed entries", () => {
    const good = { id: "c1", startedAt: 1, endedAt: 2, cause: "check", firstPrompt: null, title: "제목" };
    expect(segmentsOf({ ok: true, segments: [good, { id: "c2" }, { ...good, id: "c3", cause: "weird", title: 3 }] })).toEqual([good, { ...good, id: "c3", cause: "other", title: null }]);
    expect(segmentsOf(null)).toEqual([]);
  });

  it("reads the daemon's search hits, dropping malformed ones", () => {
    const hit = { messageId: "u1:prompt", segmentId: "c1", at: 5, role: "person", snippet: "보리" };
    expect(searchHitsOf({ ok: true, hits: [hit, { messageId: "x" }, { ...hit, messageId: "u2:prompt", at: null, role: "weird" }] })).toEqual([hit, { ...hit, messageId: "u2:prompt", at: null, role: "notice" }]);
  });

  it("reads what the daemon calls each worker", () => {
    expect(workerNamesOf({ ok: true, workers: [{ sessionId: "w1", label: "환불 버튼", cwd: "/r", cardId: "card-1" }, { sessionId: "w2", label: "둘" }, { sessionId: 3 }] })).toEqual([
      { sessionId: "w1", label: "환불 버튼", cardId: "card-1" },
      { sessionId: "w2", label: "둘", cardId: null },
    ]);
  });

  it("reads which session reported, from where, whether it finished or waits on the person, and what it said", () => {
    expect(reportOf("[Agent Control] 세션 w1 (/repo/wt-a)이 할 일을 마치고 보고했어요.\n\n테스트 3개 통과\n자세히")).toEqual({ sessionId: "w1", cwd: "/repo/wt-a", kind: "done", body: "테스트 3개 통과\n자세히" });
    expect(reportOf("[Agent Control] 맡긴 세션 w2 (/repo/wt-b)이 사람의 답을 기다려요 (AskUserQuestion). 사람이 대시보드에서 답하면 이어서 일하고 보고가 와요.")).toEqual({ sessionId: "w2", cwd: "/repo/wt-b", kind: "waiting", body: "" });
    expect(reportOf("[Agent Control] Time for your hourly check (x).")).toBeNull();
    expect(reportOf("고마워")).toBeNull();
  });
});

