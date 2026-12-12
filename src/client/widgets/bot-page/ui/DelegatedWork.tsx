"use client";

import type { AgentCard } from "@/common/board/types";
import { groupAgents, useRestOverrides } from "@/client/entities/agent";

interface DelegatedWorkProps {
  /** The sessions the sia handed work to, herself left out. */
  members: AgentCard[];
  onJumpToAgent: (agent: AgentCard) => void;
}

/** 맡긴 일: what a sia opened, the sessions waiting on the person first, then working, then resting. */
export function DelegatedWork({ members, onJumpToAgent }: DelegatedWorkProps) {
  const { restOf } = useRestOverrides();
  if (members.length === 0) return <p className="text-[14px] text-muted">맡긴 일이 없어요</p>;
  const groups = groupAgents(members, restOf);
  const sections = [
    { label: "내 차례", agents: groups.needsMe, tone: "text-ask" },
    { label: "일하는 중", agents: groups.working, tone: "text-now" },
    { label: "쉬는 중", agents: [...groups.paused, ...groups.resting, ...groups.dormant], tone: "text-muted" },
  ].filter((section) => section.agents.length > 0);

  return (
    <div className="flex max-w-[880px] flex-col gap-8">
      {sections.map((section) => (
        <section key={section.label} aria-label={section.label} className="flex flex-col gap-3">
          <h2 className="text-[13px] font-bold text-muted">{`${section.label} ${section.agents.length}`}</h2>
          <ul className="flex flex-col gap-1">
            {section.agents.map((agent) => (
              <li key={agent.id}>
                <button type="button" onClick={() => onJumpToAgent(agent)} className="-mx-3 flex w-full flex-col gap-0.5 rounded-md px-3 py-2 text-left hover:bg-tint">
                  <span className="text-[15px]">{agent.session?.title ?? agent.title ?? agent.worktreeName}</span>
                  <span className="flex min-w-0 gap-2 text-[13px] whitespace-nowrap text-muted">
                    <span className={`shrink-0 ${section.tone}`}>{section.label}</span>
                    <span className="shrink-0">{agent.worktreeName}</span>
                    {agent.lastMessage && <span className="min-w-0 truncate">{agent.lastMessage}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
