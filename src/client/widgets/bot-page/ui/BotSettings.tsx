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

const DAYS = ["일", "월", "화", "수", "목", "금", "토"];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const FIELD_LABEL = "text-[11px] font-semibold text-muted";
const INPUT = "rounded-md bg-tint px-2 py-1.5 text-[13px] outline-none focus:shadow-[inset_0_0_0_1.5px_var(--faint)]";

function wholeNumber(text: string): number | null {
  const value = Number(text);
  return text.trim() && Number.isInteger(value) ? value : null;
}

export function BotSettings({ bot, projects, onSave }: BotSettingsProps) {
  const [weekdays, setWeekdays] = useState(bot.schedule.weekdays);
  const [startHour, setStartHour] = useState(bot.schedule.startHour);
  const [endHour, setEndHour] = useState(bot.schedule.endHour);
  const [interval, setIntervalText] = useState(String(bot.schedule.intervalMinutes));
  const [workerLimit, setWorkerLimit] = useState(String(bot.workerLimit));
  const [diaryFolder, setDiaryFolder] = useState(bot.diaryFolder ?? "");
  const [watch, setWatch] = useState(bot.watch);
  const [assignments, setAssignments] = useState(bot.assignments);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const toggleDay = (day: number) =>
    setWeekdays((current) => (current.includes(day) ? current.filter((each) => each !== day) : [...current, day].sort((a, b) => a - b)));

  const save = async () => {
    const intervalMinutes = wholeNumber(interval);
    const limit = wholeNumber(workerLimit);
    if (startHour > endHour) return setError("끝 시각이 시작 시각보다 빨라요.");
    if (intervalMinutes === null || intervalMinutes < 15) return setError("간격은 15분 이상으로 적어 주세요.");
    if (limit === null || limit < 1 || limit > 10) return setError("일꾼 수는 1에서 10 사이로 적어 주세요.");
    setError(null);
    try {
      await onSave({
        ...bot,
        schedule: { weekdays, startHour, endHour, intervalMinutes },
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
      <fieldset className="flex flex-col gap-1.5">
        <legend className={FIELD_LABEL}>확인하는 요일</legend>
        <div className="mt-1.5 flex gap-1.5">
          {DAYS.map((label, day) => (
            <button
              key={label}
              type="button"
              aria-pressed={weekdays.includes(day)}
              onClick={() => toggleDay(day)}
              className="size-8 rounded-full text-[13px] font-semibold text-muted shadow-[inset_0_0_0_1px_var(--hair)] aria-pressed:bg-fg aria-pressed:text-bg aria-pressed:shadow-none"
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>확인 시작</span>
          <select value={startHour} onChange={(event: React.ChangeEvent<HTMLSelectElement>) => setStartHour(Number(event.target.value))} className={INPUT}>
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>{`${hour}시`}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>확인 끝</span>
          <select value={endHour} onChange={(event: React.ChangeEvent<HTMLSelectElement>) => setEndHour(Number(event.target.value))} className={INPUT}>
            {HOURS.map((hour) => (
              <option key={hour} value={hour}>{`${hour}시`}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className={FIELD_LABEL}>간격 (분)</span>
          <input
            inputMode="numeric"
            value={interval}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) => setIntervalText(event.target.value)}
            className={`${INPUT} w-20`}
          />
        </label>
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
