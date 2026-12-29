import { describe, expect, it } from "vitest";
import { sketchItemSchema } from "./schema";
import { areaBetween, commentMessage, joinScreen, markSent, receiverOf, saveComment, screenLinesOf, screenTaskText, withScreenTask } from "./screenComments";
import type { ScreenComment, SketchItem } from "./types";

const frame = { path: "/data/agent-control/attachments/3b1f6f0e-0000-4000-8000-000000000001/screen.jpg", width: 1206, height: 2622 };
const comment: ScreenComment = { id: "c1", frame, x: 0.25, y: 0.5, w: 0, h: 0, text: "버튼을 키워 주세요", sent: false };

describe("areaBetween", () => {
  it("is a point when the pointer hardly moved", () => {
    expect(areaBetween({ x: 0.25, y: 0.5 }, { x: 0.255, y: 0.5 })).toEqual({ x: 0.25, y: 0.5, w: 0, h: 0 });
  });

  it("is the dragged area whichever way it was dragged, kept on the screen", () => {
    expect(areaBetween({ x: 0.75, y: 0.5 }, { x: 0.25, y: 1.4 })).toEqual({ x: 0.25, y: 0.5, w: 0.5, h: 0.5 });
  });
});

describe("saveComment", () => {
  it("adds a new comment with its text trimmed", () => {
    expect(saveComment([], { ...comment, text: "  버튼을 키워 주세요\n" })).toEqual([comment]);
  });

  it("does not keep a blank comment, and drops one whose text was cleared", () => {
    expect(saveComment([], { ...comment, text: "  " })).toEqual([]);
    expect(saveComment([comment], { ...comment, text: "" })).toEqual([]);
  });

  it("puts a sent comment back among the unsent ones only when its text changed", () => {
    const sent = { ...comment, sent: true };
    expect(saveComment([sent], sent)).toEqual([sent]);
    expect(saveComment([sent], { ...sent, text: "색도 바꿔 주세요" })).toEqual([{ ...comment, text: "색도 바꿔 주세요" }]);
  });
});

it("keeps the frozen screen and its comments in the saved drawing", () => {
  const item = { kind: "simulator", id: "s1", x: 0, y: 0, w: 320, h: 700, color: "ink", device: null, frame, comments: [comment] };
  expect(sketchItemSchema.parse(item)).toEqual(item);
});

it("keeps an Android emulator's card in the saved drawing", () => {
  const item = { kind: "simulator", id: "s1", x: 0, y: 0, w: 320, h: 700, color: "ink", device: { udid: "android:Galaxy_Z_Fold8_API_36", name: "Galaxy Z Fold8 API 36" } };
  expect(sketchItemSchema.safeParse(item).data).toEqual(item);
});

describe("receiverOf", () => {
  const box = { x: 0, y: 0, w: 10, h: 10, color: "ink" as const };
  const phone: SketchItem = { kind: "simulator", id: "s1", ...box, device: null };
  const arrow = (id: string, from: string, to: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to });
  const agent: SketchItem = { kind: "agent", id: "a1", ...box, shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: "session-a" };

  it("is the session the arrow joins, whichever way it was drawn", () => {
    expect(receiverOf("s1", [phone, arrow("l1", "s1", "session-b")])).toBe("session-b");
    expect(receiverOf("s1", [phone, arrow("l1", "session-b", "s1")])).toBe("session-b");
  });

  it("is an agent shape's session, and moves to the newest arrow", () => {
    expect(receiverOf("s1", [phone, agent, arrow("l1", "s1", "session-b"), arrow("l2", "s1", "a1")])).toBe("session-a");
  });

  it("is nobody without an arrow, or when it only points at a drawing", () => {
    expect(receiverOf("s1", [phone])).toBeNull();
    expect(receiverOf("s1", [phone, { kind: "note", id: "n1", ...box, text: "" }, arrow("l1", "s1", "n1")])).toBeNull();
  });
});

describe("a simulator's line", () => {
  const box = { x: 0, y: 0, w: 10, h: 10, color: "ink" as const };
  const phone: SketchItem = { kind: "simulator", id: "s1", ...box, device: { udid: "u", name: "iPhone Duo" } };
  const other: SketchItem = { ...phone, id: "s2" };
  const memo: SketchItem = { kind: "note", id: "n1", ...box, text: "" };
  const arrow = (id: string, from: string, to: string): SketchItem => ({ kind: "arrow", id, x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", from, to });

  it("runs from the simulator to the session whichever way it was drawn, and is no line when it joins a memo", () => {
    expect(screenLinesOf([phone, memo, arrow("l0", "s1", "n1"), arrow("l1", "session-b", "s1")])).toEqual([
      { arrowId: "l1", simulatorId: "s1", receiver: "session-b", device: "iPhone Duo", udid: "u", task: null },
    ]);
  });

  it("moves to the session joined last, and leaves other lines alone", () => {
    const items = [phone, other, memo, arrow("l0", "s1", "n1"), arrow("l1", "s1", "session-a"), arrow("l2", "s2", "session-a")];
    const next = joinScreen(items, "session-b", "s1", "l3");
    expect(screenLinesOf(next).map(({ arrowId, receiver }) => [arrowId, receiver])).toEqual([["l2", "session-a"], ["l3", "session-b"]]);
    expect(next).toContainEqual(arrow("l0", "s1", "n1"));
  });

  it("keeps its arrow when its end moves to another session", () => {
    expect(screenLinesOf(joinScreen([phone, arrow("l1", "s1", "session-a")], "s1", "session-b", "l1"))).toMatchObject([{ arrowId: "l1", receiver: "session-b" }]);
  });

  it("keeps the work written on it when its end moves, and starts blank when a new line takes its place", () => {
    const written: SketchItem = { ...arrow("l1", "s1", "session-a"), kind: "arrow", x1: 0, y1: 0, x2: 1, y2: 1, color: "ink", prompt: "로그인 화면을 고쳐 주세요" };
    expect(sketchItemSchema.parse(written)).toEqual(written);
    expect(screenLinesOf(joinScreen([phone, written], "s1", "session-b", "l1"))).toMatchObject([{ receiver: "session-b", task: "로그인 화면을 고쳐 주세요" }]);
    expect(screenLinesOf(joinScreen([phone, written], "s1", "session-b", "l2"))).toMatchObject([{ receiver: "session-b", task: null }]);
  });

  it("does not join a simulator to a memo or to another simulator", () => {
    const items = [phone, other, memo];
    expect(joinScreen(items, "s1", "n1", "l1")).toBe(items);
    expect(joinScreen(items, "s1", "s2", "l1")).toBe(items);
    expect(joinScreen(items, "session-a", "session-b", "l1")).toBe(items);
  });
});

describe("commentMessage", () => {
  it("names the device and gives each comment its words, place and close-up, under the screen it was made on", () => {
    const area = { ...comment, id: "c2", w: 0.5, h: 0.25, text: "간격이 좁아요" };
    expect(commentMessage("iPhone 18 Pro", [{ comment, crop: "/data/c1.jpg" }, { comment: area, crop: "/data/c2.jpg" }])).toBe(
      `iPhone 18 Pro 화면에 남긴 코멘트 2개예요. 이미지를 열어 보고 고쳐 주세요.

전체 화면: ${frame.path}

1. 버튼을 키워 주세요
위치: 왼쪽에서 25%, 위에서 50% 지점
가까이 본 이미지: /data/c1.jpg

2. 간격이 좁아요
위치: 왼쪽에서 25%, 위에서 50%부터 가로 50%, 세로 25% 영역
가까이 본 이미지: /data/c2.jpg`,
    );
  });
});

describe("the work written on a simulator's line", () => {
  it("tells the session which simulator it is about and how to look at it", () => {
    const text = screenTaskText({ device: "iPhone Duo", udid: "U-1" }, "  로그인 화면을 고쳐 주세요\n");
    expect(text).toContain("iPhone Duo");
    expect(text).toContain("xcrun simctl io U-1 screenshot");
    expect(text.endsWith("\n\n로그인 화면을 고쳐 주세요")).toBe(true);
  });

  it("goes along with each message about the screen, and adds nothing when there is none", () => {
    expect(withScreenTask("로그인 화면을 고쳐 주세요", "코멘트 1개")).toBe("이 시뮬레이터로 맡은 일: 로그인 화면을 고쳐 주세요\n\n코멘트 1개");
    expect(withScreenTask(null, "코멘트 1개")).toBe("코멘트 1개");
  });
});

it("marks as sent only the comments whose words are still the ones that went out", () => {
  const edited = { ...comment, id: "c2", text: "보내는 동안 고친 글" };
  expect(markSent([comment, edited], [comment, { ...edited, text: "보낸 글" }])).toEqual([{ ...comment, sent: true }, edited]);
});
