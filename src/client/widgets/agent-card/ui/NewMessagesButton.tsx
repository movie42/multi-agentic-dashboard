"use client";

import { jumpToEnd, useUnseen } from "../model/newMessagesStore";

interface NewMessagesButtonProps {
  sessionId: string | null;
}

/** Shows by the answer box while rows came in below where the reader stopped; pressing it goes to the end. */
export function NewMessagesButton({ sessionId }: NewMessagesButtonProps) {
  const unseen = useUnseen(sessionId);
  if (!sessionId || !unseen) return null;
  return (
    <button
      type="button"
      data-new-messages
      onClick={() => jumpToEnd(sessionId)}
      className="flex items-center gap-1.5 self-center rounded-full bg-fg px-3.5 py-1.5 text-[12px] leading-none font-semibold text-bg shadow-[0_4px_12px_-4px_var(--faint)] hover:opacity-85"
    >
      새 메시지
      <span aria-hidden>↓</span>
    </button>
  );
}
