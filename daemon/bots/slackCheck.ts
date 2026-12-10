import type { BotDefinition } from "../../src/common/bots/types.ts";

export const SEEN_FILE = "seen.json";

/** What a 'check now' asks the bot: the registered Slack channels, and the person's DMs while the test switch is on. */
export function slackCheckPrompt(bot: BotDefinition, now: number): string {
  const time = new Date(now).toLocaleString("ko-KR", { dateStyle: "full", timeStyle: "short" });
  const channels = bot.watch.filter((watch) => watch.slackChannels.length > 0).map((watch) => `- Project ${watch.project}: ${watch.slackChannels.join(", ")}`);
  if (channels.length === 0 && !bot.readDms) {
    return `[Agent Control] The person pressed 'check now' (${time}). No Slack channel is registered on your watch list and DMs are off. Tell the person in one line to add channels in your settings, then stop.`;
  }
  return [
    `[Agent Control] The person pressed 'check now' (${time}). Read Slack with the connector tools only.`,
    "",
    ...(channels.length > 0 ? ["Registered channels, per project:", ...channels] : ["No channel is registered; read only the DMs below."]),
    ...(bot.readDms
      ? [
          "",
          "Test switch on: also read the person's own direct messages.",
          "- If the connector cannot read direct messages, say so in your reply and go on with the channels.",
          "- Keep what a DM says in this chat only. A card made from a DM gets the title, the mark 'DM에서 온 일' in its note and the Slack link, never the message text.",
        ]
      : []),
    "",
    "How to check:",
    `1. ${SEEN_FILE} in your home folder records how far you read each channel last time. Read it first and only look at what is newer; create it if it is missing.`,
    "2. Sort every post related to the person's projects: it continues a card (list_cards / read_card) → add_card_note with a one-line Korean summary and the link; it is new work for the person → propose_card with the link; otherwise leave it.",
    `3. Update ${SEEN_FILE}. Do not start conductors or sessions; that waits for the person's approval on the card.`,
    "Keep your reply to one or two lines: what you sorted where.",
  ].join("\n");
}
