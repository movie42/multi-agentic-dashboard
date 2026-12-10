"use client";

import { SIA_BOT_ID } from "@/common/bots/types";
import { dispatchCard } from "@/client/entities/runner";
import { toastError, useToastStore } from "@/client/shared/model/toastStore";
import { PendingButton } from "@/client/shared/ui/PendingButton";

interface AssignToBotButtonProps {
  cardId: string;
}

/** Always offered: a card sia cannot start by itself goes to sia's session, which settles what is missing. */
export function AssignToBotButton({ cardId }: AssignToBotButtonProps) {
  const handleAssign = async () => {
    try {
      useToastStore.getState().show(await dispatchCard(SIA_BOT_ID, cardId));
    } catch (error) {
      toastError("assign-to-bot", error, { cardId });
    }
  };

  return (
    <PendingButton onRun={handleAssign} pendingLabel="맡기는 중" className="rounded-md bg-fg px-3 py-1 text-[13px] font-semibold text-bg">
      시아에게 맡기기
    </PendingButton>
  );
}
