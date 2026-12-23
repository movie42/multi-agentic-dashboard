"use client";

import type { Rect } from "../model/layout";

const TAB = { w: 56, h: 20 };
const FROM_CORNER = 18;
const OVER_EDGE = 9;

interface FocusTabProps {
  label: string;
  rect: Rect;
  focused: boolean;
  zoom?: number;
  onPress: () => void;
}

export const focusTitle = (focused: boolean) => (focused ? "보던 자리로 돌아가기 (Esc)" : "여기에 화면 맞추기 · 나머지는 그대로 있어요");

export function FocusTab({ label, rect, focused, zoom = 1, onPress }: FocusTabProps) {
  return (
    <g transform={`translate(${rect.x + rect.w - FROM_CORNER} ${rect.y + OVER_EDGE}) scale(${Math.max(1, 1 / zoom)})`}>
      <foreignObject x={-TAB.w} y={-TAB.h} width={TAB.w} height={TAB.h}>
        <div className="flex h-full justify-end">
          <button
            type="button"
            aria-label={`${label} 포커스`}
            aria-pressed={focused}
            title={focusTitle(focused)}
            onClick={onPress}
            className="h-full rounded-full bg-bg px-2.5 text-[11px] leading-none font-semibold whitespace-nowrap text-muted shadow-[inset_0_0_0_1px_var(--faint)] hover:text-fg aria-pressed:bg-fg aria-pressed:text-bg"
          >
            포커스
          </button>
        </div>
      </foreignObject>
    </g>
  );
}
