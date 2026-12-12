import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import type { TodoBoard, TodoCard } from "@/common/todos/types";
import { boardCards } from "@/common/todos/board";
import { displayStateOf, type RestOf } from "@/client/entities/agent";

export type WorkLogGroupKey = "mine" | "working" | "open" | "doneToday";

export type SessionLinkState = "needs-me" | "working" | "idle" | "ended";

export type WorkLogLink =
  | { kind: "session"; sessionId: string; agent: AgentCard | null; state: SessionLinkState }
  | { kind: "jira" | "figma" | "notion" | "pr" | "flow" | "doc" | "slack" | "link"; label: string; url: string };

export type WorkLogEntry =
  | { kind: "todo"; key: string; title: string; card: TodoCard; links: WorkLogLink[] }
  | { kind: "session"; key: string; title: string; agent: AgentCard; links: WorkLogLink[] }
  | { kind: "pr"; key: string; title: string; worktree: WorktreeSummary; links: WorkLogLink[] };

export interface WorkLogGroup {
  key: WorkLogGroupKey;
  entries: WorkLogEntry[];
}

export interface WorkLogInput {
  todos: TodoBoard;
  agents: AgentCard[];
  worktrees: WorktreeSummary[];
  now: number;
  restOf: RestOf;
}

const DAY = 24 * 60 * 60 * 1000;
const ORDER: readonly WorkLogGroupKey[] = ["mine", "working", "open", "doneToday"];

const TODO_LINK_KIND = { figma: "figma", notion: "notion", "github-pr": "pr", slack: "slack", other: "link" } as const;
const TODO_LINK_LABEL = { figma: "Figma", notion: "Notion", "github-pr": "PR", slack: "Slack", other: "링크" } as const;
const ARTIFACT_LINK_KIND = { figma: "figma", notion: "notion", pr: "pr", html: "doc", markdown: "doc", artifact: "doc", file: null } as const;

function sessionState(agent: AgentCard, restOf: RestOf): Exclude<SessionLinkState, "ended"> {
  const state = displayStateOf(agent, restOf);
  if (state === "working") return "working";
  if (state === "idle" || state === "paused" || state === "dormant") return "idle";
  return "needs-me";
}

function groupOfStates(states: readonly SessionLinkState[]): WorkLogGroupKey {
  if (states.includes("needs-me")) return "mine";
  if (states.includes("working")) return "working";
  return "open";
}

/**
 * The 할 일 document: to-dos, then open PRs and sessions no to-do holds, grouped by whose turn it is.
 * Empty groups are left out, so the person reads only what has something in it.
 */
export function buildWorkLog({ todos, agents, worktrees, now, restOf }: WorkLogInput): WorkLogGroup[] {
  const agentOfSession = new Map(agents.flatMap((agent) => (agent.session ? [[agent.session.id, agent] as const] : [])));
  const allCards = boardCards(todos);
  const cards = allCards.filter((card) => !card.hidden && (card.doneAt === null || now - card.doneAt < DAY));
  const heldSessions = new Set(allCards.flatMap((card) => card.sessionIds));
  const coveredPaths = new Set(allCards.flatMap((card) => (card.worktreePath ? [card.worktreePath] : [])));
  const groups = new Map<WorkLogGroupKey, WorkLogEntry[]>();
  const add = (key: WorkLogGroupKey, entry: WorkLogEntry) => groups.set(key, [...(groups.get(key) ?? []), entry]);

  for (const card of cards) {
    const sessionLinks: WorkLogLink[] = card.sessionIds.map((sessionId) => {
      const agent = agentOfSession.get(sessionId) ?? null;
      return { kind: "session", sessionId, agent, state: agent ? sessionState(agent, restOf) : "ended" };
    });
    const worktree = worktrees.find((each) => each.path === card.worktreePath) ?? null;
    const others: Extract<WorkLogLink, { url: string }>[] = [
      ...card.jira.map((jira) => ({ kind: "jira" as const, label: jira.key, url: jira.url })),
      ...card.links.map((link) => ({ kind: TODO_LINK_KIND[link.kind], label: TODO_LINK_LABEL[link.kind], url: link.url })),
      ...(worktree?.pullRequest.kind === "found" ? [{ kind: "pr" as const, label: `#${worktree.pullRequest.number}`, url: worktree.pullRequest.url }] : []),
      ...(worktree?.flowTasks ?? []).flatMap((task) => (task.pageIndex ? [{ kind: "flow" as const, label: task.title, url: task.pageIndex }] : [])),
      ...sessionLinks.flatMap((link) =>
        link.kind === "session" && link.agent
          ? link.agent.artifacts.flatMap((artifact) => {
              const kind = ARTIFACT_LINK_KIND[artifact.kind];
              return kind ? [{ kind, label: artifact.label, url: artifact.target }] : [];
            })
          : [],
      ),
    ];
    const unique = [...new Map(others.map((link) => [link.url, link] as const)).values()];
    const states = sessionLinks.flatMap((link) => (link.kind === "session" ? [link.state] : []));
    const key = card.doneAt !== null ? "doneToday" : groupOfStates(states);
    add(key, { kind: "todo", key: `todo:${card.id}`, title: card.title, card, links: [...sessionLinks, ...unique] });
  }

  for (const worktree of worktrees) {
    const pr = worktree.pullRequest;
    if (pr.kind !== "found" || pr.state !== "OPEN" || coveredPaths.has(worktree.path)) continue;
    add("open", {
      kind: "pr",
      key: `pr:${pr.url}`,
      title: worktree.branch ?? worktree.name,
      worktree,
      links: [{ kind: "pr", label: `#${pr.number}`, url: pr.url }],
    });
  }

  for (const agent of agents) {
    if (!agent.session || heldSessions.has(agent.session.id) || agent.dormant) continue;
    const state = sessionState(agent, restOf);
    add(groupOfStates([state]), {
      kind: "session",
      key: `session:${agent.session.id}`,
      title: agent.session.title ?? agent.title ?? agent.worktreeName,
      agent,
      links: [{ kind: "session", sessionId: agent.session.id, agent, state }],
    });
  }

  return ORDER.flatMap((key) => {
    const entries = groups.get(key);
    return entries ? [{ key, entries }] : [];
  });
}
