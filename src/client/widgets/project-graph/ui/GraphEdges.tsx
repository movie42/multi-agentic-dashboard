"use client";

import { arrowIdOf, type EdgeKind, type GraphEdge } from "../model/graph";
import type { Point } from "../model/layout";
import type { Lane } from "./layLines";

export const EDGE_STYLE: Record<EdgeKind, { label: string; stroke: string; dash?: string; marker: boolean; pill: string }> = {
  delegate: { label: "맡김", stroke: "stroke-fg", marker: true, pill: "text-fg" },
  report: { label: "보고", stroke: "stroke-now", dash: "6 5", marker: true, pill: "text-now" },
  next: { label: "끝나면", stroke: "stroke-muted", marker: true, pill: "text-muted" },
  watch: { label: "터미널", stroke: "stroke-muted", dash: "1 4", marker: true, pill: "text-muted" },
  fork: { label: "갈라짐", stroke: "stroke-faint", dash: "2 5", marker: false, pill: "text-muted" },
  overlap: { label: "같은 파일", stroke: "stroke-ask", dash: "6 5", marker: false, pill: "text-ask" },
};

/** 시아's lines are drawn in her colour, so what she opened reads apart from what conductors opened. */
export const SIA_EDGE = { stroke: "stroke-accent", pill: "text-accent" };
/** A line to a terminal is dotted, whoever drew it. */
export const SHELL_DASH = "5 4";

/** A simulator hands its comments and captures over, so its line reads as 맡김 and says what goes along it. */
export const SCREEN_LINE_LABEL = `${EDGE_STYLE.delegate.label} · 화면 코멘트`;

const MARKER_KINDS = ["delegate", "report", "next", "watch", "paused", "sia"] as const;
const MARKER_FILL: Record<(typeof MARKER_KINDS)[number], string> = {
  delegate: "fill-fg",
  report: "fill-now",
  next: "fill-muted",
  watch: "fill-muted",
  paused: "fill-accent",
  sia: "fill-accent",
};

export function EdgeMarkers() {
  return (
    <defs>
      {MARKER_KINDS.map((kind) => (
        <marker key={kind} id={`edge-arrow-${kind}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" className={MARKER_FILL[kind]} />
        </marker>
      ))}
    </defs>
  );
}

export function edgeLabel(edge: GraphEdge): string {
  if (edge.paused) return `${EDGE_STYLE[edge.kind].label} · 멈춤`;
  if (edge.screen) return SCREEN_LINE_LABEL;
  if (edge.toShell && edge.kind === "delegate") return "터미널";
  if (edge.kind === "overlap") return `같은 파일 ${edge.files.length}`;
  if (edge.flow?.name) return `${EDGE_STYLE[edge.kind].label} · ${edge.flow.name}`;
  if (edge.route?.label) return `${EDGE_STYLE[edge.kind].label} · ${edge.route.label}`;
  return EDGE_STYLE[edge.kind].label;
}

interface GraphEdgesProps {
  /** Every line where `layLines` put it. */
  lanes: Lane[];
  selectedId: string | null;
  onSelect: (edge: GraphEdge) => void;
}

/** Start and end of the lane curve as seen from this line, which may run against the lead. */
function endsOf(lane: Lane, edge: GraphEdge): { start: Point; end: Point } {
  const forward = edge.from === lane.lead.from;
  return forward ? { start: lane.geometry.start, end: lane.geometry.end } : { start: lane.geometry.end, end: lane.geometry.start };
}

/**
 * Lines joining the same two boxes are one line in the color of its first kind, with an arrow head at each end a line
 * points at and a tag for each side by side. Lines first, then their tags, so a tag is never covered by another line.
 */
export function GraphEdges({ lanes, selectedId, onSelect }: GraphEdgesProps) {
  const clickable = (edge: GraphEdge) => Boolean(edge.linkId || edge.route || arrowIdOf(edge));
  return (
    <g>
      {lanes.map((lane) => {
        const { lead, geometry } = lane;
        const style = EDGE_STYLE[lead.kind];
        const marker = lead.paused ? "paused" : lead.fromSia ? "sia" : lead.kind;
        const pointsAt = (box: string) => lane.edges.some((edge) => edge.to === box && EDGE_STYLE[edge.kind].marker);
        const target = lane.edges.find(clickable);
        return (
          <g key={lead.id}>
            <path
              d={geometry.d}
              fill="none"
              strokeWidth={lane.edges.some((edge) => edge.id === selectedId) ? 2.6 : 1.6}
              strokeDasharray={lead.toShell ? SHELL_DASH : style.dash}
              className={`${lead.paused ? "stroke-accent" : lead.fromSia ? SIA_EDGE.stroke : style.stroke} ${lane.faint ? "opacity-20" : ""}`}
              markerEnd={pointsAt(lead.to) ? `url(#edge-arrow-${marker})` : undefined}
              markerStart={pointsAt(lead.from) ? `url(#edge-arrow-${marker})` : undefined}
            />
            {target && (
              <path
                d={geometry.d}
                fill="none"
                strokeWidth={14}
                className="cursor-pointer stroke-transparent"
                pointerEvents="stroke"
                data-edge={target.id}
                onClick={() => onSelect(target)}
              />
            )}
          </g>
        );
      })}
      {lanes.map(({ lead, tagged, geometry }) =>
        tagged.length === 0 ? null : (
          <foreignObject key={`label-${lead.id}`} x={geometry.mid.x - 60} y={geometry.mid.y - 11} width={120} height={22} className="overflow-visible">
            <div className="flex h-full items-center justify-center gap-1">
              {tagged.map((edge) => (
                <button
                  key={edge.id}
                  type="button"
                  data-edge={edge.id}
                  title={edge.kind === "overlap" ? edge.files.join("\n") : undefined}
                  onClick={() => clickable(edge) && onSelect(edge)}
                  className={`shrink-0 rounded-full bg-bg px-2 py-0.5 text-[11px] leading-4 font-semibold whitespace-nowrap shadow-[inset_0_0_0_1px_var(--hair)] ${
                    edge.paused ? "text-accent" : edge.fromSia ? SIA_EDGE.pill : EDGE_STYLE[edge.kind].pill
                  } ${edge.id === selectedId ? "shadow-[inset_0_0_0_1.5px_currentColor]" : ""} ${clickable(edge) ? "cursor-pointer hover:bg-tint" : "cursor-default"}`}
                >
                  {edgeLabel(edge)}
                </button>
              ))}
            </div>
          </foreignObject>
        ),
      )}
      {lanes.flatMap((lane) =>
        lane.edges
          .filter((edge) => edge.id === selectedId && (edge.linkId || arrowIdOf(edge)))
          .flatMap((edge) => {
            const at = endsOf(lane, edge);
            return (["from", "to"] as const).map((end) => {
              const point = end === "from" ? at.start : at.end;
              return (
                <circle
                  key={`${edge.id}-${end}`}
                  cx={point.x}
                  cy={point.y}
                  r={6}
                  strokeWidth={2}
                  data-end={end}
                  data-edge-id={edge.id}
                  className="cursor-move fill-bg stroke-focus"
                >
                  <title>끌어서 다른 면이나 다른 상자로 옮기기</title>
                </circle>
              );
            });
          }),
      )}
    </g>
  );
}
