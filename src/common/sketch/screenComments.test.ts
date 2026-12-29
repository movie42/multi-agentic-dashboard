import { describe, expect, it } from "vitest";
import { sketchItemSchema } from "./schema";
import { areaBetween, commentMessage, markSent, receiverOf, saveComment } from "./screenComments";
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

it("marks as sent only the comments whose words are still the ones that went out", () => {
  const edited = { ...comment, id: "c2", text: "보내는 동안 고친 글" };
  expect(markSent([comment, edited], [comment, { ...edited, text: "보낸 글" }])).toEqual([{ ...comment, sent: true }, edited]);
});
