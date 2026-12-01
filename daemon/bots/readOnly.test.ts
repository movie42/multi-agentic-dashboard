import { describe, expect, it } from "vitest";
import { BOT_DISALLOWED_TOOLS } from "./readOnly.ts";

describe("bot disallowed tools", () => {
  it("leaves git and gh to the bot and the conductors it opens", () => {
    expect(BOT_DISALLOWED_TOOLS.filter((tool) => /^Bash\((git|gh) /.test(tool))).toEqual([]);
  });

  it("still blocks writes to Slack, Jira, Notion and Figma", () => {
    expect(BOT_DISALLOWED_TOOLS).toEqual(
      expect.arrayContaining([
        "mcp__claude_ai_Slack__slack_send_message",
        "mcp__claude_ai_Atlassian__transitionJiraIssue",
        "mcp__claude_ai_Atlassian__addCommentToJiraIssue",
        "mcp__claude_ai_Notion__notion-update-page",
        "mcp__plugin_figma_figma__use_figma",
      ]),
    );
  });
});
