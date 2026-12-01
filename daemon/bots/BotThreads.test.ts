import { appendFile, mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handoffText } from "../../src/common/bots/thread.ts";
import { BotDb } from "./BotDb.ts";
import { BotThreads } from "./BotThreads.ts";
import { projectDirOf } from "./transcripts.ts";

const BOTS = "/data/bots";
const HOME = `${BOTS}/sia`;
const user = (uuid: string, text: string, at: string) => JSON.stringify({ type: "user", uuid, timestamp: at, message: { role: "user", content: text } });
const assistant = (uuid: string, text: string, at = "2026-12-01T05:00:01Z") =>
  JSON.stringify({ type: "assistant", uuid, timestamp: at, message: { role: "assistant", content: [{ type: "text", text }] } });
const title = (aiTitle: string) => JSON.stringify({ type: "ai-title", aiTitle });

let folder: string;
let db: BotDb;
let threads: BotThreads;

beforeEach(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "bot-thread-"));
  await mkdir(projectDirOf(HOME, folder), { recursive: true });
  db = BotDb.open(path.join(folder, "bots.db"));
  threads = new BotThreads({ openDb: () => db, botsFolder: BOTS, projectsDir: folder });
});

afterEach(async () => {
  db.close();
  await rm(folder, { recursive: true, force: true });
});

const fileOf = (id: string) => path.join(projectDirOf(HOME, folder), `${id}.jsonl`);

async function write(id: string, lines: string[], modifiedAt: number) {
  await writeFile(fileOf(id), `${lines.join("\n")}\n`);
  await utimes(fileOf(id), modifiedAt / 1000, modifiedAt / 1000);
}

describe("BotThreads", () => {
  it("lists every conversation of the bot's folder, oldest first, with its title and last write", async () => {
    await write("b", [user("u2", "둘째", "2026-12-01T06:00:00Z"), title("둘째 대화")], Date.parse("2026-12-01T06:30:00Z"));
    await write("a", [user("u1", "첫째", "2026-12-01T05:00:00Z"), assistant("a1", "응")], Date.parse("2026-12-01T05:30:00Z"));
    await write("empty", [assistant("a9", "혼자")], Date.parse("2026-12-01T07:00:00Z"));

    expect(await threads.segments("sia")).toEqual([
      { id: "a", startedAt: Date.parse("2026-12-01T05:00:00Z"), endedAt: Date.parse("2026-12-01T05:30:00Z"), cause: "person", firstPrompt: "첫째", title: null },
      { id: "b", startedAt: Date.parse("2026-12-01T06:00:00Z"), endedAt: Date.parse("2026-12-01T06:30:00Z"), cause: "person", firstPrompt: "둘째", title: "둘째 대화" },
    ]);
  });

  it("copies the person's words and the bot's answers into storage so they can be searched", async () => {
    await write("a", [user("u1", "고양이 이름은 보리예요", "2026-12-01T05:00:00Z"), assistant("a1", "보리를 기억할게요")], Date.parse("2026-12-01T05:30:00Z"));
    await threads.index("sia");
    expect((await threads.search("sia", "보리")).map(({ messageId, role }) => `${messageId}:${role}`)).toEqual(["a1:0:bot", "u1:prompt:person"]);
  });

  it("reads only what was added to a transcript since last time, and keeps the conversation's later title", async () => {
    await write("a", [user("u1", "첫 질문입니다", "2026-12-01T05:00:00Z")], Date.parse("2026-12-01T05:01:00Z"));
    await threads.index("sia");
    await appendFile(fileOf("a"), `${assistant("a1", "늦게 온 대답입니다", "2026-12-01T05:02:00Z")}\n${title("늦은 제목")}\n`);
    await utimes(fileOf("a"), Date.parse("2026-12-01T05:02:00Z") / 1000, Date.parse("2026-12-01T05:02:00Z") / 1000);
    const [segment] = await threads.segments("sia");
    expect(segment).toMatchObject({ title: "늦은 제목", endedAt: Date.parse("2026-12-01T05:02:00Z") });
    expect(await threads.search("sia", "대답입니다")).toHaveLength(1);
    expect(await threads.search("sia", "첫 질문입니다")).toHaveLength(1);
  });

  it("stores the daemon's messages without letting a search find them, and a handoff by the message it carried", async () => {
    const handoff = handoffText("wake", { kind: "excerpt", text: "- 사람: 보리 이야기" }, "보리 사진 찾아 줘");
    await write("a", [user("u1", handoff, "2026-12-01T05:00:00Z"), user("u2", "[Agent Control] Time for your hourly check (보리).", "2026-12-01T06:00:00Z")], Date.parse("2026-12-01T06:01:00Z"));
    await threads.index("sia");
    expect((await threads.search("sia", "보리")).map((hit) => hit.snippet)).toEqual(["보리 사진 찾아 줘"]);
  });

  it("is empty before the bot ever talked", async () => {
    expect(await threads.segments("nobody")).toEqual([]);
  });
});
