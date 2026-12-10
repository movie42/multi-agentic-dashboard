import type { BotDefinition } from "./types";

export type BotPick = { ok: true; bot: BotDefinition } | { ok: false; error: string };

/**
 * The sia that starts a card: its assignee when that is a sia, else the sia whose scope holds the card's project,
 * else the default sia. `projectOf` maps a worktree folder to its project folder.
 */
export function botForCard(bots: readonly BotDefinition[], card: { assignee: string | null; worktreePath: string | null }, projectOf: (folder: string) => string | null = () => null): BotPick {
  if (card.assignee && card.assignee !== "me") {
    const named = bots.find((bot) => bot.id === card.assignee);
    return named ? { ok: true, bot: named } : { ok: false, error: `담당 시아 ${card.assignee}를 찾지 못했어요` };
  }
  const project = card.worktreePath ? (projectOf(card.worktreePath) ?? card.worktreePath) : null;
  const scoped = project ? bots.find((bot) => bot.scopeProjects.includes(project)) : undefined;
  const fallback = scoped ?? bots.find((bot) => bot.isDefault) ?? bots[0];
  return fallback ? { ok: true, bot: fallback } : { ok: false, error: "시아가 없어요" };
}
