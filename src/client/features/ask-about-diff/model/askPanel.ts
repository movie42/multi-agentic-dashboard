import { createContext } from "react";
import type { AskAnchor, AskContext } from "@/common/intentDiff/types";

export interface AskPick {
  anchor: AskAnchor;
  context: AskContext;
}

export interface AskPanelControl {
  pick: (pick: AskPick) => void;
  focus: (threadId: string) => void;
}

export const AskPanelContext = createContext<AskPanelControl | null>(null);
