import { DEFAULT_WEEK_STARTS_ON } from "./schema";
import { INBOX_STATUS_ID, INBOX_STATUS_NAME, type TodoBoard, type TodoCard, type TodoColumn, type TodoMoveSource, type TodoStatus, type TodoStatusColor } from "./types";

export class TodoRuleError extends Error {}

/** The fields a new card starts with besides what its creator gives it. */
export const NEW_CARD_FIELDS = { assignee: null, kind: null, nowLine: null, activity: [] } satisfies Pick<
  TodoCard,
  "assignee" | "kind" | "nowLine" | "activity"
>;

function fail(message: string): never {
  throw new TodoRuleError(message);
}

export function defaultBoard(): TodoBoard {
  const statuses: TodoStatus[] = [
    { id: "st-todo", name: "할일", description: "아직 손대지 않은 일", next: ["st-progress"], color: "gray" },
    { id: "st-progress", name: "진행 중", description: "세션이 이 일을 하고 있을 때", next: ["st-review", "st-todo"], color: "blue" },
    { id: "st-review", name: "리뷰", description: "PR이 열려 리뷰를 기다릴 때", next: ["st-done", "st-progress"], color: "violet" },
    { id: "st-done", name: "끝", description: "머지되었거나 더 할 일이 없을 때", next: ["st-progress"], color: "green" },
  ];
  return {
    version: 1,
    statuses,
    columns: statuses.map((status) => ({
      id: `col-${status.id.slice(3)}`,
      name: status.name,
      statusIds: [status.id],
      hidden: status.id === "st-review",
    })),
    cards: [],
    sync: { jiraImportedAt: null, dismissedSources: [], jiraStatusSeen: {} },
    settings: { weekStartsOn: DEFAULT_WEEK_STARTS_ON },
    brief: null,
  };
}

export const DISMISSED_LIMIT = 500;

/** The inbox status right after the first one, in its own column right after the first column. */
export function ensureInbox(board: TodoBoard): TodoBoard {
  if (statusOf(board, INBOX_STATUS_ID)) return board;
  const created = createStatus(board, { id: INBOX_STATUS_ID, name: INBOX_STATUS_NAME, description: "sia가 바깥에서 가져온 제안. 사람이 받아들이면 옮겨요", color: "orange" });
  const [first, ...rest] = created.statuses.map((status) => status.id);
  const ordered = reorderStatuses(created, [first ?? "", INBOX_STATUS_ID, ...rest.filter((id) => id !== INBOX_STATUS_ID)]);
  const inboxColumn = ordered.columns.find((column) => column.statusIds.includes(INBOX_STATUS_ID));
  if (!inboxColumn || ordered.columns.length < 2) return ordered;
  const others = ordered.columns.filter((column) => column.id !== inboxColumn.id);
  return { ...ordered, columns: [...others.slice(0, 1), inboxColumn, ...others.slice(1)] };
}

/** A deleted inbox proposal's sources, remembered so the same post is not proposed again. */
export function rememberDismissed(board: TodoBoard, card: TodoCard): TodoBoard {
  if (card.statusId !== INBOX_STATUS_ID || card.origin === null) return board;
  const sources = [...card.links.map((link) => link.url), ...card.jira.map((jira) => jira.url)];
  if (sources.length === 0) return board;
  const dismissedSources = [...new Set([...board.sync.dismissedSources, ...sources])].slice(-DISMISSED_LIMIT);
  return { ...board, sync: { ...board.sync, dismissedSources } };
}

export function statusOf(board: TodoBoard, statusId: string): TodoStatus | undefined {
  return board.statuses.find((status) => status.id === statusId);
}

export function statusIndex(board: TodoBoard, statusId: string): number {
  return board.statuses.findIndex((status) => status.id === statusId);
}

export function isFixedStatus(board: TodoBoard, statusId: string): boolean {
  return board.statuses[0]?.id === statusId || board.statuses.at(-1)?.id === statusId;
}

export function columnOfStatus(board: TodoBoard, statusId: string): TodoColumn | undefined {
  return board.columns.find((column) => column.statusIds.includes(statusId));
}

export function firstStatusOfColumn(board: TodoBoard, column: TodoColumn): TodoStatus | undefined {
  return board.statuses.find((status) => column.statusIds.includes(status.id));
}

export function cardsOfColumn(board: TodoBoard, column: TodoColumn): TodoCard[] {
  return board.cards.filter((card) => card.archivedAt === null && column.statusIds.includes(card.statusId));
}

export function boardCards(board: TodoBoard): TodoCard[] {
  return board.cards.filter((card) => card.archivedAt === null);
}

export function archivedCards(board: TodoBoard): TodoCard[] {
  return board.cards.filter((card) => card.archivedAt !== null).sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
}

/** Done state is kept apart from statusId so the archive day survives a rename or reorder of statuses. */
export function doneAtFor(board: TodoBoard, card: TodoCard, statusId: string, now: number): number | null {
  if (board.statuses.at(-1)?.id !== statusId) return null;
  return card.statusId === statusId ? (card.doneAt ?? now) : now;
}

/**
 * Brings an archived card back to the latest status before the last whose column is shown, so it is visible on the
 * board and does not archive again tomorrow.
 */
export function restoreCard(board: TodoBoard, cardId: string, now: number): TodoBoard {
  const card = requireCard(board, cardId);
  if (card.archivedAt === null) fail("아카이브에 있는 카드가 아니에요");
  const candidates = board.statuses.slice(0, -1).reverse();
  const shown = candidates.find((status) => columnOfStatus(board, status.id)?.hidden === false);
  const statusId = (shown ?? candidates[0])?.id ?? card.statusId;
  return updateCard(board, cardId, { archivedAt: null, statusId, doneAt: doneAtFor(board, card, statusId, now) }, now);
}

function requireCard(board: TodoBoard, cardId: string): TodoCard {
  return board.cards.find((card) => card.id === cardId) ?? fail("카드를 찾을 수 없어요");
}

function requireStatus(board: TodoBoard, statusId: string): TodoStatus {
  return statusOf(board, statusId) ?? fail("상태를 찾을 수 없어요");
}

function requireColumn(board: TodoBoard, columnId: string): TodoColumn {
  return board.columns.find((column) => column.id === columnId) ?? fail("칸을 찾을 수 없어요");
}

function inWorkflowOrder(board: TodoBoard, statusIds: readonly string[]): string[] {
  return board.statuses.filter((status) => statusIds.includes(status.id)).map((status) => status.id);
}

export function updateCard(board: TodoBoard, cardId: string, patch: Partial<TodoCard>, now: number): TodoBoard {
  requireCard(board, cardId);
  return {
    ...board,
    cards: board.cards.map((card) => (card.id === cardId ? { ...card, ...patch, id: card.id, updatedAt: now } : card)),
  };
}

/**
 * People move anywhere; an agent follows the current status's transitions and never reaches the last status.
 * 시아 moves anywhere too when the person asked for that move.
 */
export function moveCard(board: TodoBoard, cardId: string, statusId: string, now: number, source: TodoMoveSource = "user", personAsked = false): TodoBoard {
  const card = requireCard(board, cardId);
  requireStatus(board, statusId);
  if (source !== "user" && !(source === "sia" && personAsked)) {
    if (board.statuses.at(-1)?.id === statusId) fail("끝 상태로는 사람이 옮겨요. 대신 card-suggest-done으로 제안하세요");
    if (!statusOf(board, card.statusId)?.next.includes(statusId)) fail("지금 상태에서 그 상태로 가는 전환이 없어요");
  }
  const moved: TodoCard = {
    ...card,
    statusId,
    doneAt: doneAtFor(board, card, statusId, now),
    agentMovedAt: source !== "user" ? now : null,
    doneSuggestedAt: null,
    updatedAt: now,
  };
  return { ...board, cards: [...board.cards.filter((each) => each.id !== cardId), moved] };
}

export function suggestDone(board: TodoBoard, cardId: string, now: number): TodoBoard {
  if (requireCard(board, cardId).statusId === board.statuses.at(-1)?.id) fail("이미 끝 상태인 카드예요");
  return updateCard(board, cardId, { doneSuggestedAt: now }, now);
}

export function createStatus(
  board: TodoBoard,
  input: { id: string; name: string; description?: string; columnId?: string; color?: TodoStatusColor },
): TodoBoard {
  const last = board.statuses.at(-1) ?? fail("상태 목록이 비어 있어요");
  const status: TodoStatus = { id: input.id, name: input.name, description: input.description ?? "", next: [], color: input.color ?? "blue" };
  const statuses = [...board.statuses.slice(0, -1), status, last];
  if (input.columnId) {
    requireColumn(board, input.columnId);
    const columns = board.columns.map((column) =>
      column.id === input.columnId ? { ...column, statusIds: [...column.statusIds, status.id] } : column,
    );
    return normalizeColumns({ ...board, statuses, columns });
  }
  const lastColumnIndex = board.columns.findIndex((column) => column.statusIds.includes(last.id));
  const column: TodoColumn = { id: `col-${input.id}`, name: input.name, statusIds: [status.id], hidden: false };
  const at = lastColumnIndex < 0 ? board.columns.length : lastColumnIndex;
  return { ...board, statuses, columns: [...board.columns.slice(0, at), column, ...board.columns.slice(at)] };
}

export function updateStatus(
  board: TodoBoard,
  statusId: string,
  patch: { name?: string; description?: string; next?: readonly string[]; color?: TodoStatusColor },
): TodoBoard {
  requireStatus(board, statusId);
  if (patch.next) {
    patch.next.forEach((id) => requireStatus(board, id));
    if (patch.next.includes(statusId)) fail("자기 자신으로 가는 전환은 둘 수 없어요");
  }
  return {
    ...board,
    statuses: board.statuses.map((status) =>
      status.id === statusId ? { ...status, ...patch, next: patch.next ? [...new Set(patch.next)] : status.next } : status,
    ),
  };
}

export function deleteStatus(board: TodoBoard, statusId: string, moveTo: string | undefined, now: number): TodoBoard {
  requireStatus(board, statusId);
  if (isFixedStatus(board, statusId)) fail("처음과 끝 상태는 지울 수 없어요");
  const cards = board.cards.filter((card) => card.statusId === statusId);
  if (cards.length > 0) {
    if (!moveTo) fail(`카드 ${cards.length}개를 옮길 상태를 골라 주세요`);
    if (moveTo === statusId) fail("지우는 상태로는 옮길 수 없어요");
    requireStatus(board, moveTo);
  }
  return {
    ...board,
    statuses: board.statuses
      .filter((status) => status.id !== statusId)
      .map((status) => ({ ...status, next: status.next.filter((id) => id !== statusId) })),
    columns: board.columns.map((column) => ({ ...column, statusIds: column.statusIds.filter((id) => id !== statusId) })),
    cards: board.cards.map((card) =>
      card.statusId === statusId && moveTo
        ? { ...card, statusId: moveTo, doneAt: doneAtFor(board, card, moveTo, now), agentMovedAt: null, doneSuggestedAt: null, updatedAt: now }
        : card,
    ),
  };
}

export function reorderStatuses(board: TodoBoard, statusIds: readonly string[]): TodoBoard {
  const current = board.statuses.map((status) => status.id);
  if (statusIds.length !== current.length || current.some((id) => !statusIds.includes(id))) {
    fail("상태 목록이 맞지 않아요");
  }
  if (statusIds[0] !== current[0] || statusIds.at(-1) !== current.at(-1)) fail("처음과 끝 상태는 자리를 옮길 수 없어요");
  return normalizeColumns({ ...board, statuses: statusIds.map((id) => requireStatus(board, id)) });
}

export function createColumn(board: TodoBoard, input: { id: string; name: string }): TodoBoard {
  return { ...board, columns: [...board.columns, { id: input.id, name: input.name, statusIds: [], hidden: false }] };
}

export function updateColumn(board: TodoBoard, columnId: string, patch: { name?: string; hidden?: boolean }): TodoBoard {
  requireColumn(board, columnId);
  return { ...board, columns: board.columns.map((column) => (column.id === columnId ? { ...column, ...patch } : column)) };
}

/** A status lives in exactly one column, so a status can only leave a column by joining another one. */
export function setColumnStatuses(board: TodoBoard, columnId: string, statusIds: readonly string[]): TodoBoard {
  const target = requireColumn(board, columnId);
  statusIds.forEach((id) => requireStatus(board, id));
  if (target.statusIds.some((id) => !statusIds.includes(id))) fail("상태를 빼려면 다른 칸에서 그 상태를 가져가세요");
  const columns = board.columns.map((column) =>
    column.id === columnId
      ? { ...column, statusIds: [...statusIds] }
      : { ...column, statusIds: column.statusIds.filter((id) => !statusIds.includes(id)) },
  );
  return normalizeColumns({ ...board, columns });
}

export function deleteColumn(board: TodoBoard, columnId: string, moveStatusesTo: string | undefined): TodoBoard {
  const column = requireColumn(board, columnId);
  if (column.statusIds.length > 0) {
    if (!moveStatusesTo) fail("이 칸의 상태를 옮길 칸을 골라 주세요");
    if (moveStatusesTo === columnId) fail("지우는 칸으로는 옮길 수 없어요");
    requireColumn(board, moveStatusesTo);
  }
  const columns = board.columns
    .filter((each) => each.id !== columnId)
    .map((each) => (each.id === moveStatusesTo ? { ...each, statusIds: [...each.statusIds, ...column.statusIds] } : each));
  return normalizeColumns({ ...board, columns });
}

export function reorderColumns(board: TodoBoard, columnIds: readonly string[]): TodoBoard {
  const current = board.columns.map((column) => column.id);
  if (columnIds.length !== current.length || current.some((id) => !columnIds.includes(id))) fail("칸 목록이 맞지 않아요");
  return { ...board, columns: columnIds.map((id) => requireColumn(board, id)) };
}

function normalizeColumns(board: TodoBoard): TodoBoard {
  return { ...board, columns: board.columns.map((column) => ({ ...column, statusIds: inWorkflowOrder(board, column.statusIds) })) };
}
