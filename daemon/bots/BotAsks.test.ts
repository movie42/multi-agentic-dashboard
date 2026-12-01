import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BotAsks, type AskRun } from "./BotAsks.ts";
import { BotDb } from "./BotDb.ts";

let folder: string;
let db: BotDb;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bot-asks-"));
  db = BotDb.open(path.join(folder, "bots.db"));
  db.saveSegment({ id: "seg", botId: "sia", file: "/t/seg.jsonl", startedAt: 1, endedAt: 2, cause: "person", firstPrompt: null, title: null, handoff: null, readBytes: 0, fileMtime: 0 });
  db.addMessages([
    { id: "m1", segmentId: "seg", botId: "sia", at: 1, role: "person", text: "환불 정책 정리해 줘" },
    { id: "m2", segmentId: "seg", botId: "sia", at: 2, role: "bot", text: "부분 환불은 7일 안에만 돼요. 전액 환불은 결제 당일만이에요." },
    { id: "m3", segmentId: "seg", botId: "sia", at: 3, role: "person", text: "고마워" },
  ]);
});

afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

function setup(answers: string[] = ["7일은 결제일부터 세요."]) {
  const runs: Array<{ args: string[]; cwd: string }> = [];
  const delivered: Array<{ botId: string; text: string }> = [];
  const counter = { clock: 100, ids: 0 };
  const run: AskRun = async (args, cwd) => {
    runs.push({ args, cwd });
    const answer = answers.shift();
    return answer === undefined ? { ok: false, error: "끊겼어요" } : { ok: true, text: answer };
  };
  const asks = new BotAsks({
    db: () => db,
    index: async () => {},
    home: (botId) => `/data/bots/${botId}`,
    run,
    deliver: async (botId, text) => void delivered.push({ botId, text }),
    now: () => (counter.clock += 1),
    newId: () => `id-${(counter.ids += 1)}`,
  });
  return { asks, runs, delivered };
}

const flagValue = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe("BotAsks", () => {
  it("asks a one-off read-only Claude about the passage, with the message and the lines around it", async () => {
    const { asks, runs } = setup();
    const thread = await asks.ask("sia", { segmentId: "seg", messageId: "m2", quote: "부분 환불은 7일 안에만", question: "7일은 언제부터 세요?" });
    await asks.settled();
    const [first] = runs;
    expect(first?.cwd).toBe("/data/bots/sia");
    expect(flagValue(first?.args ?? [], "--session-id")).not.toBe(thread.id);
    expect(flagValue(first?.args ?? [], "--tools")).toBe("Read,Grep,Glob,WebFetch,WebSearch");
    expect(first?.args).toContain("--strict-mcp-config");
    const prompt = flagValue(first?.args ?? [], "-p") ?? "";
    expect(prompt).toContain("<passage>\n부분 환불은 7일 안에만\n</passage>");
    expect(prompt).toContain("전액 환불은 결제 당일만");
    expect(prompt).toContain("사람: 환불 정책 정리해 줘");
    expect(prompt).toContain("사람: 고마워");
    expect(prompt).toContain("7일은 언제부터 세요?");
    expect(asks.list("sia")[0]?.turns).toEqual([expect.objectContaining({ question: "7일은 언제부터 세요?", answer: "7일은 결제일부터 세요." })]);
  });

  it("continues the same one-off session for a follow-up in the thread", async () => {
    const { asks, runs } = setup(["첫 답", "둘째 답"]);
    const thread = await asks.ask("sia", { segmentId: "seg", messageId: "m2", quote: "7일", question: "언제부터?" });
    await asks.settled();
    await asks.followUp("sia", thread.id, "주말도 세요?");
    await asks.settled();
    expect(flagValue(runs[1]?.args ?? [], "--resume")).toBe(flagValue(runs[0]?.args ?? [], "--session-id"));
    expect(flagValue(runs[1]?.args ?? [], "-p")).toBe("주말도 세요?");
    expect(asks.list("sia")[0]?.turns.map((turn) => turn.answer)).toEqual(["첫 답", "둘째 답"]);
  });

  it("keeps a failed run as the turn's error", async () => {
    const { asks } = setup([]);
    await asks.ask("sia", { segmentId: "seg", messageId: "m2", quote: "7일", question: "언제부터?" });
    await asks.settled();
    expect(asks.list("sia")[0]?.turns[0]).toMatchObject({ answer: null, error: "끊겼어요" });
  });

  it("drafts a conclusion in the same session, and sends the edited one to the bot with the passage and the question", async () => {
    const { asks, runs, delivered } = setup(["첫 답", "결제일부터 7일이에요."]);
    const thread = await asks.ask("sia", { segmentId: "seg", messageId: "m2", quote: "부분 환불은 7일 안에만", question: "언제부터?" });
    await asks.settled();
    const drafted = await asks.draft("sia", thread.id);
    expect(flagValue(runs[1]?.args ?? [], "--resume")).toBeTruthy();
    expect(drafted.conclusion).toBe("결제일부터 7일이에요.");
    const sent = await asks.send("sia", thread.id, "부분 환불 7일은 결제일부터 세요.");
    expect(sent.sentAt).not.toBeNull();
    expect(sent.conclusion).toBe("부분 환불 7일은 결제일부터 세요.");
    expect(delivered).toEqual([{ botId: "sia", text: expect.stringContaining("부분 환불 7일은 결제일부터 세요.") }]);
    expect(delivered[0]?.text).toContain("부분 환불은 7일 안에만");
    expect(delivered[0]?.text).toContain("언제부터?");
    expect(delivered[0]?.text.startsWith("[Agent Control]")).toBe(false);
  });

  it("lists a bot's threads oldest first, and refuses unknown threads", async () => {
    const { asks } = setup(["a", "b"]);
    await asks.ask("sia", { segmentId: "seg", messageId: "m2", quote: "x", question: "첫" });
    await asks.ask("sia", { segmentId: "seg", messageId: "m1", quote: "y", question: "둘" });
    await asks.settled();
    expect(asks.list("sia").map((thread) => thread.messageId)).toEqual(["m2", "m1"]);
    expect(asks.list("kai")).toEqual([]);
    await expect(asks.followUp("sia", "nope", "?")).rejects.toThrow();
  });
});
