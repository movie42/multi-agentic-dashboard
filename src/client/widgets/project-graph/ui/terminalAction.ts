import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard } from "@/common/board/types";
import { TITLE_LIMIT } from "@/common/sessions/limits";
import { nodeTitle } from "./NodeBox";

/** A terminal opened from a session's menu or panel: named after the session and linked to it. */
export function openTerminalFrom(agent: AgentCard): ActionRequest {
  const title = nodeTitle(agent).replace(/\s+/g, " ").trim().slice(0, TITLE_LIMIT);
  return { type: "open-terminal", worktreePath: agent.worktreePath, ...(title ? { openedFrom: { sessionId: agent.id, title } } : {}) };
}
