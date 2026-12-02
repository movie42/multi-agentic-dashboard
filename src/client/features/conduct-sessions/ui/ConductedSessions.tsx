"use client";

import { useState } from "react";
import type { AgentCard } from "@/common/board/types";
import { requestDock, StateBadge } from "@/client/entities/agent";
import { plainMessage } from "@/client/shared/lib/format";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ContextMenu, MenuItem, type MenuPoint } from "@/client/shared/ui/ContextMenu";

function titleOf(agent: AgentCard): string {
  return agent.session?.title ?? agent.title ?? agent.prompt?.split("\n")[0] ?? "제목 없음";
}

interface SessionRowProps {
  worker: AgentCard;
  onMenu?: (worker: AgentCard, at: MenuPoint) => void;
}

function SessionRow({ worker, onMenu }: SessionRowProps) {
  return (
    <button
      type="button"
      onClick={() => requestDock(worker.id)}
      onContextMenu={
        onMenu
          ? (event: React.MouseEvent<HTMLButtonElement>) => {
              event.preventDefault();
              onMenu(worker, { x: event.clientX, y: event.clientY });
            }
          : undefined
      }
      className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-[10px] px-3 py-2 text-left shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint-2"
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <StateBadge agent={worker} />
        <span className="truncate text-[13px] font-semibold">{titleOf(worker)}</span>
      </span>
      <span className="truncate text-[12px] text-muted">{`${worker.repo} · ${worker.worktreeName}`}</span>
      {worker.lastMessage && <span className="line-clamp-2 text-[12px] text-muted">{plainMessage(worker.lastMessage)}</span>}
    </button>
  );
}

interface ConductedSessionsProps {
  workers: AgentCard[];
  /** The sessions one of `workers` handed work to in turn, listed one step in under it. */
  workersOf?: (workerId: string) => AgentCard[];
  /** Closes a listed session's terminal; each row then gets a right-click menu. */
  onCloseSession?: (terminalHandle: string) => void;
  /** Opens a new session for this conductor to conduct; the list then shows even while it is empty. */
  onAddSession?: () => void;
}

/** The sessions a conductor handed work to; each opens as a panel tab. Nothing when there are none and none can be added. */
export function ConductedSessions({ workers, workersOf, onCloseSession, onAddSession }: ConductedSessionsProps) {
  const [menu, setMenu] = useState<{ worker: AgentCard; at: MenuPoint } | null>(null);
  if (workers.length === 0 && !onAddSession) return null;
  const onMenu = onCloseSession ? (worker: AgentCard, at: MenuPoint) => setMenu({ worker, at }) : undefined;
  const closeMenu = () => setMenu(null);
  const menuHandle = menu?.worker.terminalHandle ?? null;
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-muted">지휘하는 세션 {workers.length}</p>
        {onAddSession && (
          <button
            type="button"
            aria-label="지휘할 세션 추가"
            title="이 지휘자가 맡을 새 세션을 열어요"
            onClick={onAddSession}
            className="flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-semibold text-muted hover:bg-tint-2 hover:text-fg"
          >
            {ACTION_ICONS.session}
            추가
          </button>
        )}
      </div>
      <ul className="flex flex-col gap-1">
        {workers.map((worker) => {
          const nested = workersOf?.(worker.id) ?? [];
          return (
            <li key={worker.id} className="flex flex-col gap-1">
              <SessionRow worker={worker} {...(onMenu ? { onMenu } : {})} />
              {nested.length > 0 && (
                <ul aria-label={`${titleOf(worker)} 아래 세션`} className="flex flex-col gap-1 pl-4">
                  {nested.map((each) => (
                    <li key={each.id}>
                      <SessionRow worker={each} {...(onMenu ? { onMenu } : {})} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {menu && onCloseSession && (
        <ContextMenu at={menu.at} label={`${titleOf(menu.worker)} 세션 메뉴`} onClose={closeMenu}>
          <MenuItem
            onSelect={() => {
              closeMenu();
              requestDock(menu.worker.id);
            }}
          >
            열기
          </MenuItem>
          <MenuItem
            tone="danger"
            disabled={!menuHandle}
            onSelect={() => {
              closeMenu();
              if (menuHandle) onCloseSession(menuHandle);
            }}
          >
            세션 닫기
          </MenuItem>
        </ContextMenu>
      )}
    </section>
  );
}
