"use client";

import { useEffect, useRef } from "react";
import { useStoredList } from "@/client/shared/lib/useStoredList";

const SIDEBAR_COLLAPSED_KEY = "agent-control:sidebar-collapsed";
/** Set on <html> so panes that size against the side menu can read it without props. */
const SIDEBAR_COLLAPSED_ATTR = "data-sidebar-collapsed";

/** Whether the side menu is folded away; for the screen around it, which makes room only while it shows. */
export function useSideNavFolded(): boolean {
  return useStoredList(SIDEBAR_COLLAPSED_KEY)[0][0] === "1";
}

/** The side menu's own fold state, with ⌘B to switch it. Called once, by the menu. */
export function useSidebarCollapsed(): [boolean, () => void] {
  const [stored, writeStored] = useStoredList(SIDEBAR_COLLAPSED_KEY);
  const collapsed = stored[0] === "1";
  const toggle = () => writeStored(collapsed ? [] : ["1"]);
  const latestToggle = useRef(toggle);

  useEffect(() => {
    latestToggle.current = toggle;
  });

  useEffect(() => {
    document.documentElement.toggleAttribute(SIDEBAR_COLLAPSED_ATTR, collapsed);
    // ResizeHandles re-clamp on resize; panels sized against the window depend on the side menu.
    window.dispatchEvent(new Event("resize"));
  }, [collapsed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.code !== "KeyB") return;
      event.preventDefault();
      latestToggle.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return [collapsed, toggle];
}
