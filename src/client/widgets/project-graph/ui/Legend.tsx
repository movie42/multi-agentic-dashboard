import type { EdgeKind } from "../model/graph";
import { EDGE_STYLE, SHELL_DASH, SIA_EDGE } from "./GraphEdges";

const AGENT_LINES: EdgeKind[] = ["delegate", "report", "next"];
const WORKTREE_LINES: EdgeKind[] = ["fork", "overlap"];
const LEGEND_LABEL: Record<EdgeKind, string> = { delegate: "맡김", report: "보고", next: "끝나면 다음", watch: "터미널 연결", fork: "갈라짐", overlap: "같은 파일 (상자를 고르면 진하게)" };

/** What each line means, pinned to the bottom-left of the canvas. */
interface LegendProps {
  showWorktreeLines: boolean;
  /** 시아 is on this canvas: her lines and the boxes with no line get their own entries. */
  withSia?: boolean;
}

const SIA_LINES: { label: string; dash?: string }[] = [
  { label: "시아가 맡김" },
  { label: "시아가 연 터미널", dash: SHELL_DASH },
];

export function Legend({ showWorktreeLines, withSia = false }: LegendProps) {
  return (
    <div className="pointer-events-none absolute top-4 right-4 flex max-w-[40%] flex-wrap items-center gap-x-4 gap-y-1 rounded-[10px] bg-bg/90 px-3 py-2 text-[12px] text-muted shadow-[inset_0_0_0_1px_var(--hair)]">
      {withSia &&
        SIA_LINES.map((line) => (
          <span key={line.label} className="inline-flex items-center gap-1.5">
            <svg aria-hidden width={28} height={8} viewBox="0 0 28 8">
              <path d="M1 4 H22" fill="none" strokeWidth={1.6} strokeDasharray={line.dash} className={SIA_EDGE.stroke} />
              <path d="M21 1 L27 4 L21 7 z" className="fill-accent" />
            </svg>
            {line.label}
          </span>
        ))}
      {(showWorktreeLines ? [...AGENT_LINES, ...WORKTREE_LINES] : AGENT_LINES).map((kind) => {
        const style = EDGE_STYLE[kind];
        return (
          <span key={kind} className="inline-flex items-center gap-1.5">
            <svg aria-hidden width={28} height={8} viewBox="0 0 28 8">
              <path d="M1 4 H22" fill="none" strokeWidth={1.6} strokeDasharray={style.dash} className={style.stroke} />
              {style.marker && <path d="M21 1 L27 4 L21 7 z" className={style.stroke.replace("stroke-", "fill-")} />}
            </svg>
            {LEGEND_LABEL[kind]}
          </span>
        );
      })}
      {withSia && <span>선 없음 = 사람이 연 세션</span>}
    </div>
  );
}
