"use client";

import { useEffect, useState } from "react";
import { restoreTabs, saveTabs, type PanelTabs } from "./panelTabs";

/** The agent panel's tabs for one worktree, kept for the browser tab's life so a reload keeps the conversations open. */
export function usePanelTabs(worktreePath: string): [PanelTabs, (update: (tabs: PanelTabs) => PanelTabs) => void] {
  const storageKey = `agent-panel-tabs:${worktreePath}`;
  const [tabs, setTabs] = useState(() => restoreTabs(window.sessionStorage.getItem(storageKey), crypto.randomUUID()));
  useEffect(() => {
    window.sessionStorage.setItem(storageKey, saveTabs(tabs));
  }, [storageKey, tabs]);
  return [tabs, setTabs];
}
