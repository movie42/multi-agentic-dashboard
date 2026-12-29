import type { ChildProcessByStdio, SpawnOptions } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { z } from "zod";
import { FIX_MARK_CLOSE, FIX_MARK_OPEN, visibleAnswer } from "@/common/intentDiff/fixMark";
import type { AskAnchor, AskAttachment, AskContext, AskEvent, AskFix, AskThread, AskTurn } from "@/common/intentDiff/types";
import type { AskStore } from "./AskStore";
import { isMissing, parseJson, type Warn } from "./report";

const HEAD_BYTES = 64 * 1024;
const MAX_DIFF = 20_000;
const STDERR_TAIL = 4000;

export const DEFAULT_PROJECTS_DIR = process.env.CLAUDE_PROJECTS_DIR ?? path.join(homedir(), ".claude", "projects");
export const DEFAULT_ASK_TIMEOUT_MS = 10 * 60_000;

const ASK_MODEL = process.env.ASK_MODEL ?? "sonnet";

const COMMON_ARGS = ["--model", ASK_MODEL, "--strict-mcp-config", "--output-format", "stream-json", "--verbose", "--include-partial-messages"];

/** What a conversation is about, and what its agent may do. */
export interface AskSetup {
  /** The tools and rules, on top of what every ask session gets. */
  args: string[];
  /** The first message, around the question. */
  opening: (attachments: AskAttachment[], question: string) => string;
  /** The conversation's name when no code gives it one. */
  label: string;
  /** How a tool reads while it runs; null keeps the tool's own name. */
  toolLabel?: (name: string) => string | null;
}

const codeSetup = (): AskSetup => ({
  args: ["--tools", "Read,Grep,Glob,Edit,Write", "--permission-mode", "acceptEdits", "--mcp-config", '{"mcpServers":{}}', "--append-system-prompt", ASK_RULES],
  opening: firstPrompt,
  label: "대화",
});

export function resolveClaudeBin(exists: (file: string) => boolean = existsSync): string {
  return (
    process.env.CLAUDE_BIN ??
    [path.join(homedir(), ".local", "bin", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"].find(exists) ??
    "claude"
  );
}

export type AskChild = ChildProcessByStdio<Writable, Readable, Readable>;
export type SpawnAsk = (command: string, args: string[], options: SpawnOptions & { cwd: string }) => AskChild;

export interface NewThreadInput {
  worktreePath: string;
  /** The first piece of code; null starts a conversation with nothing attached. */
  anchor: AskAnchor | null;
  context: AskContext | null;
  writerSessionId: string | null;
  chosenFresh: boolean;
  question: string;
  /** More code sent with the first question, from other files. */
  extra?: AskAttachment[];
}

export interface PreparedAsk {
  thread: AskThread;
  prompt: string;
  args: string[];
  toolLabel?: AskSetup["toolLabel"];
}

export interface AskOutcome {
  answer: string | null;
  error: string | null;
}

export type StreamItem =
  | { kind: "event"; event: AskEvent }
  | { kind: "events"; events: AskEvent[] }
  | { kind: "result"; outcome: AskOutcome }
  | { kind: "none" };

function isPendingTurn(turn: AskTurn, asked: AskTurn): boolean {
  return turn.askedAt === asked.askedAt && turn.question === asked.question && turn.answer === null && turn.error === null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function anchorText(anchor: AskAnchor): string {
  return anchor.startLine === anchor.endLine
    ? `${anchor.file}:${anchor.startLine}`
    : `${anchor.file}:${anchor.startLine}-${anchor.endLine}`;
}

function codeLines(anchor: AskAnchor, context: AskContext): (string | null)[] {
  const diff = context.diff.length > MAX_DIFF ? `${context.diff.slice(0, MAX_DIFF)}\n… (잘림)` : context.diff;
  return [
    `위치: \`${anchorText(anchor)}\` (${context.label})`,
    context.planItem ? `계획 항목: ${context.planItem.id} ${context.planItem.title}` : null,
    context.intents.length > 0 ? `의도 기록: ${context.intents.join(" / ")}` : null,
    "",
    "코드:",
    "```diff",
    diff,
    "```",
  ];
}

function attachmentLines(attachments: AskAttachment[]): (string | null)[] {
  return attachments.flatMap(({ anchor, context }, index) => [...(index > 0 ? [""] : []), ...codeLines(anchor, context)]);
}

/** A follow-up that brings other code into the same conversation, as the reader moves between files. */
export function attachedPrompt(attachments: AskAttachment[], question: string): string {
  return ["이번 질문에는 아래 코드가 붙어 있어요.", "", ...attachmentLines(attachments), "", `질문: ${question}`]
    .filter((line) => line !== null)
    .join("\n");
}

export function firstPrompt(attachments: AskAttachment[], question: string): string {
  if (attachments.length === 0) {
    return ["이 워크트리를 보는 사람이 묻습니다.", "코드와 저장소를 읽고 확인한 내용으로 답해 주세요.", "", `질문: ${question}`].join("\n");
  }
  return [
    "편집기에서 코드를 읽는 사람이 아래 코드에 대해 묻습니다.",
    "코드를 읽고 확인한 내용으로 답해 주세요. 이 코드를 쓴 세션이라면 그때의 의도와 이유를 함께 설명해 주세요.",
    "",
    ...attachmentLines(attachments),
    "",
    `질문: ${question}`,
  ]
    .filter((line) => line !== null)
    .join("\n");
}

/** Rules every ask session runs under, appended to its system prompt so a resumed session keeps them too. */
export const ASK_RULES = [
  "당신은 코드를 읽는 사람과 대화하는 에이전트예요.",
  "사용자가 고치자고 확정하기 전에는 파일을 고치지 말고, 바꿀 방법을 제안만 해 주세요.",
  "사용자가 고치자고 확정한 것만 Edit와 Write로 고쳐 주세요.",
  `사용자와 고치기로 합의한 목록이 생기거나 바뀌면, 답 맨 끝에 한 줄로 ${FIX_MARK_OPEN}{"fixes":[{"text":"...","done":false}]}${FIX_MARK_CLOSE} 를 붙여 주세요.`,
  "목록에는 지금까지 합의한 것을 모두 넣어요. text에는 파일과 함수 이름을 넣어 무엇을 바꿀지 한 문장으로 써요. 이 대화에서 이미 고쳤으면 done을 true로 해요.",
  "사용자가 합의를 거두면 그 항목을 빼고 다시 붙여요. 목록이 바뀌지 않았으면 붙이지 마세요.",
].join("\n");

const fixMarkSchema = z.object({ fixes: z.array(z.object({ text: z.string().trim().min(1), done: z.boolean() })) });

/** The answer without its fix mark, and the fixes the mark lists; null fixes when the answer has no readable mark. */
export function splitFixes(answer: string): { answer: string; fixes: AskFix[] | null } {
  const start = answer.lastIndexOf(FIX_MARK_OPEN);
  if (start < 0) return { answer, fixes: null };
  const end = answer.indexOf(FIX_MARK_CLOSE, start);
  const body = answer.slice(start + FIX_MARK_OPEN.length, end < 0 ? undefined : end);
  const parsed = parseJson(body);
  const mark = parsed.ok ? fixMarkSchema.safeParse(parsed.value) : null;
  return { answer: visibleAnswer(answer), fixes: mark?.success ? mark.data.fixes : null };
}

export function cwdFromHead(head: string): string | null {
  const match = head
    .split("\n")
    .map((line) => /"cwd":"((?:[^"\\]|\\.)*)"/.exec(line))
    .find((found) => found !== null);
  if (!match) return null;
  const decoded = parseJson(`"${match[1]}"`);
  return decoded.ok && typeof decoded.value === "string" ? decoded.value : null;
}

function toolLabel(block: Record<string, unknown>, cwd: string, own: AskSetup["toolLabel"]): string | null {
  if (block.type !== "tool_use" || typeof block.name !== "string") return null;
  const named = own?.(block.name);
  if (named) return named;
  const input = isRecord(block.input) ? block.input : {};
  const target = [input.file_path, input.pattern, input.path].find((value): value is string => typeof value === "string");
  const shown = target && path.isAbsolute(target) ? path.relative(cwd, target) || "." : target;
  return shown ? `${block.name} ${shown}` : block.name;
}

export function readStreamMessage(message: unknown, cwd: string, own?: AskSetup["toolLabel"]): StreamItem {
  if (!isRecord(message)) return { kind: "none" };
  if (message.type === "stream_event" && isRecord(message.event)) {
    const delta = message.event.delta;
    return isRecord(delta) && delta.type === "text_delta" && typeof delta.text === "string"
      ? { kind: "event", event: { type: "text", text: delta.text } }
      : { kind: "none" };
  }
  if (message.type === "assistant" && isRecord(message.message) && Array.isArray(message.message.content)) {
    const events = message.message.content
      .map((block: unknown) => (isRecord(block) ? toolLabel(block, cwd, own) : null))
      .filter((label): label is string => label !== null)
      .map((label): AskEvent => ({ type: "tool", label }));
    return { kind: "events", events };
  }
  if (message.type === "result") {
    const text = typeof message.result === "string" ? message.result : "";
    return {
      kind: "result",
      outcome: message.is_error === true ? { answer: null, error: text || "답을 받지 못했어요" } : { answer: text, error: null },
    };
  }
  return { kind: "none" };
}

export interface AskRunnerDeps {
  store: AskStore;
  spawn: SpawnAsk;
  warn: Warn;
  claudeBin: string;
  projectsDir: string;
  timeoutMs: number;
  now?: () => number;
  newId?: () => string;
}

export class AskRunner {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly deps: AskRunnerDeps) {
    this.now = deps.now ?? Date.now;
    this.newId = deps.newId ?? randomUUID;
  }

  async sessionCwd(sessionId: string): Promise<string | null> {
    const { projectsDir } = this.deps;
    const dirs = await readdir(projectsDir, { withFileTypes: true }).catch((error: unknown) => {
      if (!isMissing(error)) this.deps.warn("ask", error, { projectsDir });
      return [];
    });
    const candidates = dirs.filter((dir) => dir.isDirectory()).map((dir) => path.join(projectsDir, dir.name, `${sessionId}.jsonl`));
    for (const file of candidates) {
      const info = await stat(file).catch((error: unknown) => {
        if (!isMissing(error)) this.deps.warn("ask", error, { file });
        return null;
      });
      if (!info) continue;
      return this.readHeadCwd(file);
    }
    return null;
  }

  async prepareNewThread(input: NewThreadInput, setup: AskSetup = codeSetup()): Promise<PreparedAsk> {
    const writerCwd = input.writerSessionId ? await this.sessionCwd(input.writerSessionId) : null;
    const writer = input.writerSessionId && writerCwd ? input.writerSessionId : null;
    const now = this.now();
    const attachments = [...(input.anchor && input.context ? [{ anchor: input.anchor, context: input.context }] : []), ...(input.extra ?? [])];
    const [first] = attachments;
    const thread: AskThread = {
      id: this.newId(),
      worktreePath: input.worktreePath,
      anchor: first?.anchor ?? null,
      label: first?.context.label ?? setup.label,
      target: writer
        ? { kind: "writer", sessionId: writer }
        : { kind: "fresh", reason: input.chosenFresh ? "chosen" : input.writerSessionId ? "writer-gone" : "no-writer" },
      sessionId: this.newId(),
      cwd: writerCwd ?? input.worktreePath,
      turns: [{ question: input.question, anchors: attachments.map((item) => item.anchor), answer: null, error: null, askedAt: now, answeredAt: null }],
      createdAt: now,
      updatedAt: now,
    };
    const prompt = setup.opening(attachments, input.question);
    const resume = writer ? ["--resume", writer, "--fork-session"] : [];
    return { thread, prompt, args: ["-p", ...resume, "--session-id", thread.sessionId, ...COMMON_ARGS, ...setup.args], toolLabel: setup.toolLabel };
  }

  prepareFollowUp(thread: AskThread, question: string, attachments: AskAttachment[] = [], setup: AskSetup = codeSetup()): PreparedAsk {
    const now = this.now();
    const turn: AskTurn = { question, anchors: attachments.map((item) => item.anchor), answer: null, error: null, askedAt: now, answeredAt: null };
    const prompt = attachments.length > 0 ? attachedPrompt(attachments, question) : question;
    return {
      thread: { ...thread, turns: [...thread.turns, turn], updatedAt: now },
      prompt,
      args: ["-p", "--resume", thread.sessionId, ...COMMON_ARGS, ...setup.args],
      toolLabel: setup.toolLabel,
    };
  }

  async run(prepared: PreparedAsk, emit: (event: AskEvent) => void): Promise<void> {
    const asked = prepared.thread.turns.at(-1);
    if (!asked) throw new Error("물어볼 질문이 없어요");
    const [appended] = await this.deps.store.update([prepared.thread.id], (current) => ({
      ...current,
      turns: [...current.turns, asked],
      updatedAt: prepared.thread.updatedAt,
    }));
    const saved = appended ?? (await this.deps.store.save(prepared.thread));
    emit({ type: "thread", thread: saved });
    const outcome = await this.runClaude(prepared, saved.cwd, emit);
    const marked = outcome.answer === null ? null : splitFixes(outcome.answer);
    const answered = { ...outcome, answer: marked?.answer ?? outcome.answer, ...(marked?.fixes ? { fixes: marked.fixes } : {}) };
    if (marked && !marked.fixes && outcome.answer?.includes(FIX_MARK_OPEN)) {
      this.deps.warn("ask", new Error("fix mark unreadable"), { threadId: saved.id, answer: outcome.answer.slice(-300) });
    }
    const [finished = saved] = await this.deps.store.update([saved.id], (current) => ({
      ...current,
      turns: current.turns.map((turn) => (isPendingTurn(turn, asked) ? { ...turn, ...answered, answeredAt: this.now() } : turn)),
      updatedAt: this.now(),
    }));
    emit(outcome.error ? { type: "error", error: outcome.error, thread: finished } : { type: "done", thread: finished });
  }

  private async readHeadCwd(file: string): Promise<string | null> {
    const handle = await open(file, "r");
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
      return cwdFromHead(buffer.subarray(0, bytesRead).toString("utf8"));
    } finally {
      await handle.close();
    }
  }

  private runClaude({ args, prompt, toolLabel: own }: PreparedAsk, cwd: string, emit: (event: AskEvent) => void): Promise<AskOutcome> {
    return new Promise<AskOutcome>((resolve) => {
      const child = this.deps.spawn(this.deps.claudeBin, args, { cwd, stdio: ["pipe", "pipe", "pipe"] });
      child.stdin.on("error", (error: Error) => this.deps.warn("ask", error, { cwd }));
      child.stdin.end(prompt);
      const timer = setTimeout(() => child.kill("SIGTERM"), this.deps.timeoutMs);
      /* eslint-disable no-restricted-syntax -- child process stream buffers */
      let buffer = "";
      let stderr = "";
      let result: AskOutcome | null = null;
      /* eslint-enable no-restricted-syntax */

      const handleLine = (line: string) => {
        const parsed = parseJson(line);
        if (!parsed.ok) {
          this.deps.warn("ask", parsed.error, { line: line.slice(0, 200) });
          return;
        }
        const item = readStreamMessage(parsed.value, cwd, own);
        if (item.kind === "event") emit(item.event);
        else if (item.kind === "events") item.events.forEach(emit);
        else if (item.kind === "result") result = item.outcome;
      };

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        buffer += chunk;
        // eslint-disable-next-line no-restricted-syntax -- child process stream buffers
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf("\n");
          if (line) handleLine(line);
        }
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        stderr = (stderr + chunk).slice(-STDERR_TAIL);
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        resolve({ answer: null, error: `claude를 실행하지 못했어요: ${error.message}` });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (result) return resolve(result);
        console.error("[ask] claude exited without a result", code, stderr);
        resolve({ answer: null, error: stderr.trim().split("\n").pop() || `claude가 답 없이 끝났어요 (코드 ${code})` });
      });
    });
  }
}
