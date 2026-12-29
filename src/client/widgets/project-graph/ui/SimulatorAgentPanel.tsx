"use client";

import { useEffect } from "react";
import { deviceAgentUrl, saveScreen, useSimulators } from "@/client/entities/simulator";
import { AskBoardContext, AskPanel, useAskBoard, usePanelTabs } from "@/client/features/ask-about-diff";
import type { AgentCard } from "@/common/board/types";
import { receiverOf } from "@/common/sketch/screenComments";
import type { SketchItem } from "@/common/sketch/types";

const TAB_PREFIX = "device:";
const ANSWER_POLL_MS = 3000;

export const deviceTab = (udid: string) => `${TAB_PREFIX}${udid}`;

/** The device a panel tab is about; null for a session's tab. */
export const deviceOfTab = (tabId: string): string | null => (tabId.startsWith(TAB_PREFIX) ? tabId.slice(TAB_PREFIX.length) : null);

export interface CanvasDevice {
  udid: string;
  name: string;
  /** The sessions its cards are joined to by an arrow. */
  joined: string[];
}

/** Every device shown on the canvas, once each. */
export function devicesOn(items: readonly SketchItem[]): CanvasDevice[] {
  const cards = items.flatMap((item) => (item.kind === "simulator" && item.device ? [{ ...item.device, joined: receiverOf(item.id, items) }] : []));
  return [...new Set(cards.map(({ udid }) => udid))].flatMap((udid) => {
    const same = cards.filter((card) => card.udid === udid);
    const [first] = same;
    return first ? [{ udid, name: first.name, joined: [...new Set(same.flatMap(({ joined }) => joined ?? []))] }] : [];
  });
}

interface SimulatorAgentPanelProps {
  udid: string;
  name: string;
  /** Sessions joined to the device, which can be told things from here too. */
  sessions: AgentCard[];
  onClose: () => void;
}

/** The file window's agent panel, about one simulator: its agent sees the screen and works the device itself. */
export function SimulatorAgentPanel({ udid, name, sessions, onClose }: SimulatorAgentPanelProps) {
  const board = useAskBoard(deviceTab(udid), null, deviceAgentUrl(udid));
  const [tabs, onTabs] = usePanelTabs(deviceTab(udid));
  const booted = useSimulators().data?.some((device) => device.udid === udid && device.booted) ?? false;
  // Behind another tab the panel is gone and the answer goes on without it, so what it missed is read again.
  const missed = board.threads.some((thread) => {
    const last = thread.turns.at(-1);
    return last?.answer === null && last.error === null && !board.live[thread.id];
  });
  const { reload } = board;
  useEffect(() => {
    if (!missed) return;
    const timer = setInterval(reload, ANSWER_POLL_MS);
    return () => clearInterval(timer);
    // `reload` only bumps a counter; it is a new function on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missed]);

  return (
    <AskBoardContext value={board}>
      <AskPanel
        worktreePath={null}
        sessions={sessions}
        tabs={tabs}
        onTabs={onTabs}
        screen={
          booted
            ? { key: `screen:${name}`, label: `${name} 화면`, detail: null, load: async () => ({ kind: "screen", device: name, path: await saveScreen(udid) }) }
            : null
        }
        focusKey={0}
        onClose={onClose}
      />
    </AskBoardContext>
  );
}
