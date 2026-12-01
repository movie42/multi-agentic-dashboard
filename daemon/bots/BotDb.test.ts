import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BotDb, type SegmentRow } from "./BotDb.ts";

let folder: string;
let db: BotDb;

const segment = (id: string, startedAt: number, extra: Partial<SegmentRow> = {}): SegmentRow => ({
  id,
  botId: "sia",
  file: `/t/${id}.jsonl`,
  startedAt,
  endedAt: startedAt + 60_000,
  cause: "person",
  firstPrompt: `${id} 첫 말`,
  title: null,
  handoff: null,
  readBytes: 0,
  fileMtime: 0,
  ...extra,
});

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bot-db-"));
  db = BotDb.open(path.join(folder, "nested", "bots.db"));
});

afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

describe("BotDb", () => {
  it("keeps a bot's conversations in order, with the handoff each one opened with", () => {
    db.saveSegment(segment("b", 2000, { handoff: "[Agent Control] Continuing…", cause: "check" }));
    db.saveSegment(segment("a", 1000));
    db.saveSegment(segment("other", 500, { botId: "kai" }));
    db.saveSegment(segment("a", 1000, { title: "PR 정리", endedAt: 9000 }));
    expect(db.segments("sia").map(({ id, title, endedAt, handoff }) => ({ id, title, endedAt, handoff }))).toEqual([
      { id: "a", title: "PR 정리", endedAt: 9000, handoff: null },
      { id: "b", title: null, endedAt: 62000, handoff: "[Agent Control] Continuing…" },
    ]);
    expect(db.segmentOfFile("/t/b.jsonl")?.id).toBe("b");
    expect(db.segmentOfFile("/t/none.jsonl")).toBeNull();
  });

  it("stores each message once even when the same lines are read again", () => {
    db.saveSegment(segment("a", 1000));
    db.addMessages([{ id: "u1:prompt", segmentId: "a", botId: "sia", at: 1000, role: "person", text: "고양이 이름은 보리예요" }]);
    db.addMessages([{ id: "u1:prompt", segmentId: "a", botId: "sia", at: 1000, role: "person", text: "고양이 이름은 보리예요" }]);
    expect(db.search("sia", "고양이")).toHaveLength(1);
  });

  it("finds Korean words inside longer words, short ones too, newest first, only for that bot", () => {
    db.saveSegment(segment("a", 1000));
    db.saveSegment(segment("k", 1000, { botId: "kai" }));
    db.addMessages([
      { id: "m1", segmentId: "a", botId: "sia", at: 1000, role: "person", text: "고양이 이름은 보리예요" },
      { id: "m2", segmentId: "a", botId: "sia", at: 2000, role: "bot", text: "보리를 MEMORY.md에 적었어요" },
      { id: "m3", segmentId: "a", botId: "sia", at: 3000, role: "bot", text: "결제 로그를 조사했어요" },
      { id: "m4", segmentId: "k", botId: "kai", at: 4000, role: "bot", text: "보리 보리" },
    ]);
    expect(db.search("sia", "보리").map((hit) => hit.messageId)).toEqual(["m2", "m1"]);
    expect(db.search("sia", "로그를 조사").map((hit) => hit.messageId)).toEqual(["m3"]);
    expect(db.search("sia", "결제 보리")).toEqual([]);
    expect(db.search("sia", "  ")).toEqual([]);
    expect(db.search("sia", '"보리예요"')).toHaveLength(1);
  });

  it("names where each hit sits and cuts the text around the match", () => {
    db.saveSegment(segment("a", 1000));
    const long = `${"앞".repeat(100)} 보리 ${"뒤".repeat(100)}`;
    db.addMessages([{ id: "m1", segmentId: "a", botId: "sia", at: 1000, role: "person", text: long }]);
    const [hit] = db.search("sia", "보리");
    expect(hit).toMatchObject({ messageId: "m1", segmentId: "a", at: 1000, role: "person" });
    expect(hit?.snippet.startsWith("…")).toBe(true);
    expect(hit?.snippet).toContain(" 보리 ");
    expect(hit?.snippet.length).toBeLessThan(100);
  });
});
