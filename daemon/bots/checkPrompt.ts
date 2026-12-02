import type { BotDefinition, BotWatch } from "../../src/common/bots/types.ts";
import type { CheckKind } from "./Schedule.ts";

export const SEEN_FILE = "seen.json";

function watchLines(watch: BotWatch): string[] {
  const list = (label: string, items: string[]) => (items.length > 0 ? [`  - ${label}: ${items.join(", ")}`] : []);
  return [`- Project ${watch.project}`, ...list("Slack channels", watch.slackChannels), ...list("Jira projects", watch.jiraProjects), ...list("Notion pages", watch.notionPages), ...list("Figma files", watch.figmaFiles)];
}

/** What a scheduled or "check now" wake asks the bot to do. Sent as an [Agent Control] message. */
export function checkPrompt(bot: BotDefinition, kind: CheckKind, now: number): string {
  const time = new Date(now).toLocaleString("ko-KR", { dateStyle: "full", timeStyle: "short" });
  const watched = bot.watch.filter((watch) => watch.slackChannels.length + watch.jiraProjects.length + watch.notionPages.length + watch.figmaFiles.length > 0);
  return [
    `[Agent Control] Time for your ${kind === "briefing" ? "morning briefing check" : kind === "wrapup" ? "last check of the day" : "hourly check"} (${time}).`,
    "",
    watched.length > 0 ? "What to read, per project:" : "Nothing is on the watch list yet. Only look over the to-do board (list_cards) and the sessions you know, then stop.",
    ...watched.flatMap(watchLines),
    "",
    "How to check:",
    `1. ${SEEN_FILE} in your home folder records how far you read each source last time. Read it first and only look at what is newer; create it if it is missing.`,
    "2. Read with the connector tools only. Slack: new posts in each channel, posts that mention the person, new replies in threads they joined, and threads linked on cards in any channel. Jira: issues in the listed projects updated since last time, with new comments. Notion and Figma: pages and files edited since last time.",
    "3. Sort every post or change related to the person's projects into one of three:",
    "   a. It continues an existing card (list_cards / read_card): add_card_note with a one-line Korean summary and the link.",
    "   b. It is new work for the person: propose_card with the link.",
    "   c. It is good to know: keep a one-line Korean summary with its link for that project's digest.",
    "4. For each project with lines from (c), save_briefing with kind 'digest', the project folder, and the lines as a markdown list.",
    ...(kind === "briefing"
      ? [
          "5. Write the morning briefing with save_briefing kind 'briefing': what came in overnight, cards waiting on the person, cards under way, and open pull requests for the watched projects (gh pr list is fine to read). Judge how far a card got from its sessions, not from the column it sits in: their last answers (read_result), the worktree's git log and status, and its pull request. Give diary_markdown too: the same briefing without the pull request list.",
        ]
      : []),
    `${kind === "briefing" ? 6 : 5}. Update ${SEEN_FILE}. Do not start conductors for anything; that waits for the person's approval on the card.`,
    "Keep your own reply to one or two lines: what you sorted where.",
  ].join("\n");
}
