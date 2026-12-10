"use client";

import { useState } from "react";
import { BOT_LIMIT_MAX } from "@/common/bots/types";
import { saveTotalLimit } from "@/client/entities/runner";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";

interface TotalLimitFieldProps {
  /** The saved app-wide limit; null while it is off. */
  initial: number | null;
}

const INPUT = "w-20 rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

/** The limit on sessions all sias together keep open. Off by default; terminals are not counted. */
export function TotalLimitField({ initial }: TotalLimitFieldProps) {
  const [on, setOn] = useState(initial !== null);
  const [value, setValue] = useState(String(initial ?? 10));
  const [message, setMessage] = useState<string | null>(null);

  const handleSave = async () => {
    const limit = on ? Number(value) : null;
    if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > BOT_LIMIT_MAX)) return setMessage(`전체 상한은 1에서 ${BOT_LIMIT_MAX} 사이로 적어 주세요.`);
    try {
      await saveTotalLimit(limit);
      setMessage("저장했어요");
    } catch (failure) {
      setMessage(errorMessage(failure));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 text-[13px]">
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={on} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setOn(event.target.checked)} />
        모든 시아를 합친 세션 상한 켜기
      </label>
      {on && (
        <input
          aria-label="모든 시아를 합친 세션 상한"
          inputMode="numeric"
          value={value}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setValue(event.target.value)}
          className={INPUT}
        />
      )}
      <PendingButton onRun={handleSave} pendingLabel="저장 중" className="rounded-full bg-tint px-3 py-1 text-[12px] font-semibold hover:opacity-85">
        전체 상한 저장
      </PendingButton>
      {message && <span className="text-[12px] text-muted">{message}</span>}
    </div>
  );
}
