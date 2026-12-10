import { queryOptions } from "@tanstack/react-query";
import { askThreadsOf, isAsking, type AskThread } from "@/common/bots/ask";
import { searchHitsOf, segmentsOf, workerNamesOf, type BotSegment, type ThreadSearchHit, type WorkerName } from "@/common/bots/thread";
import { botOf, botsOf, type BotDefinition } from "@/common/bots/types";
import { errorField } from "@/client/shared/api/json";
import { RUNNER_HTTP } from "./runnerApi";

export const botKeys = {
  all: ["bots"] as const,
  thread: (id: string) => ["bots", id, "thread"] as const,
  search: (id: string, query: string) => ["bots", id, "thread", "search", query] as const,
  asks: (id: string) => ["bots", id, "asks"] as const,
  workers: (id: string) => ["bots", id, "workers"] as const,
};

/** The work the bot handed to each conductor, so its chat names a report after the card. */
export function botWorkersQueryOptions(id: string) {
  return queryOptions({
    queryKey: botKeys.workers(id),
    queryFn: async (): Promise<WorkerName[]> => workerNamesOf(await call(`/bots/${encodeURIComponent(id)}/workers`)),
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

const ASKING_POLL_MS = 2_000;
const ASKS_POLL_MS = 15_000;

/** Side-question threads on the bot's chat; looked at often while one is waiting for its answer. */
export function botAsksQueryOptions(id: string) {
  return queryOptions({
    queryKey: botKeys.asks(id),
    queryFn: async (): Promise<AskThread[]> => askThreadsOf(await call(`/bots/${encodeURIComponent(id)}/asks`)),
    refetchInterval: (query) => ((query.state.data ?? []).some(isAsking) ? ASKING_POLL_MS : ASKS_POLL_MS),
    refetchOnWindowFocus: false,
    retry: false,
  });
}

async function askCall(path: string, body: unknown): Promise<AskThread> {
  const [thread] = askThreadsOf(await call(path, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) }));
  if (!thread) throw new Error("꼬리질문 답을 읽지 못했어요.");
  return thread;
}

/** Asks about a passage of one chat message; the answer arrives in the thread a moment later. */
export function askAboutPassage(id: string, input: { segmentId: string; messageId: string; quote: string; question: string }): Promise<AskThread> {
  return askCall(`/bots/${encodeURIComponent(id)}/asks`, input);
}

export function followUpAsk(id: string, askId: string, question: string): Promise<AskThread> {
  return askCall(`/bots/${encodeURIComponent(id)}/asks/${encodeURIComponent(askId)}/turns`, { question });
}

/** Has the thread's own session write a conclusion for the person to edit before sending. */
export function draftAskConclusion(id: string, askId: string): Promise<AskThread> {
  return askCall(`/bots/${encodeURIComponent(id)}/asks/${encodeURIComponent(askId)}/draft`, {});
}

/** Sends the conclusion into the bot's own conversation, with the passage and the question. */
export function sendAskConclusion(id: string, askId: string, text: string): Promise<AskThread> {
  return askCall(`/bots/${encodeURIComponent(id)}/asks/${encodeURIComponent(askId)}/send`, { text });
}

/** Past messages of the bot holding every word of `query`, newest first; nothing is asked while the query is empty. */
export function botThreadSearchQueryOptions(id: string, query: string) {
  return queryOptions({
    queryKey: botKeys.search(id, query.trim()),
    queryFn: async (): Promise<ThreadSearchHit[]> => searchHitsOf(await call(`/bots/${encodeURIComponent(id)}/thread/search?q=${encodeURIComponent(query.trim())}`)),
    enabled: query.trim().length > 0,
    staleTime: 30_000,
    retry: false,
  });
}

const THREAD_POLL_MS = 10_000;

/** Every conversation of the bot, oldest first, from the daemon's database; looked at again now and then so a fresh one shows up. */
export function botThreadQueryOptions(id: string) {
  return queryOptions({
    queryKey: botKeys.thread(id),
    queryFn: async (): Promise<BotSegment[]> => segmentsOf(await call(`/bots/${encodeURIComponent(id)}/thread`)),
    refetchInterval: THREAD_POLL_MS,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

const JSON_HEADERS = { "Content-Type": "application/json" };

async function call(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${RUNNER_HTTP}${path}`, { cache: "no-store", ...init }).catch((error: unknown) => {
    console.error("[bots] request failed", path, error);
    throw new Error("세션 러너 데몬에 연결하지 못했어요.");
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(errorField(body) ?? `세션 러너가 ${response.status}로 응답했어요.`);
  return body;
}

export async function fetchBots(): Promise<BotDefinition[]> {
  return botsOf(await call("/bots"));
}

export function botsQueryOptions() {
  return queryOptions({ queryKey: botKeys.all, queryFn: fetchBots, retry: false, refetchOnWindowFocus: true });
}

export async function saveBot(bot: BotDefinition): Promise<BotDefinition> {
  const body = await call("/bots", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(bot) });
  const saved = botOf(typeof body === "object" && body !== null && "bot" in body ? body.bot : null);
  if (!saved) throw new Error("저장한 봇 설정을 읽지 못했어요.");
  return saved;
}

/**
 * Sends words to the bot: to its open session when it is awake, otherwise it wakes in a new
 * conversation with them as the first request. `projects` are the folders it may open workers in.
 */
export async function wakeBot(id: string, request: { prompt: string; projects: string[] }): Promise<void> {
  await call(`/bots/${encodeURIComponent(id)}/wake`, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify({ prompt: request.prompt, projects: request.projects, knownProjects: request.projects }),
  });
}

/** Hands a to-do card to the sia named as its assignee. */
export async function dispatchCard(cardId: string): Promise<string> {
  const body = await call("/cards/dispatch", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ cardId }) });
  return typeof body === "object" && body !== null && "message" in body && typeof body.message === "string" ? body.message : "맡겼어요";
}

/** Wakes the bot to read its registered Slack channels now, and the person's DMs while its test switch is on. */
export async function checkBotNow(id: string): Promise<void> {
  await call(`/bots/${encodeURIComponent(id)}/check`, { method: "POST", headers: JSON_HEADERS, body: "{}" });
}

/** Makes another sia; the daemon refuses a taken id. */
/** Hands a to-do card to the sia the person picked; she becomes its assignee. */
export async function dispatchCardTo(botId: string, cardId: string): Promise<string> {
  const body = await call(`/bots/${encodeURIComponent(botId)}/dispatch`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ cardId }) });
  return typeof body === "object" && body !== null && "message" in body && typeof body.message === "string" ? body.message : "맡겼어요";
}

export async function createBot(bot: BotDefinition): Promise<BotDefinition> {
  const body = await call("/bots/new", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify(bot) });
  const made = botOf(typeof body === "object" && body !== null && "bot" in body ? body.bot : null);
  if (!made) throw new Error("만든 시아를 읽지 못했어요.");
  return made;
}

export async function removeBot(id: string): Promise<void> {
  await call(`/bots/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** The app-wide limit on sessions sias open; null while it is off. */
export async function fetchTotalLimit(): Promise<number | null> {
  const body = await call("/bots/limits");
  return typeof body === "object" && body !== null && "totalLimit" in body && typeof body.totalLimit === "number" ? body.totalLimit : null;
}

export async function saveTotalLimit(totalLimit: number | null): Promise<void> {
  await call("/bots/limits", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ totalLimit }) });
}
