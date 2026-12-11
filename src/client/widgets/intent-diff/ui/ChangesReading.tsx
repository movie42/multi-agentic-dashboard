"use client";

import { createContext, useState } from "react";
import { HunkLookup, hunkLookupOf, useIntentDiff, type IntentDiffState } from "@/client/entities/intent-diff";
import { AskBoardContext, useAskBoard, type AskBoard } from "@/client/features/ask-about-diff";
import type { ChangeRange } from "../model/reading";
import { SymbolClick, type SymbolTarget } from "./CodeLines";
import { SymbolPanel } from "./SymbolPanel";

export interface ReadingValue {
  worktreePath: string;
  range: ChangeRange;
  setRange: (range: ChangeRange) => void;
  state: IntentDiffState;
  reload: () => void;
  askBoard: AskBoard;
}

export const Reading = createContext<ReadingValue | null>(null);

interface ChangesReadingProps {
  worktreePath: string;
  initialRange: ChangeRange;
  /** False until the window first shows its changes, so a plain file window never runs the analysis. */
  enabled: boolean;
  children: React.ReactNode;
}

/** One '변경 읽기' result for the whole window: the sidebar and every reading tab share it and its questions. */
export function ChangesReading({ worktreePath, initialRange, enabled, children }: ChangesReadingProps) {
  const [range, setRangeState] = useState(initialRange);
  const { state, reload } = useIntentDiff({ worktreePath, base: range === "working" ? "HEAD" : null }, enabled);
  const result = state.result;
  const askBoard = useAskBoard(worktreePath, result);
  const [symbol, setSymbol] = useState<SymbolTarget | null>(null);

  const setRange = (next: ChangeRange) => {
    setRangeState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("range", next);
    window.history.replaceState(null, "", url);
  };

  return (
    <Reading.Provider value={{ worktreePath, range, setRange, state, reload, askBoard }}>
      <HunkLookup.Provider value={result ? hunkLookupOf(result) : new Map()}>
        <AskBoardContext.Provider value={askBoard}>
          <SymbolClick.Provider value={setSymbol}>
            {children}
            {symbol && result && <SymbolPanel worktreePath={worktreePath} rev={result.range.head} target={symbol} onClose={() => setSymbol(null)} />}
          </SymbolClick.Provider>
        </AskBoardContext.Provider>
      </HunkLookup.Provider>
    </Reading.Provider>
  );
}
