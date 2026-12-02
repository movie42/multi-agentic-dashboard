"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { SIA_BOT_ID } from "@/common/bots/types";
import { botKeys, botTodayQueryOptions, checkBotNow, syncBriefing, type BotToday } from "@/client/entities/runner";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { Markdown } from "@/client/shared/ui/Markdown";
import { PendingButton } from "@/client/shared/ui/PendingButton";

interface BriefingProps {
  repoOf: (projectPath: string) => string;
}

const PILL = "rounded-full bg-tint px-3.5 py-1.5 text-[13px] leading-none font-semibold text-muted hover:text-fg";
const HEADING = "text-[12px] font-bold text-muted";

function SyncIcon() {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-[14px] fill-none stroke-current" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M16 8.5A6.2 6.2 0 0 0 4.6 6.4M4 11.5a6.2 6.2 0 0 0 11.4 2.1" />
      <path d="M4.3 3.3v3.4h3.4M15.7 16.7v-3.4h-3.4" />
    </svg>
  );
}

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
}

/** 시아's day at the top of the to-do page: the morning briefing, each project's digest and the wrap-up. */
export function Briefing({ repoOf }: BriefingProps) {
  const today = useQuery(botTodayQueryOptions(SIA_BOT_ID));
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const day = today.data?.day;
  const nextCheck = today.data?.nextCheck ?? null;
  const written = day ? (day.briefing ? 1 : 0) + day.digests.length + (day.wrapup ? 1 : 0) : 0;

  const checkNow = async () => {
    setError(null);
    try {
      await checkBotNow(SIA_BOT_ID);
      await queryClient.invalidateQueries({ queryKey: botKeys.today(SIA_BOT_ID) });
    } catch (failure) {
      setError(errorMessage(failure));
      throw failure;
    }
  };

  const sync = async () => {
    setSyncError(null);
    try {
      const synced = await syncBriefing(SIA_BOT_ID);
      queryClient.setQueryData(botKeys.today(SIA_BOT_ID), (current: BotToday | undefined) => ({ day: synced, nextCheck: current?.nextCheck ?? null }));
      setOpen(true);
    } catch (failure) {
      setSyncError(errorMessage(failure));
      throw failure;
    }
  };

  if (today.error) return null;

  return (
    <section aria-label="sia 브리핑" className="flex flex-col gap-3 rounded-[12px] bg-tint p-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)} className="text-[14px] font-bold">
          {`sia 브리핑 ${open ? "▾" : "▸"}`}
        </button>
        {nextCheck && <span className="text-[12px] text-muted">{`다음 확인 ${clock(nextCheck.at)}`}</span>}
        <PendingButton
          onRun={sync}
          title="카드에 붙은 세션의 마지막 답, 워크트리의 커밋과 변경, PR 상태로 브리핑을 새로 만들어요"
          pendingLabel="동기화 중"
          className={`ml-auto ${PILL} bg-bg`}
        >
          <SyncIcon />
          동기화
        </PendingButton>
        <PendingButton onRun={checkNow} pendingLabel="확인 중" className={`${PILL} bg-bg`}>
          지금 확인
        </PendingButton>
      </div>
      {syncError && <p className="text-[12px] text-accent">{`브리핑을 새로 만들지 못했어요: ${syncError}`}</p>}
      {error && <p className="text-[12px] text-accent">{error}</p>}
      {open && day && written === 0 && <p className="text-[13px] text-muted">오늘 쓴 브리핑이 아직 없어요.</p>}
      {open && day?.briefing && (
        <div className="flex flex-col gap-1">
          <span className={HEADING}>{`브리핑 · ${clock(day.briefing.at)}`}</span>
          <Markdown text={day.briefing.markdown} />
        </div>
      )}
      {open && day && day.digests.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className={HEADING}>하루 요약</span>
          {day.digests.map((digest) => (
            <div key={digest.project} className="flex flex-col gap-0.5" data-digest-project={digest.project}>
              <span className="text-[13px] font-semibold">{repoOf(digest.project)}</span>
              <Markdown text={digest.markdown} />
            </div>
          ))}
        </div>
      )}
      {open && day?.wrapup && (
        <div className="flex flex-col gap-1">
          <span className={HEADING}>{`하루 정리 · ${clock(day.wrapup.at)}`}</span>
          <Markdown text={day.wrapup.markdown} />
        </div>
      )}
    </section>
  );
}
