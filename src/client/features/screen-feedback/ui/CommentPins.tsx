import { useState } from "react";
import { areaBetween, type ScreenArea } from "@/common/sketch/screenComments";
import type { ScreenComment, ScreenFrame, SketchPoint } from "@/common/sketch/types";
import { attachmentUrl } from "@/client/shared/api/actions";

interface CommentPinsProps {
  frame: ScreenFrame;
  /** Every comment of the screen; the ones made on another frozen screen are not drawn but keep their number. */
  comments: readonly ScreenComment[];
  /** False while another canvas tool is on: presses then go to the canvas. */
  interactive: boolean;
  onSave: (comment: ScreenComment) => void;
  onRemove: (id: string) => void;
}

const BUTTON = "rounded-[6px] px-2 py-1 text-[12px] font-semibold";
const keep = (event: React.SyntheticEvent) => event.stopPropagation();

function shareOf(event: React.PointerEvent<SVGElement>): SketchPoint {
  const box = event.currentTarget.getBoundingClientRect();
  return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
}

/** A frozen screen to comment on, Figma style: a press pins a point, a drag pins an area. The picture itself is never changed. */
export function CommentPins({ frame, comments, interactive, onSave, onRemove }: CommentPinsProps) {
  const [drag, setDrag] = useState<{ start: SketchPoint; end: SketchPoint } | null>(null);
  const [open, setOpen] = useState<ScreenComment | null>(null);
  const radius = Math.min(frame.width, frame.height) * 0.045;

  const outline = ({ x, y, w, h }: ScreenArea, dimmed = false) =>
    w > 0 || h > 0 ? (
      <rect
        x={x * frame.width}
        y={y * frame.height}
        width={w * frame.width}
        height={h * frame.height}
        strokeWidth={radius / 6}
        className={`pointer-events-none fill-focus/10 stroke-focus ${dimmed ? "opacity-40" : ""}`}
      />
    ) : null;

  const onDown = (event: React.PointerEvent<SVGElement>) => {
    if (!interactive || event.button !== 0) return;
    event.stopPropagation();
    if (typeof event.currentTarget.setPointerCapture === "function") event.currentTarget.setPointerCapture(event.pointerId);
    const start = shareOf(event);
    setDrag({ start, end: start });
  };
  const onMove = (event: React.PointerEvent<SVGElement>) => {
    if (!drag) return;
    event.stopPropagation();
    setDrag({ ...drag, end: shareOf(event) });
  };
  const onUp = (event: React.PointerEvent<SVGElement>) => {
    if (!drag) return;
    event.stopPropagation();
    setDrag(null);
    setOpen({ id: crypto.randomUUID(), frame, ...areaBetween(drag.start, shareOf(event)), text: "", sent: false });
  };
  const save = () => {
    if (open) onSave(open);
    setOpen(null);
  };

  const isNew = open !== null && !comments.some((comment) => comment.id === open.id);
  const pins = comments.map((comment, index) => ({ comment, number: index + 1 })).filter(({ comment }) => comment.frame.path === frame.path);

  return (
    <div className="flex h-full min-h-0 flex-col gap-1.5">
      <svg viewBox={`0 0 ${frame.width} ${frame.height}`} className="min-h-0 w-full flex-1">
        <image href={attachmentUrl(frame.path)} width={frame.width} height={frame.height} />
        <rect
          data-testid="comment-surface"
          width={frame.width}
          height={frame.height}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setDrag(null)}
          className={`fill-transparent ${interactive ? "cursor-crosshair" : ""}`}
        />
        {drag && outline(areaBetween(drag.start, drag.end))}
        {isNew && outline(open)}
        {isNew && <circle cx={open.x * frame.width} cy={open.y * frame.height} r={radius} className="pointer-events-none fill-focus" />}
        {pins.map(({ comment, number }) => (
          <g key={comment.id}>
            {outline(comment, comment.sent)}
            <g
              role="button"
              tabIndex={0}
              aria-label={`코멘트 ${number}${comment.sent ? " 보냄" : ""}`}
              onPointerDown={keep}
              onClick={() => setOpen(comment)}
              onKeyDown={(event) => {
                if (event.key === "Enter") setOpen(comment);
              }}
              className={`cursor-pointer ${comment.sent ? "opacity-40" : ""}`}
            >
              <circle cx={comment.x * frame.width} cy={comment.y * frame.height} r={radius} className="fill-focus" />
              <text x={comment.x * frame.width} y={comment.y * frame.height} fontSize={radius * 1.2} textAnchor="middle" dominantBaseline="central" className="fill-bg font-semibold">
                {number}
              </text>
            </g>
          </g>
        ))}
      </svg>
      {open && (
        <div data-sketch-ui onPointerDown={keep} className="flex flex-col gap-1">
          <textarea
            autoFocus
            aria-label="코멘트"
            rows={2}
            value={open.text}
            onChange={(event) => setOpen({ ...open, text: event.target.value })}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") setOpen(null);
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                save();
              }
            }}
            className="w-full resize-none rounded-[8px] border border-hair bg-bg p-2 text-[13px] text-fg select-text"
          />
          <div className="flex gap-1">
            <button type="button" onClick={save} className={`${BUTTON} bg-fg text-bg`}>
              저장
            </button>
            {!isNew && (
              <button
                type="button"
                onClick={() => {
                  onRemove(open.id);
                  setOpen(null);
                }}
                className={`${BUTTON} text-accent hover:bg-tint`}
              >
                삭제
              </button>
            )}
            <button type="button" onClick={() => setOpen(null)} className={`${BUTTON} text-muted hover:bg-tint`}>
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
