import { useEffect, useState } from "react";
import { clockOf } from "@/common/sketch/captures";

/** How long it has been recording, counting up. */
export function RecordingTime({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return <span className="pr-1 text-[12px] font-semibold text-accent tabular-nums">{clockOf((now - since) / 1000)}</span>;
}
