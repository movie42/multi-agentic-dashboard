import { createContext, type ReactNode } from "react";

/**
 * Extra content drawn right under one chat message, by the chat's id for it. A screen that hangs things off
 * messages (a bot's side-question threads) provides it; every other chat leaves it empty.
 */
export const ChatStepAddon = createContext<((stepId: string) => ReactNode) | null>(null);
