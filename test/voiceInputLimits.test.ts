import { tmpdir } from "node:os";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_SESSION_INPUT } from "@/common/actions/limits";

const seen = vi.hoisted(() => ({
  todo: vi.fn<(request: { message: string }) => Promise<unknown>>(async () => ({ conversationId: "c", reply: "네", changes: [], failures: [] })),
  draft: vi.fn<(description: string) => Promise<unknown>>(async () => ({ id: "t" })),
  answer: vi.fn<(cwd: string, id: string, answer: string) => Promise<unknown>>(async () => ({ sessionId: "s", turn: { kind: "ask", question: "?", options: [] } })),
  create: vi.fn<() => Promise<unknown>>(async () => ({ path: "/w", name: "w" })),
  followUp: vi.fn<(thread: unknown, question: string) => unknown>(() => ({})),
  launch: vi.fn<(request: { prompt?: string }) => Promise<unknown>>(async () => ({ id: "s1" })),
  editLink: vi.fn<(id: string, prompt: string | null) => Promise<void>>(async () => {}),
  connect: vi.fn<() => Promise<void>>(async () => {}),
  input: vi.fn<(id: string, request: { text: string }) => Promise<void>>(async () => {}),
}));

vi.mock("@/server/container", () => ({
  services: () => ({
    todoAgent: { send: seen.todo },
    draftTemplate: seen.draft,
    worktreeWizard: { answer: seen.answer, create: seen.create },
    isWorktree: async () => true,
    askStore: { get: async () => ({ worktreePath: "/w" }) },
    askRunner: { prepareFollowUp: seen.followUp, run: async () => {} },
    runner: { launch: seen.launch, editLink: seen.editLink, connect: seen.connect, input: seen.input },
  }),
}));

const longest = "가".repeat(MAX_SESSION_INPUT);
const over = `${longest}가`;
const TOO_LONG = "보낼 내용이 너무 길어요 (200,001자 / 최대 200,000자)";
const ID = "0b8c1a7e-1234-4abc-8def-0123456789ab";
const origin = { repoId: "/r", repo: "r", anchorPath: tmpdir(), from: null };

const send = (POST: (request: Request) => Promise<Response>, body: unknown) => POST(new Request("http://127.0.0.1/api", { method: "POST", body: JSON.stringify(body) }));

async function refusal(response: Response): Promise<unknown> {
  expect(response.status).toBe(400);
  return ((await response.json()) as { error: unknown }).error;
}

beforeEach(() => Object.values(seen).forEach((mock) => mock.mockClear()));

describe("what a voice box can send", () => {
  it("todo agent", async () => {
    const { POST } = await import("@/server/http/routes/todos/agent");
    expect((await send(POST, { conversationId: null, message: longest })).status).toBe(200);
    expect(seen.todo.mock.calls[0]?.[0].message === longest).toBe(true);
    expect(await refusal(await send(POST, { conversationId: null, message: over }))).toBe(TOO_LONG);
    expect(await refusal(await send(POST, { conversationId: null, message: " " }))).toBe("invalid agent request");
  });

  it("template description", async () => {
    const { POST } = await import("@/server/http/routes/template-draft");
    expect((await send(POST, { description: longest })).status).toBe(200);
    expect(seen.draft.mock.calls[0]?.[0] === longest).toBe(true);
    expect(await refusal(await send(POST, { description: over }))).toBe(TOO_LONG);
    expect(await refusal(await send(POST, { description: "" }))).toBe("만들 흐름을 한 줄로 적어 주세요.");
  });

  it("worktree wizard answer and template intent", async () => {
    const { POST } = await import("@/server/http/routes/worktree-wizard");
    const plan = { name: "w", branch: "b", baseBranch: "main", parent: "none", reference: null, firstPrompt: "", summary: "" };
    expect((await send(POST, { action: "answer", origin, sessionId: ID, answer: longest })).status).toBe(200);
    expect(seen.answer.mock.calls[0]?.[2] === longest).toBe(true);
    expect(await refusal(await send(POST, { action: "answer", origin, sessionId: ID, answer: over }))).toBe(TOO_LONG);
    expect((await send(POST, { action: "create", origin, plan, template: { id: "t", intent: longest } })).status).toBe(200);
    expect(await refusal(await send(POST, { action: "create", origin, plan, template: { id: "t", intent: over } }))).toBe(TOO_LONG);
  });

  it("first request of a new worktree", async () => {
    const { planProblems } = await import("@/server/worktreeWizard/create");
    const plan = { name: "w", branch: "b", baseBranch: "main", parent: "none" as const, reference: null, firstPrompt: longest, summary: "" };
    expect(planProblems(plan)).toEqual([]);
    expect(planProblems({ ...plan, firstPrompt: over })).toEqual([TOO_LONG]);
  });

  it("diff question", async () => {
    const { POST } = await import("@/server/http/routes/intent-diff/ask");
    expect((await send(POST, { worktreePath: "/w", threadId: "t", question: longest })).status).toBe(200);
    expect(seen.followUp.mock.calls[0]?.[1] === longest).toBe(true);
    expect(await refusal(await send(POST, { worktreePath: "/w", threadId: "t", question: over }))).toBe(TOO_LONG);
    expect(await refusal(await send(POST, { worktreePath: "/w", threadId: "t", question: "" }))).toBe("질문이 비었거나 너무 길어요");
  });

  it("agent launch, connection text and question card", async () => {
    const { POST } = await import("@/server/http/routes/actions");
    expect((await send(POST, { type: "launch-agent", worktreePath: "/w", prompt: longest })).status).toBe(200);
    expect(seen.launch.mock.calls[0]?.[0].prompt === longest).toBe(true);
    expect((await send(POST, { type: "edit-link", linkId: "l", prompt: longest })).status).toBe(200);
    expect(seen.editLink.mock.calls[0]?.[1] === longest).toBe(true);
    expect((await send(POST, { type: "a2ui-action", terminalHandle: "t", surfaceId: "s", name: "n", context: { text: longest } })).status).toBe(200);
    expect(seen.input.mock.calls[0]?.[1].text.includes(longest)).toBe(true);
    expect(await refusal(await send(POST, { type: "launch-agent", worktreePath: "/w", prompt: over }))).toBe(TOO_LONG);
  });
});
