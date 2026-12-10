"use client";

import { useEffect, useRef, useState } from "react";
import type { AttentionTally } from "@/client/entities/agent";
import { settingsWindowHref } from "@/client/entities/settings";
import { TokenTotal } from "@/client/entities/tokens";
import { UsageMeter } from "@/client/entities/usage";
import { AppStatusPanel } from "@/client/features/apply-app";
import { CanvasColorPanel } from "@/client/features/customize-canvas-color";
import { PromptColorPanel } from "@/client/features/customize-prompt-color";
import { ImportProject } from "@/client/features/import-project";
import { useCloseLayer } from "@/client/shared/lib/closeLayers";
import { formatClock } from "@/client/shared/lib/format";
import { openWindow } from "@/client/shared/lib/openWindow";
import { useStoredList } from "@/client/shared/lib/useStoredList";
import { ACTION_ICONS } from "@/client/shared/ui/ActionIcons";
import { nearestCorner, parseCorner, type Corner } from "../model/corner";

const CORNER_PREF = "agent-control:sia-button-corner";
/** How far the pointer has to travel before a press turns into a drag. */
const DRAG_START = 6;
const SETTINGS_WINDOW = { width: 900, height: 720 };

export interface LauncherPage {
  key: string;
  label: string;
  active: boolean;
  /** Shown after the label, such as the open to-do cards. */
  count?: number;
  run: () => void;
}

interface SiaLauncherProps {
  /** Everything waiting on the person, for the badge. */
  counts: AttentionTally;
  /** 시아 is answering right now. */
  siaWorking: boolean;
  pages: LauncherPage[];
  /** 시아와 대화: opens or closes the 시아 panel. */
  onTalk: () => void;
  /** The 시아 panel or her full screen is showing. */
  talking: boolean;
  /** The quick menu (⌘K). */
  onQuickMenu: () => void;
  /** New session, terminal and conductor for the screen in view; given the menu's close. */
  openSection?: (close: () => void) => React.ReactNode;
  /** A right panel takes the right edge; a button in a right corner steps to its left edge. */
  rightInset?: "canvas" | "doc" | null;
  /** When the board last came in, and why the last refresh failed. */
  fetchedAt: number;
  error: string | null;
}

const SHORTCUTS: [string, string][] = [
  ["⌃⌥␣", "어디서든 앱 열기·숨기기"],
  ["⌘J", "시아와 대화"],
  ["/ ⌘K", "퀵 메뉴 · 검색"],
  ["j k", "카드 이동"],
  ["r", "빠른 답장"],
  ["o", "첫 결과물 열기"],
  ["e", "터미널 열기"],
  ["esc", "입력창 나가기"],
];

const VERTICAL: Record<Corner, string> = {
  "top-left": "top-5",
  "top-right": "top-5",
  "bottom-left": "bottom-5",
  "bottom-right": "bottom-5",
};

const HORIZONTAL_INSET = {
  none: "right-5",
  canvas: "right-[calc(var(--canvas-panel-w,440px)+20px)]",
  doc: "right-[calc(var(--doc-panel-w,50vw)+20px)]",
} as const;

const MENU_SIDE: Record<Corner, string> = {
  "top-left": "top-full left-0 mt-3",
  "top-right": "top-full right-0 mt-3",
  "bottom-left": "bottom-full left-0 mb-3",
  "bottom-right": "bottom-full right-0 mb-3",
};

const ROW = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[14px] hover:bg-tint";

function cornerClass(corner: Corner, inset: SiaLauncherProps["rightInset"]): string {
  const left = corner.endsWith("left");
  return `${VERTICAL[corner]} ${left ? "left-5" : HORIZONTAL_INSET[inset ?? "none"]}`;
}

/**
 * The one way around the app once the sidebar is gone: a round 시아 button floating over every
 * screen. Dragged, it jumps to the nearest corner and stays there; pressed, it opens its menu
 * toward the middle of the screen.
 */
export function SiaLauncher({ counts, siaWorking, pages, onTalk, talking, onQuickMenu, openSection, rightInset = null, fetchedAt, error }: SiaLauncherProps) {
  const [stored, writeStored] = useStoredList(CORNER_PREF);
  const [dragCorner, setDragCorner] = useState<Corner | null>(null);
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);
  /** The press that just ended was a drag, so the click that follows it does not open the menu. */
  const dragged = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const corner = dragCorner ?? parseCorner(stored[0]);
  const waiting = counts.needsInput + counts.needsMe;
  useCloseLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const cornerAt = (event: React.PointerEvent) => nearestCorner({ x: event.clientX, y: event.clientY }, { w: window.innerWidth, h: window.innerHeight });

  const onPointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    press.current = { x: event.clientX, y: event.clientY, dragging: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    if (!start) return;
    if (!start.dragging && Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG_START) return;
    start.dragging = true;
    setOpen(false);
    setDragCorner(cornerAt(event));
  };
  const onPointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    press.current = null;
    if (!start) return;
    if (!start.dragging) return;
    dragged.current = true;
    writeStored([cornerAt(event)]);
    setDragCorner(null);
  };
  const onClick = () => {
    if (dragged.current) {
      dragged.current = false;
      return;
    }
    setOpen((value) => !value);
    setSettings(false);
  };
  const pick = (run: () => void) => () => {
    run();
    setOpen(false);
  };

  return (
    <div ref={root} data-sia-launcher={corner} className={`fixed z-50 transition-[top,right,bottom,left] duration-200 ${cornerClass(corner, rightInset)}`}>
      {open && (
        <div role="menu" aria-label="시아 메뉴" className={`absolute flex max-h-[80vh] w-80 flex-col overflow-y-auto rounded-[14px] bg-bg p-1.5 shadow-[0_24px_64px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)] ${MENU_SIDE[corner]}`}>
          <button type="button" role="menuitem" onClick={pick(onTalk)} className={`${ROW} font-bold ${talking ? "bg-accent/15 text-accent" : "text-accent"}`}>
            시아와 대화
            <kbd className="ml-auto font-sans text-[11px] font-normal text-faint">⌘J</kbd>
          </button>
          <p className="mt-2 px-2.5 text-[11px] font-semibold text-muted">화면</p>
          <div className="grid grid-cols-4 gap-1 p-1">
            {pages.map((page) => (
              <button
                key={page.key}
                type="button"
                role="menuitemradio"
                aria-checked={page.active}
                onClick={pick(page.run)}
                className={`rounded-md px-1 py-2 text-center text-[13px] font-semibold ${page.active ? "bg-fg text-bg" : "shadow-[inset_0_0_0_1px_var(--hair)] hover:bg-tint"}`}
              >
                {page.label}
                {page.count ? <span className="ml-1 font-normal opacity-70">{page.count}</span> : null}
              </button>
            ))}
          </div>
          {openSection?.(() => setOpen(false))}
          <button type="button" role="menuitem" onClick={pick(onQuickMenu)} className={ROW}>
            <span className="text-muted">{ACTION_ICONS.menu}</span>
            퀵 메뉴
            <kbd className="ml-auto font-sans text-[11px] text-faint">⌘K</kbd>
          </button>
          <button type="button" role="menuitem" aria-expanded={settings} onClick={() => setSettings((value) => !value)} className={ROW}>
            <span className="text-muted">{ACTION_ICONS.rename}</span>
            설정
            <span className="ml-1 truncate text-[12px] text-muted">프로젝트 가져오기 · 앱 상태 · 색</span>
          </button>
          {settings && (
            <div className="flex flex-col px-2.5 pb-2 text-[14px]">
              <button type="button" onClick={() => openWindow(settingsWindowHref(), SETTINGS_WINDOW, "settings")} className="flex items-center gap-2 py-1.5 text-left font-semibold hover:underline">
                설정 창 열기
                <span className="truncate text-[12px] font-normal text-muted">Jira 기본 주소</span>
              </button>
              <ImportProject />
              <AppStatusPanel />
              <PromptColorPanel />
              <CanvasColorPanel />
              <div className="mt-6 flex flex-col gap-1 text-[11px] text-muted">
                <p className="mb-1 font-bold tracking-[0.04em]">단축키</p>
                {SHORTCUTS.map(([key, label]) => (
                  <span key={key} className="flex items-center gap-2">
                    <kbd className="min-w-7 rounded bg-tint px-1.5 py-0.5 text-center font-mono text-[10px] text-fg">{key}</kbd>
                    {label}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-1 flex flex-col gap-2 border-t border-hair px-2.5 pt-2.5 pb-1.5">
            <div>
              <p className="mb-1 text-[11px] font-semibold text-muted">총 사용 토큰 수</p>
              <TokenTotal />
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold text-muted">Claude 사용량</p>
              <UsageMeter />
            </div>
            <p className="text-[11px] text-muted">
              {error ? <span className="text-accent">갱신 실패 · </span> : null}
              {formatClock(fetchedAt)} 갱신
            </p>
          </div>
        </div>
      )}
      <button
        type="button"
        aria-label="시아 메뉴"
        aria-expanded={open}
        title="시아 메뉴 · 끌면 가까운 귀퉁이로 옮겨요"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={onClick}
        onPointerCancel={() => {
          press.current = null;
          setDragCorner(null);
        }}
        className={`relative flex size-14 touch-none items-center justify-center rounded-full bg-accent text-[22px] font-bold text-accent-ink shadow-[0_8px_24px_-6px_var(--faint)] select-none ${
          dragCorner ? "cursor-grabbing ring-4 ring-accent/30" : "cursor-pointer hover:brightness-110"
        } ${talking ? "ring-2 ring-fg ring-offset-2 ring-offset-bg" : ""}`}
      >
        S
        {waiting > 0 && (
          <span aria-label={`내 차례 ${waiting}`} className="absolute -top-1 -right-1 flex min-w-5 items-center justify-center rounded-full bg-ask px-1 text-[11px] leading-5 font-bold text-bg">
            {waiting}
          </span>
        )}
        {siaWorking && <span aria-label="시아 작업 중" className="absolute right-0 bottom-0 size-3.5 animate-pulse rounded-full border-2 border-bg bg-now" />}
      </button>
    </div>
  );
}
