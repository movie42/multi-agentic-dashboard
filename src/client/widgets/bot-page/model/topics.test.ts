import { describe, expect, it } from "vitest";
import type { ActivityStep, ToolRefs } from "@/common/sessions/types";
import { keywordVocabulary, turnTopics, type TopicSources } from "./topics";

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
  refs: { cardIds: [], sessionIds: [], topic: null, keyword: null, ...refs },
});

const sources: TopicSources = {
  cards: [
    { id: "c-vip", title: "U+ VIP 쿠폰 문서", jiraKeys: ["COMP-671"], sessionIds: ["s-vip"], repo: null },
    { id: "c-scroll", title: "채팅 스크롤 버그", jiraKeys: [], sessionIds: [], repo: null },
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

  it("leaves a follow-up with nothing of its own without a topic instead of handing it the turn before", () => {
    const check = said("k1", "[Agent Control] Time for your hourly check (x).");
    expect(labels([said("p1", "쿠폰 봐 줘"), tool("t1", "read_card", { cardIds: ["c-vip"] }), said("p2", "문서로 정리해 줄래?"), check, answer("a1", "점검 끝")])).toEqual([
      ["U+ VIP 쿠폰 문서"],
      [],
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

const work: TopicSources = {
  cards: [
    { id: "c-628", title: "COMP-628 U+ VIP 멤버십 연동 문서 반영과 연동 구현", jiraKeys: ["COMP-628"], sessionIds: [], repo: null },
    { id: "c-fe", title: "[FE] U+ VIP콕 연동·쿠폰 발급·사용 화면 개발", jiraKeys: [], sessionIds: [], repo: null },
    { id: "c-605", title: "COMP-605 MIS 매장 마스터(리스트, 등록, 수정) 기능", jiraKeys: ["COMP-605"], sessionIds: [], repo: null },
    { id: "c-pos", title: "MIS POS 매출분석 (POS 원천 매출 다운로드)", jiraKeys: [], sessionIds: [], repo: null },
    { id: "c-webp", title: "[컴포즈] 어드민 움직이는 webp 이미지 등록 지원", jiraKeys: [], sessionIds: [], repo: null },
    { id: "c-toss", title: "COMP-763 어드민 토스 매장 동기화 버튼 추가", jiraKeys: ["COMP-763"], sessionIds: [], repo: null },
  ],
  workers: [{ sessionId: "s-dash", label: "multi-agentic-dashboard", cardId: null }],
};

const about = (id: string, cardId: string): ActivityStep[] => [said(`${id}-p`, "봐 줘"), tool(`${id}-t`, "read_card", { cardIds: [cardId] })];
const keywords = (steps: ActivityStep[], vocabulary = keywordVocabulary([steps], work)) =>
  turnTopics(steps, work, vocabulary).map((turn) => turn.keywords.map((keyword) => keyword.label));

describe("turn keywords", () => {
  it("files every card about the same work under one short keyword from its title", () => {
    const steps = [...about("a", "c-628"), ...about("b", "c-fe"), ...about("c", "c-605"), ...about("d", "c-pos"), ...about("e", "c-webp"), ...about("f", "c-toss")];
    expect(keywords(steps)).toEqual([["U+"], ["U+"], ["MIS"], ["MIS"], ["webp"], ["토스"]]);
  });

  it("names work with no card after the folder its session runs in", () => {
    expect(keywords([said("p", "대시보드는?"), tool("t", "send_to_session", { sessionIds: ["s-dash"] })])).toEqual([["multi-agentic-dashboard"]]);
  });

  it("uses the keyword sia set over the one a title suggests", () => {
    expect(keywords([said("p", "봐 줘"), tool("t0", "set_topic", { keyword: "멤버십", topic: "VIP 문서" }), tool("t1", "read_card", { cardIds: ["c-628"] })])).toEqual([["멤버십"]]);
  });

  it("carries a keyword sia set for a card or session back to older turns about it", () => {
    const older = [said("p", "대시보드는?"), tool("t", "send_to_session", { sessionIds: ["s-dash"] })];
    const later = [said("q", "대시보드 버그"), tool("u0", "set_topic", { keyword: "대시보드", topic: "스크롤 버그", sessionIds: ["s-dash"] })];
    expect(keywords(older, keywordVocabulary([older, later], work))).toEqual([["대시보드"]]);
  });

  it("finds a keyword sia used in other titles and in the person's words", () => {
    const labelled = [said("p", "토스 봐 줘"), tool("t0", "set_topic", { keyword: "토스", topic: "토스 동기화" }), said("p2", "MIS"), tool("t2", "set_topic", { keyword: "MIS", topic: "매장" })];
    const vocabulary = keywordVocabulary([labelled], work);
    expect(keywords([said("q", "토스 버튼 어떻게 됐어?"), answer("a", "끝났어요")], vocabulary)).toEqual([["토스"]]);
    expect(keywords([said("r", "MISSION 이야기")], vocabulary)).toEqual([[]]);
  });

  it("merges keywords that differ only in case", () => {
    const steps = [said("p", "a"), tool("t0", "set_topic", { keyword: "WebP", topic: "a" }), said("q", "b"), tool("u0", "set_topic", { keyword: "webp", topic: "b" })];
    const turns = turnTopics(steps, work, keywordVocabulary([steps], work));
    expect(turns.map((turn) => turn.keywords)).toEqual([[{ key: "keyword:webp", label: "WebP" }], [{ key: "keyword:webp", label: "WebP" }]]);
  });

  it("files a report from a session sia does not know under the folder it ran in", () => {
    const report = said("r", "[Agent Control] 세션 s-gone (/Users/me/projects/compose_mis)이 할 일을 마치고 보고했어요.\n\n끝");
    expect(keywords([report, answer("a", "확인")])).toEqual([["compose_mis"]]);
    expect(keywords([report, tool("t", "send_to_session", { sessionIds: ["s-gone"] })])).toEqual([["compose_mis"]]);
  });

  it("gives cards that share an issue key the keyword of the first of them, past a 후속 prefix", () => {
    const shared: TopicSources = {
      cards: [
        { id: "c1", title: "COMP-623 1:1 문의 매장 검색 바텀시트", jiraKeys: ["COMP-623"], sessionIds: [], repo: null },
        { id: "c2", title: "COMP-623 후속: Android Maestro 로그인 확인", jiraKeys: ["COMP-623"], sessionIds: [], repo: null },
        { id: "c3", title: "후속: 쿠폰 화면 정리", jiraKeys: [], sessionIds: [], repo: null },
      ],
      workers: [],
    };
    const steps = [...about("a", "c2"), ...about("b", "c3")];
    expect(turnTopics(steps, shared, keywordVocabulary([steps], shared)).map((turn) => turn.keywords.map((keyword) => keyword.label))).toEqual([["1:1"], ["쿠폰"]]);
  });

  it("keeps only the keywords the person named when a turn sweeps over many pieces of work", () => {
    const sweep = (id: string, text: string) => [said(`${id}-p`, text), ...["c-628", "c-605", "c-webp", "c-toss"].map((card, index) => tool(`${id}-t${index}`, "read_card", { cardIds: [card] }))];
    expect(keywords([...sweep("a", "어제까지 U+랑 MIS 어떻게 됐어?")])).toEqual([["U+", "MIS"]]);
    expect(keywords([...sweep("b", "보드 정리해 줘")])).toEqual([[]]);
  });

  it("names a card whose title has no Latin word after its repository before a word of its title", () => {
    const repo: TopicSources = { cards: [{ id: "c", title: "할일 에이전트를 세션 패널 탭으로", jiraKeys: [], sessionIds: [], repo: "multi-agentic-dashboard" }], workers: [] };
    const steps = about("a", "c");
    expect(turnTopics(steps, repo, keywordVocabulary([steps], repo))[0]?.keywords.map((keyword) => keyword.label)).toEqual(["multi-agentic-dashboard"]);
  });

  it("does not hand the keyword of an hourly check down to what the person says next", () => {
    const check = [said("k", "[Agent Control] Time for your hourly check (x)."), tool("k-t", "read_card", { cardIds: ["c-toss"] })];
    expect(keywords([...check, said("p", "bun으로 돌리면 안 돼?"), answer("a", "돼요")])).toEqual([["토스"], []]);
  });

  it("does not file a turn under a card its answer only mentions in passing", () => {
    expect(keywords([said("p", "bun으로 돌리면 안 돼?"), answer("a", "들어온 것에 COMP-763 카드가 있어요. bun은 돼요.")])).toEqual([[]]);
  });

  it("does not hand the keyword of the person's turn before to a follow-up that sweeps over the board", () => {
    const sweep = [said("q", "문서로 정리해 줄래?"), ...["c-628", "c-605", "c-webp"].map((card, index) => tool(`q-t${index}`, "read_card", { cardIds: [card] }))];
    expect(keywords([said("p", "토스 버튼 봐 줘"), tool("t", "read_card", { cardIds: ["c-toss"] }), ...sweep])).toEqual([["토스"], []]);
  });

  it("files a turn sia gave no keyword under none, not under the keyword of the turn before", () => {
    const steps = [said("p", "a"), tool("t0", "set_topic", { keyword: "U+", topic: "쿠폰" }), answer("a", "답"), said("q", "그럼 문서로 정리해 줘"), answer("b", "정리했어요")];
    expect(keywords(steps)).toEqual([["U+"], []]);
  });

  it("keeps an unrelated question out of the work talked about just before", () => {
    const steps = [said("p", "Maestro 로그인 테스트 어때?"), tool("t0", "set_topic", { keyword: "Maestro", topic: "로그인 테스트" }), answer("a", "통과했어요"), said("q", "vossian이 뭐야?"), answer("b", "확률 분포 이름이에요")];
    expect(keywords(steps)).toEqual([["Maestro"], []]);
  });
});
