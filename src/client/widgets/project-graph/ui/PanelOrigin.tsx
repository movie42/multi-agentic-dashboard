"use client";

import type { AgentCard } from "@/common/board/types";
import { openedBy, openedByLabel } from "@/client/entities/agent";
import type { NodeCardChip } from "./NodeBox";
import { nodeTitle } from "./NodeBox";

interface PanelOriginProps {
  agent: AgentCard;
  agents: readonly AgentCard[];
  cards: NodeCardChip[];
  /** Opens a name's session as a panel tab. */
  onOpenSession: (id: string) => void;
  /** A sia in the chain pressed: goes to her screen. */
  onOpenSia: (botId: string) => void;
  onOpenCard: (cardId: string) => void;
}

const HEADING = "text-[11px] font-semibold tracking-[0.08em] text-muted";

/** Who opened the session in the panel, up to the top, and the to-do cards it works on. */
export function PanelOrigin({ agent, agents, cards, onOpenSession, onOpenSia, onOpenCard }: PanelOriginProps) {
  const origin = openedBy(agent, agents);
  return (
    <section className="flex flex-col gap-3 border-t border-hair px-4 pt-4 pb-4">
      <div className="flex flex-col gap-1.5">
        <p className={HEADING}>연 사람</p>
        <p className="flex flex-wrap items-center gap-1 text-[13px]">
          {origin.chain.map((opener) => {
            const botId = opener.orchestration?.conductor?.bot ?? null;
            const isSia = botId !== null;
            return (
              <span key={opener.id} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => (botId !== null ? onOpenSia(botId) : onOpenSession(opener.id))}
                  className={`max-w-48 truncate rounded-md px-1.5 py-0.5 font-semibold hover:bg-tint ${isSia ? "text-accent" : "text-fg"}`}
                >
                  {isSia ? "시아" : nodeTitle(opener)}
                </button>
                <span aria-hidden className="text-faint">→</span>
              </span>
            );
          })}
          <span className="text-muted">{openedByLabel(origin.kind)}</span>
        </p>
      </div>
      {cards.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className={HEADING}>이어진 할 일</p>
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              onClick={() => onOpenCard(card.id)}
              title="할 일 화면에서 이 카드 열기"
              className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint"
            >
              <span aria-hidden className="text-focus">▢</span>
              <span className="truncate font-semibold">{card.key}</span>
              {card.status && <span className="ml-auto shrink-0 text-[12px] text-muted">{card.status}</span>}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
