"use client";

import { AttentionCounts, AttentionDot, type AttentionTally } from "@/client/entities/agent";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { openPalette } from "../model/paletteStore";

interface QuickMenuButtonProps {
  /** Every session the screens in the menu count, so a waiting one still shows while the menu is shut. */
  counts: AttentionTally;
}

/** Opens the quick menu (the ⌘K palette) where the screens and the search live. */
export function QuickMenuButton({ counts }: QuickMenuButtonProps) {
  return (
    <button
      type="button"
      data-quick-menu
      onClick={openPalette}
      title="화면 이동과 검색 (⌘K)"
      className="-mx-2 grid min-w-0 flex-1 grid-cols-[18px_1fr_auto_auto] items-center gap-x-2 rounded-md px-2 py-1.5 text-left text-[14px] leading-[1.4] hover:bg-tint-2"
    >
      <span className="text-muted">{ACTION_ICONS.menu}</span>
      <span className="flex min-w-0 items-center gap-2">
        <span className="font-semibold">퀵메뉴</span>
        <AttentionDot counts={counts} />
      </span>
      <AttentionCounts counts={counts} />
      <kbd className="font-sans text-[11px] text-faint">⌘K</kbd>
    </button>
  );
}
