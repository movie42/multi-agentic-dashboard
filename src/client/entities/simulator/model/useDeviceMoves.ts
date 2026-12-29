import { useEffect, useState } from "react";

/** A fold or a turn is over by then, the app's own turning included. */
const MOVE_MS = 3000;

/** Whether a fold or a turn made from here is under way. */
export function useDeviceMoves(): { moving: boolean; start: () => void } {
  const [moves, setMoves] = useState({ made: 0, over: 0 });
  useEffect(() => {
    const timer = setTimeout(() => setMoves((current) => ({ ...current, over: moves.made })), MOVE_MS);
    return () => clearTimeout(timer);
  }, [moves.made]);
  return { moving: moves.made > moves.over, start: () => setMoves((current) => ({ ...current, made: current.made + 1 })) };
}
