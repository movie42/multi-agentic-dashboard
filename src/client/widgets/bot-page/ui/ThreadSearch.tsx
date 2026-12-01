"use client";

import { useQuery } from "@tanstack/react-query";
import type { MessageRole, ThreadSearchHit } from "@/common/bots/thread";
import { botThreadSearchQueryOptions } from "@/client/entities/runner";
import { errorMessage } from "@/client/shared/model/errorMessage";
import { boundaryBetween } from "../model/boundary";

const ROW = "flex w-full items-baseline gap-3 rounded-lg px-3 py-2 text-left text-[14px] hover:bg-tint-2";
const STAMP = "shrink-0 text-[12px] text-muted tabular-nums";

function hitStamp(hit: ThreadSearchHit, now: number): string {
  if (hit.at === null) return "";
  const time = new Date(hit.at).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  return `${boundaryBetween(null, hit.at, now).label} ${time}`;
}

interface ThreadSearchProps {
  botId: string;
  botName: string;
  now: number;
  query: string;
  onQuery: (query: string) => void;
  label: string;
  /** Which conversations' hits to show. */
  accept: (hit: ThreadSearchHit) => boolean;
  onPick: (hit: ThreadSearchHit) => void;
  /** Lays the hits over what is below, for a search box sitting in a toolbar. */
  overlay?: boolean;
}

/** A keyword search over everything said in the bot's chat; picking a hit goes to that message. */
export function ThreadSearch({ botId, botName, now, query, onQuery, label, accept, onPick, overlay = false }: ThreadSearchProps) {
  const search = useQuery(botThreadSearchQueryOptions(botId, query));
  const roleLabel: Record<MessageRole, string> = { person: "사람", bot: botName, notice: "알림" };
  const searching = query.trim().length > 0;
  const hits = (search.data ?? []).filter(accept);

  const results = !searching ? null : search.error ? (
    <p className="px-3 py-2 text-[13px] text-accent">{`찾지 못했어요: ${errorMessage(search.error)}`}</p>
  ) : search.isPending ? (
    <p className="px-3 py-2 text-[13px] text-muted">찾는 중…</p>
  ) : hits.length === 0 ? (
    <p className="px-3 py-2 text-[13px] text-muted">맞는 말이 없어요</p>
  ) : (
    <ul aria-label="찾은 말" className="flex flex-col gap-0.5">
      {hits.map((hit) => (
        <li key={hit.messageId}>
          <button type="button" onClick={() => onPick(hit)} className={ROW}>
            <span className={STAMP}>{hitStamp(hit, now)}</span>
            <span className="shrink-0 text-[12px] font-semibold text-muted">{roleLabel[hit.role]}</span>
            <span className="min-w-0 flex-1 truncate">{hit.snippet}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className={overlay ? "relative w-60 shrink-0" : "flex flex-col gap-3"}>
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => onQuery(event.target.value)}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.key === "Escape") onQuery("");
        }}
        className={`w-full rounded-full bg-tint outline-none placeholder:text-muted focus:shadow-[inset_0_0_0_1.5px_var(--faint)] ${overlay ? "px-3.5 py-1.5 text-[13px]" : "px-4 py-2 text-[14px]"}`}
      />
      {results &&
        (overlay ? (
          <div className="absolute top-full left-0 z-30 mt-1.5 max-h-[60vh] w-[min(36rem,80vw)] overflow-y-auto rounded-[12px] bg-bg p-1.5 shadow-[0_16px_40px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]">
            {results}
          </div>
        ) : (
          results
        ))}
    </div>
  );
}
