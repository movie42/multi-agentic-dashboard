import { describe, expect, it } from "vitest";
import { botOf, siaTemplate, type BotDefinition } from "../../src/common/bots/types.ts";
import { slackCheckPrompt } from "./slackCheck.ts";

const NOW = Date.parse("2026-12-10T09:00:00+09:00");

function sia(changes: Partial<BotDefinition>): BotDefinition {
  return { ...siaTemplate(0), ...changes };
}

const watched = [{ project: "/code/shop", slackChannels: ["#shop-dev", "#shop-qa"], jiraProjects: [], notionPages: [], figmaFiles: [] }];

describe("slackCheckPrompt", () => {
  it("asks sia to read the new posts of every registered channel and turn work into proposal cards", () => {
    const prompt = slackCheckPrompt(sia({ watch: watched }), NOW);
    expect(prompt).toContain("#shop-dev");
    expect(prompt).toContain("#shop-qa");
    expect(prompt).toContain("propose_card");
    expect(prompt).not.toContain("direct messages");
  });

  it("adds the person's own DMs when the test switch is on, kept in the chat with only a mark and a link on cards", () => {
    const prompt = slackCheckPrompt(sia({ watch: watched, readDms: true }), NOW);
    expect(prompt).toContain("direct messages");
    expect(prompt).toContain("DM에서 온 일");
    expect(prompt).toContain("cannot read direct messages");
  });

  it("says there is nothing to read when no channel is registered and DMs are off", () => {
    expect(slackCheckPrompt(sia({}), NOW)).toContain("No Slack channel is registered");
  });
});

describe("readDms on a bot", () => {
  it("is off unless saved as true", () => {
    expect(botOf({ ...siaTemplate(0) })?.readDms).toBe(false);
    expect(botOf({ ...siaTemplate(0), readDms: true })?.readDms).toBe(true);
  });
});
