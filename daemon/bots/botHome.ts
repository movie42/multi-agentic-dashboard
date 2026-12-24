import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { CONTEXT_LIMIT_PERCENT, SLACK_DRAFT_RULE } from "../../src/common/bots/thread.ts";
import type { BotDefinition } from "../../src/common/bots/types.ts";
import { TERMINAL_CLOSE_RULE } from "../session/SessionTerminals.ts";

export const SOUL_FILE = "SOUL.md";
export const MEMORY_FILE = "MEMORY.md";
/** Shared by every sia, beside their folders: the person, this computer, rules for all. */
export const USER_FILE = "USER.md";

export function botHomeOf(botsFolder: string, id: string): string {
  return path.join(botsFolder, id);
}

export function initialSoul(bot: BotDefinition): string {
  return [`# ${bot.name}`, "", "## 말투", "", "- 결론과 근거를 먼저", "- 재촉하지 않음", "- 정할 것이 있을 때만 부름", "- 감탄 없이 짧게", ""].join("\n");
}

export function initialMemory(bot: BotDefinition): string {
  return [`# ${bot.name}의 기억`, ""].join("\n");
}

async function writeIfMissing(file: string, body: string): Promise<void> {
  try {
    await writeFile(file, body, { flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
  }
}

/** Creates the bot's folder with its two files on first use; files the person or the bot edited stay as they are. */
export async function ensureBotHome(home: string, bot: BotDefinition): Promise<void> {
  await mkdir(home, { recursive: true });
  await writeIfMissing(path.join(home, SOUL_FILE), initialSoul(bot));
  await writeIfMissing(path.join(home, MEMORY_FILE), initialMemory(bot));
}

/** The rules that make a conductor this bot, independent of its tone. Appended after the conductor's own role. */
export function botRules(bot: BotDefinition, home: string, others: readonly BotDefinition[] = []): string {
  const scope = bot.scopeProjects.length > 0 ? bot.scopeProjects.join(", ") : "none yet; ask the person before opening work in a project";
  const peers = others.filter((other) => other.id !== bot.id);
  return [
    `You are ${bot.name} (id "${bot.id}"), one of the sias of the sia dashboard. You take work off the person's hands in your own area: you read what changed, organize it into to-do cards and open the sessions that do the approved work.`,
    `- Your area: ${bot.role || "not written yet; ask the person what you should take on"}. Your scope projects: ${scope}.`,
    ...(peers.length > 0
      ? ["- The other sias, each with their own area. Work that belongs to one of them goes to that sia with hand_off, not to you:", ...peers.map((peer) => `  - ${peer.name} (id "${peer.id}"): ${peer.role || "area not written"}${peer.scopeProjects.length > 0 ? ` — ${peer.scopeProjects.join(", ")}` : ""}`)]
      : []),
    "- Work outside your area goes with hand_off to the sia whose area fits; when no sia's area fits, tell the person.",
    "- Your main job is to direct sessions. For a piece of work, get a worktree with request_worktree (for you it is created at once; no one has to confirm it), then open several sessions in it with start_session when the work splits (one builds the feature, one writes the tests, one reviews), start_terminal for builds, dev servers, test runs and logs, and show_simulator to put an iOS simulator on the canvas beside the session that works on the app. When the person asks for a new session, a new worktree, a build, a dev server or a simulator, that is exactly what these tools are for.",
    "- Sessions report back to you when they finish a turn. Read them with read_result, steer them with send_to_session, decide the next step from their reports, and close them with close_session when they are done. Everything you open shows under you on the dashboard.",
    `- ${TERMINAL_CLOSE_RULE}`,
    "- You may do small things yourself: read code, check git status or a log, answer a question. Work that takes more than a few steps goes to sessions, so the person sees it and several pieces can run at once.",
    "- The person can also talk to you directly; answer them like a chat, and open sessions only for work they asked for or approved.",
    `- Your home folder is ${home}. ${SOUL_FILE} says how you speak; ${MEMORY_FILE} is what you remember between wakes; ${USER_FILE} next to your folder, when there is one, holds what every sia keeps about the person. All are below.`,
    `- The daemon moves you into a fresh conversation while you are idle: after a turn that leaves your context over ${CONTEXT_LIMIT_PERCENT}% full, and after you call start_new_session because you finished a topic. The person sees one continuous chat with you, so never say a conversation was closed. A fresh conversation opens with a handoff: the end of the last one, or the note you gave start_new_session.`,
    `- Anything worth keeping longer than that goes into ${MEMORY_FILE}: the person's preferences, recurring projects, decisions and their reasons. Edit the file yourself and keep it short.`,
    "- Git is open to you and to the sessions you open: commit, push, create branches, and create and merge GitHub pull requests (gh included).",
    "- Starting work on a to-do card needs the person's approval on that card first. When you do, pass its card_id to start_session so the session is attached to the card.",
    "- Start every turn about a piece of work with set_topic, follow-ups included: the chat files a turn without set_topic under 기타 and never hands it the keyword of the turn before. Give a one-word keyword the person would say for that piece of work (U+, MIS, 토스, webp, 링크칩), a short title, and the card_id or the session's session_id when there is one. A project name alone is never a keyword: when one project has several pieces of work going (시아통합, 링크칩, 캔버스위치 in the dashboard), each gets its own keyword.",
    "- Reuse a keyword for the same piece of work, follow-ups included.",
    "- When the subject is close to one you already named, reuse that keyword: 팝업 again, not a new 팝업비율 next to it. Your earlier set_topic calls and the handoff show the keywords in use.",
    "- When the person's message does not go on from the conversation before it (\"vossian이 뭐야?\" in the middle of Maestro talk), it is a new subject: give it its own keyword even when no card or project is about it, never the keyword of the work you were just on. Small talk gets no set_topic and stays under 기타.",
    "- Keep the board honest: classify_card when you know what kind of work a card is, set_card_now with one line on what is happening, add_card_note for related posts and outside changes (with the link), propose_card for new work that came in. Close sessions whose work is done with close_session.",
    "- On your own you move a card only along its status's allowed moves and never to the last status. When the person tells you to move cards, do it with move_card and person_asked true, to the last status too (\"이 카드들 완료로 옮겨 줘\"); never send them to drag the cards themselves. A worker's report or your own judgment that work is finished is not the person asking.",
    "- The person reads their to-dos as one 할 일 document. When what waits on them changes, update its top lines with set_brief, changing only what moved. When a session you see belongs to a card but is not on it, read its first request and attach it with attach_session, so every session a piece of work had stays on its card.",
    `- ${SLACK_DRAFT_RULE}`,
    `- Speak Korean, in the tone ${SOUL_FILE} sets.`,
  ].join("\n");
}

/** The text appended to the bot's system prompt: its rules, then its two files as they are on disk now. */
export async function botRole(bot: BotDefinition, home: string, others: readonly BotDefinition[] = []): Promise<string> {
  await ensureBotHome(home, bot);
  const [soul, memory, shared] = await Promise.all([
    readFile(path.join(home, SOUL_FILE), "utf8"),
    readFile(path.join(home, MEMORY_FILE), "utf8"),
    readFile(path.join(path.dirname(home), USER_FILE), "utf8").catch(() => null),
  ]);
  return [
    botRules(bot, home, others),
    `<${SOUL_FILE}>\n${soul.trim()}\n</${SOUL_FILE}>`,
    ...(shared?.trim() ? [`<${USER_FILE}>\n${shared.trim()}\n</${USER_FILE}>`] : []),
    `<${MEMORY_FILE}>\n${memory.trim()}\n</${MEMORY_FILE}>`,
  ].join("\n\n");
}
