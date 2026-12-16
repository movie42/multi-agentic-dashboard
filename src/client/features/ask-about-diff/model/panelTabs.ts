import { z } from "zod";
import { attachmentKey, type PanelAttachment } from "./panelAttachment";

/**
 * Where a tab's messages go: an ask thread (null until the first question starts one), a running session, a session to launch,
 * or a launched session not on the board yet — `baseline` holds the sessions that existed before it, `prompt` what was sent.
 */
export type PanelTarget =
  | { kind: "ask"; threadId: string | null }
  | { kind: "session"; agentId: string }
  | { kind: "new-session" }
  | { kind: "launching"; baseline: string[]; prompt: string };

export interface PanelTab {
  id: string;
  target: PanelTarget;
  attachments: PanelAttachment[];
}

export interface PanelTabs {
  tabs: PanelTab[];
  activeId: string;
}

const freshTab = (id: string): PanelTab => ({ id, target: { kind: "ask", threadId: null }, attachments: [] });

export function firstTabs(id: string): PanelTabs {
  return { tabs: [freshTab(id)], activeId: id };
}

export function openTab(state: PanelTabs, id: string): PanelTabs {
  const at = state.tabs.findIndex((tab) => tab.id === state.activeId);
  return { tabs: state.tabs.toSpliced(at + 1, 0, freshTab(id)), activeId: id };
}

export function closeTab(state: PanelTabs, id: string, freshId: string): PanelTabs {
  const at = state.tabs.findIndex((tab) => tab.id === id);
  const tabs = state.tabs.filter((tab) => tab.id !== id);
  if (tabs.length === 0) return firstTabs(freshId);
  if (id !== state.activeId) return { ...state, tabs };
  const neighbour = tabs[Math.min(at, tabs.length - 1)] ?? tabs[0];
  return { tabs, activeId: neighbour?.id ?? freshId };
}

function updateActive(state: PanelTabs, update: (tab: PanelTab) => PanelTab): PanelTabs {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === state.activeId ? update(tab) : tab)) };
}

export function attach(state: PanelTabs, attachment: PanelAttachment): PanelTabs {
  const key = attachmentKey(attachment);
  return updateActive(state, (tab) => {
    const at = tab.attachments.findIndex((item) => attachmentKey(item) === key);
    return {
      ...tab,
      attachments: at >= 0 ? tab.attachments.map((item, index) => (index === at ? attachment : item)) : [...tab.attachments, attachment],
    };
  });
}

export function detach(state: PanelTabs, key: string): PanelTabs {
  return updateActive(state, (tab) => ({ ...tab, attachments: tab.attachments.filter((item) => attachmentKey(item) !== key) }));
}

export function clearAttachments(state: PanelTabs): PanelTabs {
  return updateActive(state, (tab) => ({ ...tab, attachments: [] }));
}

export function setTarget(state: PanelTabs, target: PanelTarget): PanelTabs {
  return updateActive(state, (tab) => ({ ...tab, target }));
}

export function setTabTarget(state: PanelTabs, tabId: string, target: PanelTarget): PanelTabs {
  return { ...state, tabs: state.tabs.map((tab) => (tab.id === tabId ? { ...tab, target } : tab)) };
}

/** The board reads a session's first prompt from its transcript, so the start of the text is compared with spacing ignored. */
function startsAlike(sent: string, prompt: string | null): boolean {
  const normal = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 60);
  return prompt !== null && normal(sent) === normal(prompt);
}

/** Points each launching tab at the new session it started, skipping sessions another tab already talks to. */
export function claimLaunches(state: PanelTabs, sessions: { id: string; prompt: string | null }[]): PanelTabs {
  const claimed = new Set(state.tabs.flatMap((tab) => (tab.target.kind === "session" ? [tab.target.agentId] : [])));
  const tabs = state.tabs.map((tab) => {
    const { target } = tab;
    if (target.kind !== "launching") return tab;
    const found = sessions.find((agent) => !target.baseline.includes(agent.id) && !claimed.has(agent.id) && startsAlike(target.prompt, agent.prompt));
    if (!found) return tab;
    claimed.add(found.id);
    return { ...tab, target: { kind: "session" as const, agentId: found.id } };
  });
  return tabs.every((tab, index) => tab === state.tabs[index]) ? state : { ...state, tabs };
}

const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ask"), threadId: z.string().nullable() }),
  z.object({ kind: z.literal("session"), agentId: z.string() }),
  z.object({ kind: z.literal("new-session") }),
  z.object({ kind: z.literal("launching"), baseline: z.array(z.string()), prompt: z.string() }),
]);
const savedSchema = z.object({ tabs: z.array(z.object({ id: z.string(), target: targetSchema })).min(1), activeId: z.string() });

/** Tabs and their targets survive a reload; attachments describe the screen at that moment and do not. */
export function saveTabs(state: PanelTabs): string {
  return JSON.stringify({ tabs: state.tabs.map(({ id, target }) => ({ id, target })), activeId: state.activeId });
}

export function restoreTabs(raw: string | null, freshId: string): PanelTabs {
  if (raw === null) return firstTabs(freshId);
  const parsed = savedSchema.safeParse((() => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  })());
  if (!parsed.success) return firstTabs(freshId);
  const tabs = parsed.data.tabs.map((tab) => ({ ...tab, attachments: [] }));
  const activeId = tabs.some((tab) => tab.id === parsed.data.activeId) ? parsed.data.activeId : (tabs[0]?.id ?? freshId);
  return { tabs, activeId };
}

