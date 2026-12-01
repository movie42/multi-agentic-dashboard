import { describe, expect, it } from "vitest";
import type { ActivityStep, ToolRefs } from "@/common/sessions/types";
import { turnTopics, type TopicSources } from "./topics";

const said = (id: string, text: string): ActivityStep => ({ kind: "prompt", id, at: null, text });
const answer = (id: string, text: string): ActivityStep => ({ kind: "text", id, at: null, text });
const tool = (id: string, name: string, refs: Partial<ToolRefs>): ActivityStep => ({
  kind: "tool",
  id,
  at: null,
  name: `mcp__agent-control__${name}`,
  summary: null,
  detail: null,
  document: null,
  result: null,
  status: "ok",
  refs: { cardIds: [], sessionIds: [], topic: null, ...refs },
});

const sources: TopicSources = {
  cards: [
    { id: "c-vip", title: "U+ VIP 쿠폰 문서", jiraKeys: ["COMP-671"], sessionIds: ["s-vip"] },
    { id: "c-scroll", title: "채팅 스크롤 버그", jiraKeys: [], sessionIds: [] },
  ],
  workers: [{ sessionId: "s-dash", label: "대시보드 지휘자", cardId: null }],
};

const labels = (steps: ActivityStep[]) => turnTopics(steps, sources).map((turn) => turn.topics.map((topic) => topic.label));

describe("turnTopics", () => {
  it("names a turn after the card or session its tool calls point at", () => {
    expect(labels([said("p1", "쿠폰 상황 알려 줘"), tool("t1", "add_card_note", { cardIds: ["c-vip"] }), said("p2", "대시보드는?"), tool("t2", "send_to_session", { sessionIds: ["s-dash"] })])).toEqual([
      ["U+ VIP 쿠폰 문서"],
      ["대시보드 지휘자"],
    ]);
  });

  it("files a worker's report under the card that worker was started for", () => {
    const report = said("r1", "[Agent Control] 세션 s-vip (/wt/vip)이 할 일을 마치고 보고했어요.\n\n문서 갱신 끝");
    expect(labels([report, answer("a1", "확인했어요")])).toEqual([["U+ VIP 쿠폰 문서"]]);
  });

  it("uses the topic the bot set over anything it inferred", () => {
    expect(labels([said("p1", "옮겨 줘"), tool("t0", "set_topic", { topic: "새 컴퓨터로 기록 옮기기" }), tool("t1", "add_card_note", { cardIds: ["c-vip"] })])).toEqual([["새 컴퓨터로 기록 옮기기"]]);
  });

  it("recognises an issue key or a card title in the words", () => {
    expect(labels([said("p1", "COMP-671 어떻게 됐어?"), answer("a1", "진행 중이에요"), said("p2", "채팅 스크롤 버그도 봐 줘")])).toEqual([["U+ VIP 쿠폰 문서"], ["채팅 스크롤 버그"]]);
  });

  it("lets the person's follow-up inherit the turn before, but not a turn the daemon opened", () => {
    const check = said("k1", "[Agent Control] Time for your hourly check (x).");
    expect(labels([said("p1", "쿠폰 봐 줘"), tool("t1", "read_card", { cardIds: ["c-vip"] }), said("p2", "문서로 정리해 줄래?"), check, answer("a1", "점검 끝")])).toEqual([
      ["U+ VIP 쿠폰 문서"],
      ["U+ VIP 쿠폰 문서"],
      [],
    ]);
  });

  it("gives a turn every topic it touched", () => {
    expect(labels([said("p1", "둘 다 정리"), tool("t1", "add_card_note", { cardIds: ["c-vip"] }), tool("t2", "add_card_note", { cardIds: ["c-scroll"] })])).toEqual([
      ["U+ VIP 쿠폰 문서", "채팅 스크롤 버그"],
    ]);
  });

  it("lists every step of a turn under it", () => {
    const [turn] = turnTopics([said("p1", "쿠폰"), tool("t1", "read_card", { cardIds: ["c-vip"] }), answer("a1", "답")], sources);
    expect(turn?.stepIds).toEqual(["p1", "t1", "a1"]);
  });
});
