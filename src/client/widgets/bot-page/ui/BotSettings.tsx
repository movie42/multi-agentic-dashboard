"use client";

import { useState } from "react";
import type { BotDefinition } from "@/common/bots/types";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { PendingButton } from "@/client/shared/ui/PendingButton";
import { AssignmentEditor } from "./AssignmentEditor";
import { WatchList, type WatchProject } from "./WatchList";

interface BotSettingsProps {
  bot: BotDefinition;
  projects: WatchProject[];
  onSave: (bot: BotDefinition) => Promise<void>;
}

const FIELD_LABEL = "text-[11px] font-semibold text-muted";
const INPUT = "rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

function wholeNumber(text: string): number | null {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) ? value : null;
}

export function BotSettings({ bot, projects, onSave }: BotSettingsProps) {
  const [workerLimit, setWorkerLimit] = useState(String(bot.workerLimit));
  const [diaryFolder, setDiaryFolder] = useState(bot.diaryFolder ?? "");
  const [watch, setWatch] = useState(bot.watch);
  const [assignments, setAssignments] = useState(bot.assignments);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const save = async () => {
    const limit = wholeNumber(workerLimit);
    if (limit === null || limit < 1 || limit > 10) return setError("일꾼 수는 1에서 10 사이로 적어 주세요.");
    setError(null);
    try {
      await onSave({
        ...bot,
        workerLimit: limit,
        diaryFolder: diaryFolder.trim() || null,
        watch,
        assignments,
      });
      setSavedAt(Date.now());
    } catch (failure) {
      setError(errorMessage(failure));
      throw failure;
    }
  };

  return (
    <section className="flex max-w-3xl flex-col gap-4 border-t border-hair pt-6" aria-label="설정">
      <h2 className="text-[14px] font-bold">설정</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>한 번에 여는 지휘자</span>
          <input
            inputMode="numeric"
            value={workerLimit}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setWorkerLimit(event.target.value)}
            className={`${INPUT} w-20`}
          />
        </label>
      </div>
      <label className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>업무일지 폴더</span>
        <input
          value={diaryFolder}
          placeholder="비워 두면 업무일지에 쓰지 않아요"
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setDiaryFolder(event.target.value)}
          className={INPUT}
        />
      </label>
      <WatchList watch={watch} projects={projects} onChange={setWatch} />
      <AssignmentEditor assignments={assignments} onChange={setAssignments} />
      <div className="flex items-center gap-3">
        <PendingButton
          onRun={save}
          pendingLabel="저장하는 중"
          className="rounded-full bg-fg px-4 py-1.5 text-[13px] leading-none font-semibold text-bg hover:opacity-85 disabled:opacity-40"
        >
          저장
        </PendingButton>
        {error && <span className="text-[12px] text-accent">{error}</span>}
        {!error && savedAt !== null && <span className="text-[12px] text-muted">저장했어요</span>}
      </div>
    </section>
  );
}
