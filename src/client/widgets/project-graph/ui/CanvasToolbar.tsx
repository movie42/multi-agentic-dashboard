"use client";

import { SKETCH_TOOLS, type SketchTool } from "./SketchLayer";

/** `select` edits, `hand` only pans, `agent` places an agent shape, the rest draw. */
export type PointerTool = "select" | "hand" | SketchTool;

const ICON = "h-4 w-4 fill-none stroke-current stroke-[1.6] [stroke-linecap:round] [stroke-linejoin:round]";
const BUTTON = "rounded-[8px] px-2 py-1.5 text-muted hover:bg-tint aria-checked:bg-fg aria-checked:text-bg";
const GROUP = "flex items-center gap-0.5";
const DIVIDER = <span aria-hidden className="mx-1 h-6 w-px bg-hair" />;

export const POINTER_TOOLS: ReadonlyArray<{ tool: "select" | "hand"; label: string; key: string; code: string; hint: string; icon: React.ReactNode }> = [
  { tool: "select", label: "편집", key: "V", code: "KeyV", hint: "상자를 옮기고, 빈 곳을 끌어 여러 개 골라요", icon: <path d="M3.5 2.5l9 4.2-3.9 1.2-1.3 3.9z" /> },
  {
    tool: "hand",
    label: "이동",
    key: "H",
    code: "KeyH",
    hint: "어디를 끌어도 캔버스가 움직여요",
    icon: <path d="M5.5 8V3.8a1 1 0 0 1 2 0V7.5M7.5 7V3a1 1 0 0 1 2 0v4M9.5 7.2V4a1 1 0 0 1 2 0v5c0 2.8-1.8 4.5-4.2 4.5-1.6 0-2.6-.7-3.5-2L2.6 9.2a1 1 0 0 1 1.6-1.2L5.5 9.5" />,
  },
];

interface CanvasToolbarProps {
  tool: PointerTool;
  zoom: number;
  onTool: (tool: PointerTool) => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  /** The 시아 button, next to the agent tool. */
  sia?: React.ReactNode;
  /** The 보기 menu, before the zoom buttons. */
  view?: React.ReactNode;
}

function ToolButton({ label, keyName, hint, checked, onClick, icon }: { label: string; keyName: string; hint: string; checked: boolean; onClick: () => void; icon: React.ReactNode }) {
  return (
    <button type="button" role="radio" aria-checked={checked} aria-label={label} title={`${label} (${keyName}) · ${hint}`} onClick={onClick} className={BUTTON}>
      <svg viewBox="0 0 16 16" className={ICON} aria-hidden>
        {icon}
      </svg>
    </button>
  );
}

/** The canvas's one toolbar at the bottom centre, FigJam style: pointer | agents | drawing | view and zoom. */
export function CanvasToolbar({ tool, zoom, onTool, onZoomIn, onZoomOut, onFit, sia, view }: CanvasToolbarProps) {
  const toggle = (next: SketchTool) => onTool(tool === next ? "select" : next);
  const agentTool = SKETCH_TOOLS.find((entry) => entry.tool === "agent");
  return (
    <div role="radiogroup" aria-label="캔버스 도구" className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center rounded-[12px] bg-bg p-1 text-[13px] shadow-[0_10px_30px_-12px_var(--faint),inset_0_0_0_1px_var(--hair)]">
      <div role="group" aria-label="포인터" className={GROUP}>
        {POINTER_TOOLS.map((option) => (
          <ToolButton key={option.tool} label={option.label} keyName={option.key} hint={option.hint} checked={tool === option.tool} onClick={() => onTool(option.tool)} icon={option.icon} />
        ))}
      </div>
      {DIVIDER}
      <div role="group" aria-label="에이전트" className={GROUP}>
        {agentTool && <ToolButton label={agentTool.label} keyName={agentTool.key} hint={agentTool.hint} checked={tool === "agent"} onClick={() => toggle("agent")} icon={agentTool.icon} />}
        {sia}
      </div>
      {DIVIDER}
      <div role="group" aria-label="그리기" className={GROUP}>
        {SKETCH_TOOLS.filter((entry) => entry.tool !== "agent").map((option) => (
          <ToolButton key={option.tool} label={option.label} keyName={option.key} hint={option.hint} checked={tool === option.tool} onClick={() => toggle(option.tool)} icon={option.icon} />
        ))}
      </div>
      {DIVIDER}
      <div role="group" aria-label="보기와 확대" className={GROUP}>
        {view}
        <button type="button" onClick={onZoomOut} title="축소" aria-label="축소" className="rounded-[8px] px-2.5 py-1.5 hover:bg-tint">
          −
        </button>
        <button type="button" onClick={onFit} title="전체가 보이게 맞추기" className="w-12 rounded-[8px] py-1.5 text-[11px] font-semibold hover:bg-tint">
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" onClick={onZoomIn} title="확대 (⌘ + 휠)" aria-label="확대" className="rounded-[8px] px-2.5 py-1.5 hover:bg-tint">
          +
        </button>
      </div>
    </div>
  );
}
