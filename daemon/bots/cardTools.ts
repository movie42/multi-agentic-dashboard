import path from "node:path";
import type { TodoOp } from "../../src/common/todos/ops.ts";
import { INBOX_STATUS_NAME, TODO_CARD_KIND_LABEL, TODO_CARD_KINDS, type TodoBoard, type TodoCard, type TodoCardKind } from "../../src/common/todos/types.ts";
import { withRo } from "../../src/common/todos/particle.ts";
import type { TodoAccess } from "./todoClient.ts";

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
const str = (description: string) => ({ type: "string", description });
const CARD_ID = str("To-do card id from list_cards");
const RECENT_ACTIVITY = 30;

export const CARD_TOOLS: ToolDefinition[] = [
  {
    name: "list_cards",
    description: "List the to-do cards on the board (archived ones left out) and the statuses with the moves you may make on your own from each.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "read_card",
    description: "Read one card in full: memo, links, sessions and its latest activity lines.",
    inputSchema: { type: "object", properties: { card_id: CARD_ID }, required: ["card_id"] },
  },
  {
    name: "set_card_now",
    description: "Set the one line saying what is happening on a card right now (e.g. '리뷰 반영 2/3', '테스트 돌리는 중'). An empty text clears it.",
    inputSchema: { type: "object", properties: { card_id: CARD_ID, text: str("One Korean line, or empty to clear") }, required: ["card_id", "text"] },
  },
  {
    name: "classify_card",
    description: "Say what kind of work a card is, and optionally the worktree it should be done in. Writes a line on the card's activity.",
    inputSchema: {
      type: "object",
      properties: {
        card_id: CARD_ID,
        kind: { type: "string", enum: [...TODO_CARD_KINDS], description: "implement, bug, review (applying review comments), research, docs, or human (only a person can do it)" },
        worktree_path: str("Absolute worktree folder for the work (optional)"),
      },
      required: ["card_id", "kind"],
    },
  },
  {
    name: "move_card",
    description:
      "Move a card to another status. On your own you follow the status's allowed moves and never move a card to the last status. When the person's message in this turn tells you to move the card, set person_asked: then any status is allowed, the last one included, and the card's activity records that the person asked. person_asked is refused in a turn a [sia] message started.",
    inputSchema: {
      type: "object",
      properties: {
        card_id: CARD_ID,
        status_id: str("Target status id from list_cards"),
        person_asked: { type: "boolean", description: "True only when the person told you to move this card there; never for a move you decided on yourself (optional)" },
      },
      required: ["card_id", "status_id"],
    },
  },
  {
    name: "propose_card",
    description: `Put a new card on the board for work that came in, with where it came from. It lands in '${INBOX_STATUS_NAME}' for the person to accept or delete; a post already on a card, or one the person deleted before, is refused.`,
    inputSchema: {
      type: "object",
      properties: {
        title: str("Short Korean title"),
        reason: str("One Korean line: what came in and why it is work, written on the card's activity"),
        url: str("Link to the original post, issue or file (optional)"),
        memo: str("Details worth keeping on the card (optional, markdown)"),
      },
      required: ["title", "reason"],
    },
  },
  {
    name: "add_card_note",
    description: "Write one line on a card's activity: a summary of a related post, a change outside, a decision. Link the original when there is one.",
    inputSchema: { type: "object", properties: { card_id: CARD_ID, text: str("One Korean line"), url: str("Link to the original (optional)") }, required: ["card_id", "text"] },
  },
  {
    name: "set_brief",
    description:
      "Set the few lines on top of the person's 할 일 document: what waits on them, what the sias are doing, what finished today. Change only what moved since your last brief; the date changing is not a reason to rewrite it. An empty text clears it.",
    inputSchema: { type: "object", properties: { text: str("Two or three short Korean lines, or empty to clear") }, required: ["text"] },
  },
  {
    name: "attach_session",
    description:
      "Attach a session to the card it worked on when the board's own rules missed it (a session in the main worktree, a branch without the Jira key). Read the session's first request before deciding; the person can detach a wrong one.",
    inputSchema: { type: "object", properties: { card_id: CARD_ID, session_id: str("Claude session id") }, required: ["card_id", "session_id"] },
  },
];

const CARD_TOOL_NAMES: ReadonlySet<string> = new Set(CARD_TOOLS.map((tool) => tool.name));

export function isCardTool(name: string): boolean {
  return CARD_TOOL_NAMES.has(name);
}


function cardSummary(board: TodoBoard, card: TodoCard) {
  return {
    id: card.id,
    title: card.title,
    status: board.statuses.find((status) => status.id === card.statusId)?.name ?? card.statusId,
    statusId: card.statusId,
    kind: card.kind,
    assignee: card.assignee,
    now: card.nowLine?.text ?? null,
    repo: card.repo,
    worktree: card.worktreePath,
    sessions: card.sessionIds.length,
    jira: card.jira.map((jira) => jira.key),
    links: card.links.map((link) => link.url),
    hidden: card.hidden,
  };
}

function arg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === "string" ? value.trim() : "";
}

/** Activity and now lines are single lines of at most 500 characters on the board. */
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, " ").trim().slice(0, 500);
}

/** `personTurn`: the turn this call belongs to was started by the person's own message. */
export async function callCardTool(name: string, args: Record<string, unknown>, todos: TodoAccess, personTurn = false): Promise<ToolResult> {
  const apply = (op: TodoOp) => todos.apply(op, "sia");
  const cardId = arg(args, "card_id");
  try {
    switch (name) {
      case "list_cards": {
        const board = await todos.read();
        const statuses = board.statuses.map((status, index) => ({
          id: status.id,
          name: status.name,
          description: status.description,
          next: status.next.filter((id) => id !== board.statuses.at(-1)?.id),
          ...(index === board.statuses.length - 1 ? { last: true } : {}),
        }));
        const cards = board.cards.filter((card) => card.archivedAt === null).map((card) => cardSummary(board, card));
        return ok(JSON.stringify({ statuses, cards }, null, 2));
      }
      case "read_card": {
        const board = await todos.read();
        const card = board.cards.find((each) => each.id === cardId);
        if (!card) return fail("No such card.");
        const activity = card.activity.slice(-RECENT_ACTIVITY).map((line) => ({ ...line, at: new Date(line.at).toISOString() }));
        return ok(JSON.stringify({ ...cardSummary(board, card), memo: card.memo, sessionIds: card.sessionIds, activity }, null, 2));
      }
      case "set_card_now": {
        const text = oneLine(arg(args, "text"));
        await apply({ type: "card-now", cardId, text: text || null });
        return ok(text ? "Set." : "Cleared.");
      }
      case "classify_card": {
        const kind = TODO_CARD_KINDS.find((each) => each === arg(args, "kind"));
        if (!kind) return fail(`kind must be one of ${TODO_CARD_KINDS.join(", ")}.`);
        const worktreePath = arg(args, "worktree_path");
        if (worktreePath && !path.isAbsolute(worktreePath)) return fail("worktree_path must be absolute.");
        await apply({ type: "card-update", cardId, kind, ...(worktreePath ? { worktreePath } : {}) });
        await apply({ type: "card-activity", cardId, text: classifyLine(kind, worktreePath) });
        return ok("Classified.");
      }
      case "move_card": {
        const personAsked = args.person_asked === true;
        if (personAsked && !personTurn) return fail("person_asked only works in a turn the person's message started, and this one was not. Leave the card and ask the person.");
        await apply({ type: "card-move", cardId, statusId: arg(args, "status_id"), source: "sia", ...(personAsked ? { personAsked } : {}) });
        return ok("Moved.");
      }
      case "propose_card": {
        const title = arg(args, "title");
        const reason = oneLine(arg(args, "reason"));
        const url = arg(args, "url");
        if (!title || !reason) return fail("title and reason are required.");
        if (url && !/^https?:\/\//.test(url)) return fail("url must start with http(s)://");
        const memo = typeof args.memo === "string" ? args.memo : "";
        const { createdId } = await apply({ type: "card-propose", title: oneLine(title).slice(0, 200), reason, ...(url ? { url } : {}), ...(memo ? { memo } : {}) });
        return createdId ? ok(`Proposed card ${createdId} in ${INBOX_STATUS_NAME}.`) : fail("The board did not return the new card.");
      }
      case "add_card_note": {
        const url = arg(args, "url");
        if (url && !/^https?:\/\//.test(url)) return fail("url must start with http(s)://");
        const text = oneLine(arg(args, "text"));
        if (!text) return fail("text is required.");
        await apply({ type: "card-activity", cardId, text, ...(url ? { url } : {}) });
        return ok("Noted.");
      }
      case "set_brief": {
        const text = arg(args, "text");
        await apply({ type: "brief-set", text: text || null });
        return ok(text ? "Set." : "Cleared.");
      }
      case "attach_session": {
        await apply({ type: "session-attach", cardId, sessionId: arg(args, "session_id") });
        return ok("Attached.");
      }
      default:
        return fail(`Unknown tool ${name}.`);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

function classifyLine(kind: TodoCardKind, worktreePath: string): string {
  const base = `${withRo(TODO_CARD_KIND_LABEL[kind])} 분류`;
  return worktreePath ? `${base}, 워크트리 ${path.basename(worktreePath)} 지정` : base;
}
