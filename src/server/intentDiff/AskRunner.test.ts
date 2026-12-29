import { EventEmitter } from "node:events";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { text } from "node:stream/consumers";
import { describe, expect, it, vi } from "vitest";
import type { AskEvent } from "@/common/intentDiff/types";
import { type AskChild, AskRunner, cwdFromHead, readStreamMessage, type SpawnAsk } from "./AskRunner";
import { AskStore } from "./AskStore";

function fakeChild(lines: unknown[], code = 0): AskChild {
  const emitter = new EventEmitter();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(emitter, { stdout, stderr, stdin: new PassThrough(), kill: vi.fn(() => true) });
  setTimeout(() => {
    stdout.end(lines.map((line) => (typeof line === "string" ? line : JSON.stringify(line))).join("\n") + "\n");
    stderr.end();
    stdout.on("end", () => setTimeout(() => emitter.emit("close", code), 0));
  }, 0);
  return child as unknown as AskChild;
}

async function setup(spawn: SpawnAsk) {
  const dir = await mkdtemp(path.join(tmpdir(), "ask-runner-"));
  const warn = vi.fn();
  const store = new AskStore(path.join(dir, "ask.json"), warn);
  const ids = ["thread-1", "session-1"];
  const runner = new AskRunner({
    store,
    spawn,
    warn,
    claudeBin: "claude",
    projectsDir: path.join(dir, "projects"),
    timeoutMs: 60_000,
    now: () => 100,
    newId: () => ids.shift() ?? "extra",
  });
  return { dir, store, runner, warn };
}

const input = {
  worktreePath: "/w",
  anchor: { kind: "lines" as const, file: "a.ts", startLine: 3, endLine: 3 },
  context: { label: "a.ts", planItem: null, intents: [], diff: "+x" },
  writerSessionId: null,
  chosenFresh: false,
  question: "왜?",
};

describe("readStreamMessage", () => {
  it("turns stream lines into events and the final result", () => {
    expect(readStreamMessage({ type: "stream_event", event: { delta: { type: "text_delta", text: "hi" } } }, "/w")).toEqual({
      kind: "event",
      event: { type: "text", text: "hi" },
    });
    expect(
      readStreamMessage({ type: "assistant", message: { content: [{ type: "tool_use", name: "Read", input: { file_path: "/w/a.ts" } }] } }, "/w"),
    ).toEqual({ kind: "events", events: [{ type: "tool", label: "Read a.ts" }] });
    expect(readStreamMessage({ type: "result", is_error: true, result: "" }, "/w")).toEqual({
      kind: "result",
      outcome: { answer: null, error: "답을 받지 못했어요" },
    });
  });

  it("reads the cwd from a transcript head", () => {
    expect(cwdFromHead('{"type":"x"}\n{"cwd":"/a\\\\b"}')).toBe("/a\\b");
    expect(cwdFromHead("{}")).toBeNull();
  });
});

describe("AskRunner", () => {
  it("runs claude, streams events and saves the answer", async () => {
    const spawn = vi.fn<SpawnAsk>(() =>
      fakeChild([
        "not json",
        { type: "stream_event", event: { delta: { type: "text_delta", text: "답" } } },
        { type: "result", result: "답이에요" },
      ]),
    );
    const { runner, store, warn } = await setup(spawn);
    const prepared = await runner.prepareNewThread(input);
    expect(prepared.thread.target).toEqual({ kind: "fresh", reason: "no-writer" });
    expect(prepared.args).toContain("--session-id");
    const events: AskEvent[] = [];
    await runner.run(prepared, (event) => events.push(event));
    expect(events.map((event) => event.type)).toEqual(["thread", "text", "done"]);
    expect(spawn).toHaveBeenCalledWith("claude", prepared.args, expect.objectContaining({ cwd: "/w" }));
    expect((await store.get("thread-1"))?.turns[0]).toMatchObject({ answer: "답이에요", answeredAt: 100 });
    expect(warn).toHaveBeenCalledWith("ask", expect.anything(), { line: "not json" });
  });

  it("gives a 200,000 character question on stdin, not as an argument", async () => {
    const child = fakeChild([{ type: "result", result: "답" }]);
    const received = text(child.stdin as unknown as PassThrough);
    const { runner } = await setup(vi.fn<SpawnAsk>(() => child));
    const question = "가".repeat(200_000);
    const prepared = await runner.prepareNewThread({ ...input, question });
    await runner.run(prepared, () => {});
    expect((await received).includes(question)).toBe(true);
    expect(prepared.args.some((arg) => arg.includes("가가"))).toBe(false);
  });

  it("keeps follow-ups written while the answer was streaming", async () => {
    const { runner, store } = await setup(vi.fn<SpawnAsk>(() => fakeChild([{ type: "result", result: "첫 답" }])));
    const first = await runner.prepareNewThread(input);
    await runner.run(first, () => {});
    const thread = await store.get("thread-1");
    if (!thread) throw new Error("thread missing");
    const later = runner.prepareFollowUp(thread, "그럼?");
    const other = runner.prepareFollowUp(thread, "또?");
    await Promise.all([runner.run(later, () => {}), runner.run(other, () => {})]);
    const saved = await store.get("thread-1");
    expect(saved?.turns.map((turn) => [turn.question, turn.answer])).toEqual([
      ["왜?", "첫 답"],
      ["그럼?", "첫 답"],
      ["또?", "첫 답"],
    ]);
  });

  it("marks the fixes agreed in the conversation and keeps the mark out of the answer", async () => {
    const answer = '그렇게 고칠게요. 고쳤어요.\n<agreed-fixes>{"fixes":[{"text":"src/a.ts의 load에서 빈 배열을 먼저 돌려준다","done":true}]}</agreed-fixes>';
    const { runner, store } = await setup(vi.fn<SpawnAsk>(() => fakeChild([{ type: "result", result: answer }])));
    const prepared = await runner.prepareNewThread(input);
    await runner.run(prepared, () => {});
    expect((await store.get("thread-1"))?.turns[0]).toMatchObject({
      answer: "그렇게 고칠게요. 고쳤어요.",
      fixes: [{ text: "src/a.ts의 load에서 빈 배열을 먼저 돌려준다", done: true }],
    });
  });

  it("lets the agent edit files, only after the person agrees to a fix", async () => {
    const { runner } = await setup(vi.fn<SpawnAsk>());
    const { args } = await runner.prepareNewThread(input);
    expect(args.at(args.indexOf("--tools") + 1)).toBe("Read,Grep,Glob,Edit,Write");
    expect(args.at(args.indexOf("--permission-mode") + 1)).toBe("acceptEdits");
    expect(args.at(args.indexOf("--append-system-prompt") + 1)).toContain("<agreed-fixes>");
  });

  it("forks the writer session when its transcript is found", async () => {
    const { runner, dir } = await setup(vi.fn<SpawnAsk>());
    await mkdir(path.join(dir, "projects", "-w"), { recursive: true });
    await writeFile(path.join(dir, "projects", "-w", "writer.jsonl"), '{"cwd":"/w/sub"}\n');
    const prepared = await runner.prepareNewThread({ ...input, writerSessionId: "writer" });
    expect(prepared.thread).toMatchObject({ target: { kind: "writer", sessionId: "writer" }, cwd: "/w/sub" });
    expect(prepared.args).toEqual(expect.arrayContaining(["--resume", "writer", "--fork-session"]));
  });

  it("sends every piece of code attached to a question and keeps them on the turn", async () => {
    const { runner } = await setup(vi.fn<SpawnAsk>());
    const first = await runner.prepareNewThread(input);
    expect(first.thread.turns[0]?.anchors).toEqual([input.anchor]);
    const other = { anchor: { kind: "lines" as const, file: "src/other.ts", startLine: 7, endLine: 9 }, context: { label: "src/other.ts", planItem: null, intents: [], diff: " const other = 1;" } };
    const third = { anchor: { kind: "lines" as const, file: "src/third.ts", startLine: 2, endLine: 2 }, context: { label: "src/third.ts", planItem: null, intents: [], diff: " const third = 3;" } };
    const attached = runner.prepareFollowUp(first.thread, "둘이 어떻게 이어져?", [other, third]);
    expect(attached.thread.turns.at(-1)).toMatchObject({ question: "둘이 어떻게 이어져?", anchors: [other.anchor, third.anchor] });
    const prompt = attached.prompt;
    expect(prompt).toContain("src/other.ts:7-9");
    expect(prompt).toContain("const other = 1;");
    expect(prompt).toContain("src/third.ts:2");
    expect(prompt).toContain("const third = 3;");
    expect(prompt).toContain("질문: 둘이 어떻게 이어져?");
    const plain = runner.prepareFollowUp(first.thread, "그럼?");
    expect(plain.prompt).toBe("그럼?");
    expect(plain.thread.turns.at(-1)?.anchors).toEqual([]);
  });

  it("starts a conversation about several pieces of code at once", async () => {
    const { runner } = await setup(vi.fn<SpawnAsk>());
    const extra = { anchor: { kind: "lines" as const, file: "src/b.ts", startLine: 4, endLine: 6 }, context: { label: "src/b.ts", planItem: null, intents: [], diff: " const b = 2;" } };
    const prepared = await runner.prepareNewThread({ ...input, extra: [extra] });
    expect(prepared.thread.anchor).toEqual(input.anchor);
    expect(prepared.thread.turns[0]?.anchors).toEqual([input.anchor, extra.anchor]);
    const prompt = prepared.prompt;
    expect(prompt).toContain("src/b.ts:4-6");
    expect(prompt).toContain("const b = 2;");
  });

  it("starts a conversation with nothing attached", async () => {
    const { runner } = await setup(vi.fn<SpawnAsk>());
    const prepared = await runner.prepareNewThread({ ...input, anchor: null, context: null, question: "이 브랜치에서 뭐가 남았어?" });
    expect(prepared.thread.anchor).toBeNull();
    expect(prepared.thread.turns[0]?.anchors).toEqual([]);
    const prompt = prepared.prompt;
    expect(prompt).not.toContain("위치:");
    expect(prompt).toContain("질문: 이 브랜치에서 뭐가 남았어?");
  });

  it("gives a conversation about something else only its own tools, on every question", async () => {
    const { runner } = await setup(vi.fn<SpawnAsk>());
    const device = { args: ["--tools", "Read", "--mcp-config", "{}"], opening: (_code: unknown, question: string) => question, label: "Galaxy", toolLabel: () => "누르는 중" };
    const first = await runner.prepareNewThread({ ...input, anchor: null, context: null }, device);
    expect(first.prompt).toBe("왜?");
    expect(first.thread.label).toBe("Galaxy");
    const next = runner.prepareFollowUp(first.thread, "또?", [], device);
    [first.args, next.args].forEach((args) => {
      expect(args.join(" ")).not.toMatch(/Edit|Write|acceptEdits/);
      expect(args[args.indexOf("--tools") + 1]).toBe("Read");
      expect(args).toContain("--strict-mcp-config");
    });
    const used = { type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__device__tap", input: {} }] } };
    expect(readStreamMessage(used, "/w", device.toolLabel)).toEqual({ kind: "events", events: [{ type: "tool", label: "누르는 중" }] });
  });
});
