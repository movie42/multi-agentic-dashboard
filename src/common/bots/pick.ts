import type { BotDefinition } from "./types";

export type BotPick = { ok: true; bot: BotDefinition } | { ok: false; error: string };

/**
 * The sia that starts a card: the sia named as its assignee. A card that names none waits for the person to
 * pick a sia or make one — no sia is the default any more.
 */
export function botForCard(bots: readonly BotDefinition[], card: { assignee: string | null }): BotPick {
  if (!card.assignee || card.assignee === "me") return { ok: false, error: "맡을 시아를 골라 주세요" };
  const named = bots.find((bot) => bot.id === card.assignee);
  return named ? { ok: true, bot: named } : { ok: false, error: `담당 시아 ${card.assignee}를 찾지 못했어요` };
}
