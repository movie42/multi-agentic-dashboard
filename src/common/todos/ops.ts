import { z } from "zod";
import { BOT_ID_PATTERN } from "../bots/types";
import { SESSION_ID } from "../sessions/limits";
import {
  ensureInbox,
  NEW_CARD_FIELDS,
  rememberDismissed,
  restoreCard,
  createColumn,
  createStatus,
  deleteColumn,
  deleteStatus,
  moveCard,
  reorderColumns,
  reorderStatuses,
  setColumnStatuses,
  statusOf,
  suggestDone,
  TodoRuleError,
  updateCard,
  updateColumn,
  updateStatus,
} from "./board";
import { parseJiraUrl } from "./jira";
import { parseCardLink } from "./links";
import {
  TODO_ACTIVITY_LIMIT,
  TODO_DESCRIPTION_LIMIT,
  TODO_LINE_LIMIT,
  TODO_MEMO_LIMIT,
  TODO_NAME_LIMIT,
  TODO_TITLE_LIMIT,
} from "./schema";
import { addDays, carryOverCards, carryOverDay, dayOf, daysBetween, isTodoDay } from "./sprint";
import {
  INBOX_STATUS_ID,
  TODO_CARD_KINDS,
  TODO_STATUS_COLORS,
  type TodoActivity,
  type TodoActor,
  type TodoBoard,
  type TodoCard,
  type TodoJira,
  type TodoLink,
} from "./types";

const id = z.string().min(1).max(100);
const absolutePath = z.string().refine((value) => value.startsWith("/"), "absolute path required");
const sessionId = z.string().regex(SESSION_ID);
const title = z
  .string()
  .max(TODO_TITLE_LIMIT)
  .refine((value) => value.trim().length > 0 && !/[\r\n]/.test(value));
const name = z
  .string()
  .max(TODO_NAME_LIMIT)
  .refine((value) => value.trim().length > 0 && !/[\r\n]/.test(value));
const dueDate = z.string().refine(isTodoDay, "YYYY-MM-DD calendar day required").nullable();
const description = z.string().max(TODO_DESCRIPTION_LIMIT).refine((value) => !/[\r\n]/.test(value));
/** A brief is a few lines, never a document of its own. */
const BRIEF_LIMIT = 1000;

const line = z
  .string()
  .max(TODO_LINE_LIMIT)
  .refine((value) => value.trim().length > 0 && !/[\r\n]/.test(value));
const httpUrl = z.string().max(2000).refine((value) => /^https?:\/\//.test(value), "http(s) url required");

export const todoOpSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("card-create"),
    title,
    memo: z.string().max(TODO_MEMO_LIMIT).optional(),
    statusId: id.optional(),
    repo: z.string().nullable().optional(),
    worktreePath: absolutePath.nullable().optional(),
    sessionIds: z.array(sessionId).max(50).optional(),
    dueDate: dueDate.optional(),
    startDate: dueDate.optional(),
  }),
  z.object({
    type: z.literal("card-update"),
    cardId: id,
    title: title.optional(),
    memo: z.string().max(TODO_MEMO_LIMIT).optional(),
    jiraUrls: z.array(z.string().max(2000)).max(20).optional(),
    linkUrls: z.array(z.string().max(2000)).max(30).optional(),
    repo: z.string().nullable().optional(),
    worktreePath: absolutePath.nullable().optional(),
    dueDate: dueDate.optional(),
    startDate: dueDate.optional(),
    assignee: z.union([z.literal("me"), z.string().regex(BOT_ID_PATTERN)]).nullable().optional(),
    kind: z.enum(TODO_CARD_KINDS).nullable().optional(),
  }),
  z.object({ type: z.literal("card-restore"), cardId: id }),
  z.object({
    type: z.literal("card-move"),
    cardId: id,
    statusId: id,
    source: z.enum(["user", "agent", "sia"]).optional(),
    /** The person told 시아 to make this move; only read when the source is "sia". */
    personAsked: z.boolean().optional(),
  }),
  z.object({ type: z.literal("card-activity"), cardId: id, text: line, sessionId: sessionId.optional(), url: httpUrl.optional() }),
  z.object({ type: z.literal("card-now"), cardId: id, text: line.nullable() }),
  z.object({ type: z.literal("brief-set"), text: z.string().trim().min(1).max(BRIEF_LIMIT).nullable() }),
  z.object({
    type: z.literal("card-propose"),
    title,
    reason: line,
    url: httpUrl.optional(),
    memo: z.string().max(TODO_MEMO_LIMIT).optional(),
  }),
  z.object({ type: z.literal("card-suggest-done"), cardId: id }),
  z.object({ type: z.literal("card-delete"), cardId: id }),
  z.object({ type: z.literal("card-hide"), cardId: id, hidden: z.boolean() }),
  z.object({ type: z.literal("card-launch"), cardId: id }),
  z.object({ type: z.literal("session-attach"), cardId: id, sessionId }),
  z.object({ type: z.literal("session-detach"), cardId: id, sessionId }),
  z.object({ type: z.literal("status-create"), name, description: description.optional(), columnId: id.optional() }),
  z.object({
    type: z.literal("status-update"),
    statusId: id,
    name: name.optional(),
    description: description.optional(),
    next: z.array(id).max(50).optional(),
    color: z.enum(TODO_STATUS_COLORS).optional(),
  }),
  z.object({ type: z.literal("status-delete"), statusId: id, moveTo: id.optional() }),
  z.object({ type: z.literal("status-reorder"), statusIds: z.array(id).max(50) }),
  z.object({ type: z.literal("column-create"), name }),
  z.object({
    type: z.literal("column-update"),
    columnId: id,
    name: name.optional(),
    hidden: z.boolean().optional(),
    statusIds: z.array(id).max(50).optional(),
  }),
  z.object({ type: z.literal("column-delete"), columnId: id, moveStatusesTo: id.optional() }),
  z.object({ type: z.literal("column-reorder"), columnIds: z.array(id).max(50) }),
  z.object({ type: z.literal("settings-update"), weekStartsOn: z.number().int().min(0).max(6) }),
  z.object({ type: z.literal("cards-carry-over"), cardIds: z.array(id).max(500).optional() }),
]);

export type TodoOp = z.infer<typeof todoOpSchema>;

export interface TodoOpContext {
  now: number;
  newId: () => string;
  /** Who sent the op; written on the activity lines it adds. Defaults to me. */
  actor?: TodoActor;
}

export interface TodoOpResult {
  board: TodoBoard;
  createdId?: string;
}

function parseJiraUrls(urls: readonly string[]): TodoJira[] {
  return urls
    .filter((url) => url.trim())
    .map((url) => parseJiraUrl(url) ?? fail(`지라 이슈 주소가 아니에요: ${url}`))
    .filter((jira, index, all) => all.findIndex((each) => each.key === jira.key) === index);
}

function parseLinkUrls(urls: readonly string[]): TodoLink[] {
  return urls
    .filter((url) => url.trim())
    .map((url) => {
      const parsed = parseCardLink(url);
      if (!parsed) fail(`링크 주소가 아니에요: ${url}`);
      if (parsed.type === "jira") fail(`지라 이슈는 지라 칸에 붙여 주세요: ${url}`);
      return parsed.link;
    })
    .filter((link, index, all) => all.findIndex((each) => each.url === link.url) === index);
}

function fail(message: string): never {
  throw new TodoRuleError(message);
}

function requireSpan(card: Pick<TodoCard, "startDate" | "dueDate">): void {
  if (card.startDate !== null && card.dueDate !== null && card.startDate > card.dueDate) fail("시작일이 마감일보다 늦어요");
}

function cardOf(board: TodoBoard, cardId: string): TodoCard {
  return board.cards.find((card) => card.id === cardId) ?? fail("카드를 찾을 수 없어요");
}

/** Appends lines to a card's activity, keeping only the latest `TODO_ACTIVITY_LIMIT`. */
export function withActivity(card: TodoCard, lines: readonly TodoActivity[]): TodoCard {
  if (lines.length === 0) return card;
  return { ...card, activity: [...card.activity, ...lines].slice(-TODO_ACTIVITY_LIMIT) };
}

export function applyTodoOp(board: TodoBoard, op: TodoOp, { now, newId, actor = "user" }: TodoOpContext): TodoOpResult {
  switch (op.type) {
    case "card-create": {
      const statusId = op.statusId ?? board.statuses[0]?.id ?? fail("상태 목록이 비어 있어요");
      if (!statusOf(board, statusId)) fail("상태를 찾을 수 없어요");
      const cardId = newId();
      const sessionIds = op.sessionIds ?? [];
      requireSpan({ startDate: op.startDate ?? null, dueDate: op.dueDate ?? null });
      const card: TodoCard = {
        id: cardId,
        title: op.title.trim(),
        memo: op.memo ?? "",
        statusId,
        jira: [],
        links: [],
        sessionIds,
        ignoredSessionIds: [],
        repo: op.repo ?? null,
        worktreePath: op.worktreePath ?? null,
        hidden: false,
        agentMovedAt: null,
        doneSuggestedAt: null,
        pendingLaunch: null,
        doneAt: board.statuses.at(-1)?.id === statusId ? now : null,
        archivedAt: null,
        origin: null,
        dueDate: op.dueDate ?? null,
        startDate: op.startDate ?? null,
        jiraParent: null,
        jiraParentChecked: false,
        ...NEW_CARD_FIELDS,
        createdAt: now,
        updatedAt: now,
      };
      const others = board.cards.map((each) => detachSessions(each, sessionIds, now));
      return { board: { ...board, cards: [...others, card] }, createdId: cardId };
    }
    case "card-update": {
      const patch: Partial<TodoCard> = {
        ...(op.title !== undefined && { title: op.title.trim() }),
        ...(op.memo !== undefined && { memo: op.memo }),
        ...(op.jiraUrls !== undefined && { jira: parseJiraUrls(op.jiraUrls) }),
        ...(op.linkUrls !== undefined && { links: parseLinkUrls(op.linkUrls) }),
        ...(op.repo !== undefined && { repo: op.repo }),
        ...(op.worktreePath !== undefined && { worktreePath: op.worktreePath }),
        ...(op.dueDate !== undefined && { dueDate: op.dueDate }),
        ...(op.startDate !== undefined && { startDate: op.startDate }),
        ...(op.assignee !== undefined && { assignee: op.assignee }),
        ...(op.kind !== undefined && { kind: op.kind }),
      };
      const before = board.cards.find((card) => card.id === op.cardId);
      if (before) requireSpan({ ...before, ...patch });
      return { board: updateCard(board, op.cardId, patch, now) };
    }
    case "card-activity": {
      const card = cardOf(board, op.cardId);
      const entry: TodoActivity = { at: now, actor, text: op.text.trim(), sessionId: op.sessionId ?? null, url: op.url ?? null };
      return { board: updateCard(board, card.id, { activity: withActivity(card, [entry]).activity }, now) };
    }
    case "brief-set":
      return { board: { ...board, brief: op.text === null ? null : { text: op.text, at: now } } };
    case "card-now":
      return { board: updateCard(board, op.cardId, { nowLine: op.text === null ? null : { text: op.text.trim(), at: now } }, now) };
    case "card-restore":
      return { board: restoreCard(board, op.cardId, now) };
    case "card-move": {
      const from = cardOf(board, op.cardId).statusId;
      const moved = moveCard(board, op.cardId, op.statusId, now, op.source ?? "user", op.personAsked);
      if (op.source !== "sia" || !op.personAsked || from === op.statusId) return { board: moved };
      const entry: TodoActivity = { at: now, actor, text: "사람이 지시해서 옮김", sessionId: null, url: null };
      return { board: { ...moved, cards: moved.cards.map((card) => (card.id === op.cardId ? withActivity(card, [entry]) : card)) } };
    }
    case "card-suggest-done":
      return { board: suggestDone(board, op.cardId, now) };
    case "card-delete": {
      const card = cardOf(board, op.cardId);
      const remembered = rememberDismissed(board, card);
      return { board: { ...remembered, cards: remembered.cards.filter((each) => each.id !== op.cardId) } };
    }
    case "card-propose":
      return proposeCard(board, op, { now, newId, actor });
    case "card-hide":
      return { board: updateCard(board, op.cardId, { hidden: op.hidden }, now) };
    case "card-launch": {
      const card = cardOf(board, op.cardId);
      if (!card.worktreePath) fail("카드에 워크트리를 먼저 골라 주세요");
      return { board: updateCard(board, op.cardId, { pendingLaunch: { worktreePath: card.worktreePath, at: now } }, now) };
    }
    case "session-attach": {
      const target = cardOf(board, op.cardId);
      const cards = board.cards.map((card) =>
        card.id === target.id
          ? {
              ...card,
              sessionIds: card.sessionIds.includes(op.sessionId) ? card.sessionIds : [...card.sessionIds, op.sessionId],
              ignoredSessionIds: card.ignoredSessionIds.filter((each) => each !== op.sessionId),
              updatedAt: now,
            }
          : detachSessions(card, [op.sessionId], now),
      );
      return { board: { ...board, cards } };
    }
    case "session-detach": {
      const card = cardOf(board, op.cardId);
      return {
        board: updateCard(
          board,
          card.id,
          {
            sessionIds: card.sessionIds.filter((each) => each !== op.sessionId),
            ignoredSessionIds: [...new Set([...card.ignoredSessionIds, op.sessionId])],
          },
          now,
        ),
      };
    }
    case "status-create": {
      const statusId = newId();
      return { board: createStatus(board, { id: statusId, name: op.name.trim(), description: op.description?.trim(), columnId: op.columnId }), createdId: statusId };
    }
    case "status-update":
      return { board: updateStatus(board, op.statusId, {
        ...(op.name !== undefined && { name: op.name.trim() }),
        ...(op.description !== undefined && { description: op.description.trim() }),
        ...(op.next !== undefined && { next: op.next }),
        ...(op.color !== undefined && { color: op.color }),
      }) };
    case "status-delete":
      return { board: deleteStatus(board, op.statusId, op.moveTo, now) };
    case "status-reorder":
      return { board: reorderStatuses(board, op.statusIds) };
    case "column-create": {
      const columnId = newId();
      return { board: createColumn(board, { id: columnId, name: op.name.trim() }), createdId: columnId };
    }
    case "column-update": {
      const renamed = updateColumn(board, op.columnId, {
        ...(op.name !== undefined && { name: op.name.trim() }),
        ...(op.hidden !== undefined && { hidden: op.hidden }),
      });
      return { board: op.statusIds ? setColumnStatuses(renamed, op.columnId, op.statusIds) : renamed };
    }
    case "column-delete":
      return { board: deleteColumn(board, op.columnId, op.moveStatusesTo) };
    case "column-reorder":
      return { board: reorderColumns(board, op.columnIds) };
    case "settings-update":
      return { board: { ...board, settings: { ...board.settings, weekStartsOn: op.weekStartsOn } } };
    case "cards-carry-over": {
      const today = dayOf(now);
      const named = op.cardIds ? new Set(op.cardIds) : null;
      const carried = new Set(
        carryOverCards(board, today)
          .filter((card) => !named || named.has(card.id))
          .map((card) => card.id),
      );
      const cards = board.cards.map((card) =>
        carried.has(card.id) && card.dueDate !== null
          ? carryCard(card, card.dueDate, carryOverDay(card.dueDate, today, board.settings.weekStartsOn), now)
          : card,
      );
      return { board: { ...board, cards } };
    }
  }
}

function carryCard(card: TodoCard, from: string, to: string, now: number): TodoCard {
  const startDate = card.startDate === null ? null : addDays(card.startDate, daysBetween(from, to));
  return { ...card, dueDate: to, startDate, updatedAt: now };
}

/**
 * A card 시아 brings in from outside, landing in the inbox with its source link and the reason on its
 * activity. The same source is refused when a card already holds it or I deleted that proposal before.
 */
function proposeCard(board: TodoBoard, op: Extract<TodoOp, { type: "card-propose" }>, { now, newId, actor = "user" }: TodoOpContext): TodoOpResult {
  const parsed = op.url ? parseCardLink(op.url) : null;
  const source = parsed?.type === "jira" ? parsed.jira.url : (parsed?.link.url ?? null);
  if (source && board.sync.dismissedSources.includes(source)) fail("이미 버린 제안이에요");
  const held = board.cards.find((card) => card.archivedAt === null && (card.links.some((link) => link.url === source) || card.jira.some((jira) => jira.url === source)));
  if (source && held) fail(`이미 카드에 있는 글이에요: ${held.title}`);
  const withInbox = ensureInbox(board);
  const cardId = newId();
  const origin = parsed?.type === "jira" ? "jira" : parsed && parsed.link.kind !== "github-pr" && parsed.link.kind !== "other" ? parsed.link.kind : null;
  const card: TodoCard = {
    id: cardId,
    title: op.title.trim(),
    memo: op.memo ?? "",
    statusId: INBOX_STATUS_ID,
    jira: parsed?.type === "jira" ? [parsed.jira] : [],
    links: parsed?.type === "link" ? [parsed.link] : [],
    sessionIds: [],
    ignoredSessionIds: [],
    repo: null,
    worktreePath: null,
    hidden: false,
    agentMovedAt: null,
    doneSuggestedAt: null,
    pendingLaunch: null,
    doneAt: null,
    archivedAt: null,
    origin,
    dueDate: null,
    startDate: null,
    jiraParent: null,
    jiraParentChecked: false,
    ...NEW_CARD_FIELDS,
    activity: [{ at: now, actor, text: op.reason.trim(), sessionId: null, url: source }],
    createdAt: now,
    updatedAt: now,
  };
  return { board: { ...withInbox, cards: [...withInbox.cards, card] }, createdId: cardId };
}

function detachSessions(card: TodoCard, sessionIds: readonly string[], now: number): TodoCard {
  if (!card.sessionIds.some((each) => sessionIds.includes(each))) return card;
  return { ...card, sessionIds: card.sessionIds.filter((each) => !sessionIds.includes(each)), updatedAt: now };
}
