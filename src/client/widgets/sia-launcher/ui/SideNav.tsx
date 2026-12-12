"use client";

import { useState } from "react";
import type { AttentionTally } from "@/client/entities/agent";
import { settingsWindowHref } from "@/client/entities/settings";
import { TokenTotal } from "@/client/entities/tokens";
import { UsageMeter } from "@/client/entities/usage";
import { AppStatusPanel } from "@/client/features/apply-app";
import { CanvasColorPanel } from "@/client/features/customize-canvas-color";
import { PromptColorPanel } from "@/client/features/customize-prompt-color";
import { ImportProject } from "@/client/features/import-project";
import { formatClock } from "@/client/shared/lib/format";
import { openWindow } from "@/client/shared/lib/openWindow";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { ResizeHandle } from "@/client/shared/ui/ResizeHandle";
import { useSidebarCollapsed } from "../model/useSidebarCollapsed";

const SETTINGS_WINDOW = { width: 900, height: 720 };
const DEFAULT_WIDTH = 256;
const MIN_WIDTH = 200;
/** The screen beside the menu keeps at least this much. */
const MIN_MAIN = 480;

export interface LauncherPage {
  key: string;
  label: string;
  active: boolean;
  /** Shown after the label, such as the open to-do cards. */
  count?: number;
  run: () => void;
}

/** One sia with a session open: what she is doing and how much waits on the person. */
export interface OpenSia {
  id: string;
  name: string;
  state: "working" | "needs-me" | "idle";
  /** Her sessions waiting on the person. */
  waiting: number;
  /** The session that matters most right now, by title. */
  doing: string | null;
  /** Sessions she handed work to. */
  delegated: number;
  /** Her screen is the one showing. */
  active: boolean;
}

interface SideNavProps {
  /** Everything waiting on the person, for the badge. */
  counts: AttentionTally;
  pages: LauncherPage[];
  /** Sias whose session is open. */
  sias: OpenSia[];
  onOpenSia: (id: string) => void;
  /** The 시아 screen with every sia, asleep ones too. */
  onAllSias: () => void;
  /** The quick menu (⌘K). */
  onQuickMenu: () => void;
  /** New session, terminal and sia for the screen in view. */
  openSection?: React.ReactNode;
  /** When the board last came in, and why the last refresh failed. */
  fetchedAt: number;
  error: string | null;
}

const SHORTCUTS: [string, string][] = [
  ["⌃⌥␣", "어디서든 앱 열기·숨기기"],
  ["⌘B", "메뉴 접기·펴기"],
  ["/ ⌘K", "퀵 메뉴 · 검색"],
  ["j k", "카드 이동"],
  ["r", "빠른 답장"],
  ["o", "첫 결과물 열기"],
  ["e", "터미널 열기"],
  ["esc", "입력창 나가기"],
];

const ROW =
  "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[14px] hover:bg-tint";
const SECTION = "mt-3 px-2.5 text-[11px] font-semibold text-muted";

const STATE_DOT: Record<OpenSia["state"], string> = {
  working: "animate-pulse bg-now",
  "needs-me": "bg-ask",
  idle: "bg-faint",
};

/** The menu on the left edge of every screen: screens, what to open, the open sias, settings and usage. ⌘B folds it. */
export function SideNav({
  counts,
  pages,
  sias,
  onOpenSia,
  onAllSias,
  onQuickMenu,
  openSection,
  fetchedAt,
  error,
}: SideNavProps) {
  const [collapsed, toggle] = useSidebarCollapsed();
  const [settings, setSettings] = useState(false);
  const waiting = counts.needsInput + counts.needsMe;

  if (collapsed) {
    return (
      <button
        type="button"
        aria-label="메뉴 펴기"
        title="메뉴 펴기 · ⌘B"
        onClick={toggle}
        className="fixed top-4 left-4 z-50 flex size-9 items-center justify-center rounded-full bg-accent text-[14px] font-bold text-accent-ink shadow-[0_8px_24px_-6px_var(--faint)] hover:brightness-110"
      >
        S
        {waiting > 0 && (
          <span
            aria-label={`내 차례 ${waiting}`}
            className="absolute -top-1 -right-1 flex min-w-4 items-center justify-center rounded-full bg-ask px-1 text-[10px] leading-4 font-bold text-bg"
          >
            {waiting}
          </span>
        )}
      </button>
    );
  }

  return (
    <>
      <ResizeHandle
        cssVar="--sidebar-w"
        storageKey="agent-control:sidebar-width"
        edge="right"
        defaultWidth={() => DEFAULT_WIDTH}
        min={MIN_WIDTH}
        max={() => window.innerWidth - MIN_MAIN}
        label="왼쪽 메뉴 크기 조절"
        className="fixed inset-y-0 left-[calc(var(--sidebar-w,256px)-4px)]"
      />
      <nav
        aria-label="앱 메뉴"
        className="fixed inset-y-0 left-0 z-40 flex w-[var(--sidebar-w,256px)] flex-col overflow-y-auto border-r border-hair bg-bg p-2"
      >
        <div className="flex items-center gap-2 px-2.5 py-2">
          <span className="text-[15px] font-bold text-accent">
            sia
          </span>
          {waiting > 0 && (
            <span
              aria-label={`내 차례 ${waiting}`}
              className="rounded-full bg-ask px-1.5 text-[11px] leading-5 font-bold text-bg"
            >
              {waiting}
            </span>
          )}
          <button
            type="button"
            aria-label="메뉴 접기"
            title="메뉴 접기 · ⌘B"
            onClick={toggle}
            className="ml-auto rounded-md px-1.5 py-0.5 text-[12px] text-muted hover:bg-tint hover:text-fg"
          >
            ⌘B
          </button>
        </div>

        <p className={SECTION}>화면</p>
        <div className="flex flex-col p-1">
          {pages.map((page) => (
            <button
              key={page.key}
              type="button"
              aria-current={page.active ? "page" : undefined}
              onClick={page.run}
              className={`${ROW} font-semibold ${page.active ? "bg-fg text-bg hover:bg-fg" : ""}`}
            >
              {page.label}
              {page.count ? (
                <span className="ml-auto font-normal opacity-70">
                  {page.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        {openSection}

        <div className="flex items-center pr-1">
          <p className={SECTION}>열린 시아</p>
          <button
            type="button"
            onClick={onAllSias}
            className="mt-3 ml-auto rounded-md px-1.5 py-0.5 text-[11px] text-muted hover:bg-tint hover:text-fg"
          >
            모든 시아
          </button>
        </div>
        {sias.length === 0 ? (
          <p className="px-2.5 py-2 text-[13px] text-muted">
            열린 시아가 없어요
          </p>
        ) : (
          <ul aria-label="열린 시아" className="flex flex-col p-1">
            {sias.map((sia) => (
              <li key={sia.id}>
                <button
                  type="button"
                  aria-current={sia.active ? "page" : undefined}
                  onClick={() => onOpenSia(sia.id)}
                  className={`${ROW} items-start ${sia.active ? "bg-tint" : ""}`}
                >
                  <span
                    aria-hidden
                    className={`mt-1.5 size-2 shrink-0 rounded-full ${STATE_DOT[sia.state]}`}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-2">
                      <span className={`truncate ${sia.active ? "font-semibold" : ""}`}>{sia.name}</span>
                      {sia.waiting > 0 && (
                        <span
                          aria-label={`${sia.name} 내 차례 ${sia.waiting}`}
                          className="ml-auto rounded-full bg-ask px-1.5 text-[11px] leading-5 font-bold text-bg"
                        >
                          {sia.waiting}
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 text-[12px] text-muted">
                      <span className="truncate">{sia.doing ?? "쉬는 중"}</span>
                      {sia.delegated > 0 && <span className="ml-auto shrink-0">{`맡긴 일 ${sia.delegated}`}</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-3 flex flex-col border-t border-hair pt-2">
          <button type="button" onClick={onQuickMenu} className={ROW}>
            <span className="text-muted">{ACTION_ICONS.menu}</span>퀵 메뉴
            <kbd className="ml-auto font-sans text-[11px] text-faint">⌘K</kbd>
          </button>
          <button
            type="button"
            aria-expanded={settings}
            onClick={() => setSettings((value) => !value)}
            className={ROW}
          >
            <span className="text-muted">{ACTION_ICONS.rename}</span>
            설정
            <span className="ml-1 truncate text-[12px] text-muted">
              프로젝트 가져오기 · 앱 상태 · 색
            </span>
          </button>
          {settings && (
            <div className="flex flex-col px-2.5 pb-2 text-[14px]">
              <button
                type="button"
                onClick={() =>
                  openWindow(settingsWindowHref(), SETTINGS_WINDOW, "settings")
                }
                className="flex items-center gap-2 py-1.5 text-left font-semibold hover:underline"
              >
                설정 창 열기
                <span className="truncate text-[12px] font-normal text-muted">
                  Jira 기본 주소
                </span>
              </button>
              <ImportProject />
              <AppStatusPanel />
              <PromptColorPanel />
              <CanvasColorPanel />
              <div className="mt-6 flex flex-col gap-1 text-[11px] text-muted">
                <p className="mb-1 font-bold tracking-[0.04em]">단축키</p>
                {SHORTCUTS.map(([key, label]) => (
                  <span key={key} className="flex items-center gap-2">
                    <kbd className="min-w-7 rounded bg-tint px-1.5 py-0.5 text-center font-mono text-[10px] text-fg">
                      {key}
                    </kbd>
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-auto flex flex-col gap-2 border-t border-hair px-2.5 pt-2.5 pb-1.5">
          <div>
            <p className="mb-1 text-[11px] font-semibold text-muted">
              총 사용 토큰 수
            </p>
            <TokenTotal />
          </div>
          <div>
            <p className="mb-1 text-[11px] font-semibold text-muted">
              Claude 사용량
            </p>
            <UsageMeter />
          </div>
          <p className="text-[11px] text-muted">
            {error ? <span className="text-accent">갱신 실패 · </span> : null}
            {formatClock(fetchedAt)} 갱신
          </p>
        </div>
      </nav>
    </>
  );
}
