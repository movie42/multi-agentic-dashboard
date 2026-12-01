import type { ActivityStep } from "@/common/sessions/types";

/**
 * The agent-drawn cards still waiting for the person: unanswered, and drawn after the person's last message.
 * A card the person moved past by typing something else is no longer asked.
 */
export function waitingCardIds(steps: readonly ActivityStep[]): ReadonlySet<string> {
  const lastPrompt = steps.findLastIndex((step) => step.kind === "prompt" && !step.queued);
  return new Set(steps.slice(lastPrompt + 1).flatMap((step) => (step.kind === "ui" && step.action === null ? [step.id] : [])));
}
