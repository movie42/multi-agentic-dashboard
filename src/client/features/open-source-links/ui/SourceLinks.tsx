"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ActionRequest } from "@/common/actions/schema";
import type { AgentCard, WorktreeSummary } from "@/common/board/types";
import { collectSourceLinks, type SourceLinkKind } from "@/common/sourceLinks/sourceLinks";
import { cardsOfAgent, todoBoardQueryOptions } from "@/client/entities/todo";

interface SourceLinksProps {
  agent: AgentCard;
  worktree: WorktreeSummary | null;
  onAction: (action: ActionRequest) => Promise<void>;
}

const IDLE_STALE_MS = 30_000;
const SHOWN_BEFORE_FOLD = 3;

const KIND_MARK: Record<SourceLinkKind, string> = { notion: "PRD", jira: "Jira", figma: "Figma" };

const KIND_OPENS_IN: Record<SourceLinkKind, string> = {
  notion: "Notion 앱, 없으면 브라우저로 열기",
  jira: "브라우저로 열기",
  figma: "Figma 앱, 없으면 브라우저로 열기",
};

const CHIP = "flex max-w-48 items-center gap-1.5 rounded-md px-2 py-1 shadow-[inset_0_0_0_1px_var(--hair)]";

/** The PRD, Jira issue and Figma file this session leans on, from its to-do card, branch, flow task and first request. */
export function SourceLinks({ agent, worktree, onAction }: SourceLinksProps) {
  const boardQuery = useQuery({ ...todoBoardQueryOptions(), refetchInterval: false, staleTime: IDLE_STALE_MS });
  const [unfolded, setUnfolded] = useState(false);
  const cards = cardsOfAgent(boardQuery.data?.cards ?? [])(agent);
  const links = collectSourceLinks({
    links: [
      ...cards.flatMap((card) => card.links.map((link) => ({ url: link.url, label: null }))),
      ...(worktree?.flowTasks ?? []).flatMap((task) => task.links),
    ],
    jira: [
      ...cards.flatMap((card) => card.jira),
      ...(worktree && worktree.jira.kind !== "not-applicable" ? [{ key: worktree.jira.key, url: worktree.jira.url }] : []),
    ],
    texts: [agent.prompt ?? "", ...cards.map((card) => card.memo)],
  });
  if (links.length === 0) return null;
  const shown = unfolded ? links : links.slice(0, SHOWN_BEFORE_FOLD);
  const folded = links.length - shown.length;

  return (
    <span className="contents">
      {shown.map((link) => {
        const body = (
          <>
            <span className="font-mono text-[10px] opacity-60">{KIND_MARK[link.kind]}</span>
            <span className="truncate">{link.label}</span>
          </>
        );
        const url = link.url;
        return url ? (
          <button
            key={`${link.kind}:${url}`}
            type="button"
            data-source-link={link.kind}
            onClick={() => void onAction({ type: "open-source-link", url })}
            title={`${link.label}\n${url}\n클릭: ${KIND_OPENS_IN[link.kind]}`}
            className={`${CHIP} font-semibold hover:bg-fg hover:text-bg`}
          >
            {body}
          </button>
        ) : (
          <span key={`${link.kind}:${link.label}`} data-source-link={link.kind} title="Jira 주소를 몰라 열 수 없어요. 설정 창에서 Jira 기본 주소를 넣으면 열려요" className={`${CHIP} text-muted`}>
            {body}
          </span>
        );
      })}
      {folded > 0 && (
        <button type="button" onClick={() => setUnfolded(true)} title="나머지 링크 펼치기" className={`${CHIP} text-muted hover:text-fg`}>
          +{folded}
        </button>
      )}
    </span>
  );
}
