import { mkdtemp, rm, writeFile, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chatItemsOf } from "../../src/server/sessions/activitySteps.ts";
import { handoffText } from "../../src/common/bots/thread.ts";
import { messagesIn, readNewLines, segmentFacts, titleIn } from "./threadLines.ts";

const user = (uuid: string, content: unknown, at = "2026-12-01T05:00:00Z", extra: Record<string, unknown> = {}) =>
  JSON.stringify({ type: "user", uuid, timestamp: at, message: { role: "user", content }, ...extra });
const assistant = (uuid: string, content: unknown[], at = "2026-12-01T05:00:01Z") => JSON.stringify({ type: "assistant", uuid, timestamp: at, message: { role: "assistant", content } });
const text = (value: string) => ({ type: "text", text: value });

describe("segmentFacts", () => {
  it("reads when a conversation started, why, and the first thing a person said in it", () => {
    const lines = [user("u1", "[Agent Control] Time for your hourly check (x)."), assistant("a1", [text("정리했어요")]), user("u2", "고마워", "2026-12-01T05:10:00Z")];
    expect(segmentFacts(lines)).toEqual({ startedAt: Date.parse("2026-12-01T05:00:00Z"), cause: "check", firstPrompt: "고마워", handoff: null });
  });

  it("keeps the handoff a conversation opened with, and finds the person's message inside it", () => {
    const opening = handoffText("wake", { kind: "excerpt", text: "- 사람: 옛날" }, "회의 뭐였지?");
    expect(segmentFacts([user("u1", opening)])).toMatchObject({ cause: "person", firstPrompt: "회의 뭐였지?", handoff: opening });
  });

  it("skips a transcript nobody spoke in, and lines that only carry tags", () => {
    expect(segmentFacts([assistant("a1", [text("혼자")]), user("u1", "<system-reminder>x</system-reminder>")])).toBeNull();
  });
});

describe("messagesIn", () => {
  it("keeps what a person said, the bot's answers and daemon notices, a handoff by the message it carried", () => {
    const lines = [
      user("u1", handoffText("wake", { kind: "excerpt", text: "- 사람: 옛날" }, "회의 뭐였지?")),
      assistant("a1", [{ type: "tool_use", id: "t1", name: "Read", input: {} }]),
      user("u2", [{ type: "tool_result", tool_use_id: "t1", content: "파일" }]),
      assistant("a2", [{ type: "thinking", thinking: "속으로" }, text("세 시예요")]),
      user("u3", "[Agent Control] Time for your hourly check (x)."),
      user("u4", "숨김", undefined, { isMeta: true }),
    ];
    expect(messagesIn(lines, "seg", "sia").map(({ id, role, text: body }) => `${id}|${role}|${body}`)).toEqual([
      "u1:prompt|person|회의 뭐였지?",
      "a2:1|bot|세 시예요",
      "u3:prompt|notice|[Agent Control] Time for your hourly check (x).",
    ]);
  });

  it("uses the same ids the chat gives the same messages, so threads and reports attach to what the screen shows", () => {
    const lines = [
      user("u1", "첫 질문"),
      assistant("a1", [text("앞 생각"), { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }]),
      user("u2", [{ type: "tool_result", tool_use_id: "t1", content: "ok" }]),
      assistant("a2", [text("답이에요")]),
      user("u3", [text("배열로 온 질문")]),
    ];
    const chatIds = chatItemsOf(lines).filter((step) => step.kind === "prompt" || step.kind === "text").map((step) => step.id);
    expect(messagesIn(lines, "seg", "sia").map((message) => message.id)).toEqual(chatIds);
  });
});

describe("titleIn", () => {
  it("takes the last title in the lines, a person's own over Claude's", () => {
    expect(titleIn([JSON.stringify({ type: "ai-title", aiTitle: "첫 제목" }), JSON.stringify({ type: "ai-title", aiTitle: "둘째 제목" })])).toBe("둘째 제목");
    expect(titleIn([JSON.stringify({ type: "custom-title", customTitle: "내 제목" }), JSON.stringify({ type: "ai-title", aiTitle: "나중 제목" })])).toBe("내 제목");
    expect(titleIn([user("u1", "x")])).toBeNull();
  });
});

describe("readNewLines", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "thread-lines-"));
  });
  afterEach(async () => {
    await rm(folder, { recursive: true, force: true });
  });

  it("reads complete lines from where it stopped, leaving a half-written last line for next time", async () => {
    const file = path.join(folder, "a.jsonl");
    await writeFile(file, "하나\n둘\n셋");
    const first = await readNewLines(file, 0);
    expect(first.lines).toEqual(["하나", "둘"]);
    await appendFile(file, "째\n넷\n");
    const second = await readNewLines(file, first.resumeAt);
    expect(second.lines).toEqual(["셋째", "넷"]);
    expect((await readNewLines(file, second.resumeAt)).lines).toEqual([]);
  });
});
