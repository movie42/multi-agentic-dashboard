"use client";

import { useStoredList } from "@/client/shared/lib/useStoredList";

const SIA_PICKED_KEY = "agent-control:bot-picked";

/** The sia the 시아 screen shows, kept across reloads; the side menu's sia list writes it too. */
export function useSiaPick(): [string | null, (id: string | null) => void] {
  const [stored, write] = useStoredList(SIA_PICKED_KEY);
  return [stored[0] ?? null, (id) => write(id === null ? [] : [id])];
}
