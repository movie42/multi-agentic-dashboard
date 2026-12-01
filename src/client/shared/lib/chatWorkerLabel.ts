import { createContext } from "react";

/**
 * What a chat calls the work a reporting session was handed (a card's title), by that session's id. A screen
 * that knows (a bot's page) provides it; elsewhere a report is named after its worktree folder.
 */
export const ChatWorkerLabel = createContext<((sessionId: string) => string | null) | null>(null);
