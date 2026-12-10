"use client";

import { useState } from "react";
import { dispatchCard } from "@/client/entities/runner";
import { toastError, useToastStore } from "@/client/shared/model/toastStore";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { ConductorLauncher } from "./ConductorLauncher";

const BUTTON = "rounded-md bg-fg px-3 py-1 text-[13px] font-semibold text-bg";

interface AssignToBotButtonProps {
  card: { id: string; title: string; assignee: string | null };
}

/**
 * A card with an assignee sia goes straight to her; the daemon settles what is missing in her session.
 * A card that names no sia opens the 시아 form to pick an existing sia or make a new one.
 */
export function AssignToBotButton({ card }: AssignToBotButtonProps) {
  const [picking, setPicking] = useState(false);
  const named = card.assignee !== null && card.assignee !== "me";

  const handleAssign = async () => {
    try {
      useToastStore.getState().show(await dispatchCard(card.id));
    } catch (error) {
      toastError("assign-to-bot", error, { cardId: card.id });
    }
  };

  if (picking) {
    return <ConductorLauncher worktreePath={null} scope="app" scopeName="" card={{ id: card.id, title: card.title }} onClose={() => setPicking(false)} />;
  }
  if (!named) {
    return (
      <button type="button" onClick={() => setPicking(true)} className={BUTTON}>
        시아에게 맡기기
      </button>
    );
  }
  return (
    <PendingButton onRun={handleAssign} pendingLabel="맡기는 중" className={BUTTON}>
      시아에게 맡기기
    </PendingButton>
  );
}
