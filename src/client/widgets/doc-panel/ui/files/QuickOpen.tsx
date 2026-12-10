"use client";

import { useEffect, useState } from "react";
import { QuickOpenDialog } from "@/client/features/browse-files";
import { useDocViewerStore } from "@/client/features/view-doc";

interface QuickOpenProps {
  /** The worktree on screen; ⌘P finds files in it. */
  fallbackRoot: string | null;
}

/** ⌘P on the dashboard: the chosen file opens as a tab of the doc panel. */
export function QuickOpen({ fallbackRoot }: QuickOpenProps) {
  const openFile = useDocViewerStore((state) => state.openFile);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.metaKey || event.code !== "KeyP" || event.shiftKey) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!open || !fallbackRoot) return null;
  return <QuickOpenDialog root={fallbackRoot} onChoose={(file, preview) => openFile(file, { preview })} onClose={() => setOpen(false)} />;
}
