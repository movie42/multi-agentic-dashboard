import { createContext, type ReactNode } from "react";
import type { ActivityStep } from "@/common/sessions/types";

/** What a screen decided about one drawn conversation: which rows stay, and what goes right before some of them. */
export interface ChatTurnView {
  /** The rows to keep by the chat's id for them; null keeps every row. */
  keep: ReadonlySet<string> | null;
  /** Drawn right before the row with this id, such as the topic chips at the start of a turn. */
  heads: ReadonlyMap<string, ReactNode>;
  /** The unit each row belongs to by its id: one message and its answer, drawn together in one box. Absent draws rows loose. */
  unitOf?: ReadonlyMap<string, string>;
  /** Classes added to a unit's box by the unit's id, such as the colour of the topic its turns are about. */
  unitClass?: ReadonlyMap<string, string>;
}

/**
 * Lets a screen narrow a chat to some turns and mark where turns begin (a bot's chat filtered by topic). Every
 * other chat leaves it empty and draws every row.
 */
export const ChatTurnLens = createContext<((steps: ActivityStep[]) => ChatTurnView) | null>(null);
