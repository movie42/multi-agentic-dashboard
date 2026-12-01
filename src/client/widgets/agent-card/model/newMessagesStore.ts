import { create } from "zustand";

interface NewMessages {
  /** Sessions whose chat got new rows below where the reader is. */
  unseen: Record<string, boolean>;
  /** How each drawn chat scrolls itself to its end. */
  jumps: Record<string, () => void>;
  setUnseen: (sessionId: string, unseen: boolean) => void;
  setJump: (sessionId: string, jump: (() => void) | null) => void;
}

const useNewMessages = create<NewMessages>((set) => ({
  unseen: {},
  jumps: {},
  setUnseen: (sessionId, unseen) => set((state) => (Boolean(state.unseen[sessionId]) === unseen ? state : { unseen: { ...state.unseen, [sessionId]: unseen } })),
  setJump: (sessionId, jump) =>
    set((state) => ({ jumps: jump ? { ...state.jumps, [sessionId]: jump } : Object.fromEntries(Object.entries(state.jumps).filter(([id]) => id !== sessionId)) })),
}));

export function useUnseen(sessionId: string | null): boolean {
  return useNewMessages((state) => (sessionId ? Boolean(state.unseen[sessionId]) : false));
}

export function setUnseen(sessionId: string, unseen: boolean): void {
  useNewMessages.getState().setUnseen(sessionId, unseen);
}

export function setJump(sessionId: string, jump: (() => void) | null): void {
  useNewMessages.getState().setJump(sessionId, jump);
}

export function jumpToEnd(sessionId: string): void {
  useNewMessages.getState().jumps[sessionId]?.();
}
