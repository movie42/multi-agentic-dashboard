import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { GraphEdge } from "../model/graph";
import type { EdgeEnds, Rect } from "../model/layout";
import { GraphEdges } from "./GraphEdges";
import { layLines } from "./layLines";

const rects: Record<string, Rect> = {
  sia: { x: 0, y: 600, w: 100, h: 50 },
  w: { x: 800, y: 0, w: 100, h: 50 },
};

const delegate: GraphEdge = { id: "l1", kind: "delegate", from: "sia", to: "w", linkId: "l1", paused: false, prompt: null, files: [], fromSia: true };

function renderEdges(edges: GraphEdge[], { selectedId = null, ends = {}, onSelect = () => {} }: { ends?: Record<string, EdgeEnds>; selectedId?: string | null; onSelect?: (edge: GraphEdge) => void } = {}) {
  const { lanes } = layLines({ edges, arrows: [], rectOf: (id) => rects[id] ?? null, obstacles: Object.values(rects), titles: [], ends, endDrag: null, selectedId, focusClusters: new Set() });
  return render(
    <svg>
      <GraphEdges lanes={lanes} selectedId={selectedId} onSelect={onSelect} />
    </svg>,
  );
}

describe("GraphEdges", () => {
  it("draws a simulator's line as handed-over work, with what goes along it on its tag", () => {
    const onSelect = vi.fn();
    const line: GraphEdge = { id: "arrow:r", kind: "delegate", from: "sia", to: "w", linkId: null, paused: false, prompt: null, files: [], screen: { arrowId: "r", device: "iPhone Duo", takesTask: true } };
    const { container } = renderEdges([line], { selectedId: "arrow:r", onSelect });
    fireEvent.click(screen.getByRole("button", { name: "맡김 · 화면 코멘트" }));
    expect(onSelect).toHaveBeenCalledWith(line);
    expect([...container.querySelectorAll("[data-end]")].map((end) => end.getAttribute("data-end"))).toEqual(["from", "to"]);
  });

  it("draws a line as a square cable, not a curve", () => {
    const { container } = renderEdges([delegate]);
    const d = container.querySelector("path[d]")?.getAttribute("d") ?? "";
    expect(d).not.toContain("C");
    expect(d).toContain("L");
  });

  it("keeps a simulator's longer tag clear of the box it points at", () => {
    const line: GraphEdge = { id: "arrow:r", kind: "delegate", from: "w", to: "sia", linkId: null, paused: false, prompt: null, files: [], screen: { arrowId: "r", device: "iPhone Duo", takesTask: true } };
    const { container } = renderEdges([line], { ends: { r: { to: "right" } } });
    const tag = container.querySelector("foreignObject")!;
    const half = 45;
    expect(Number(tag.getAttribute("x")) + 60 - half).toBeGreaterThan(rects.sia!.x + rects.sia!.w);
  });

  it("draws 맡김 and the 보고 that answers it as one line in one color, with a tag for each", () => {
    const report: GraphEdge = { ...delegate, id: "l2", linkId: "l2", kind: "report", from: "w", to: "sia", fromSia: false };
    const { container } = renderEdges([report, { ...delegate, fromSia: false }]);
    const lines = container.querySelectorAll("path[marker-end]");
    expect(lines).toHaveLength(1);
    expect(lines[0]!.getAttribute("class")).toContain("stroke-fg");
    expect(lines[0]!.getAttribute("marker-start")).toBe(lines[0]!.getAttribute("marker-end"));
    expect(screen.getByRole("button", { name: "맡김" }).closest("foreignObject")).toBe(screen.getByRole("button", { name: "보고" }).closest("foreignObject"));
  });

  it("draws an arrow between two agent shapes as a 끝나면 line with its name", () => {
    const flow: GraphEdge = { id: "arrow:f", kind: "next", from: "sia", to: "w", linkId: null, paused: false, prompt: null, files: [], flow: { arrowId: "f", name: "기록", fromSession: null, toSession: null } };
    const onSelect = vi.fn();
    renderEdges([flow], { onSelect });
    fireEvent.click(screen.getByRole("button", { name: "끝나면 · 기록" }));
    expect(onSelect).toHaveBeenCalledWith(flow);
  });

  it("tags the line near the box it points at", () => {
    renderEdges([delegate]);
    const tag = screen.getByRole("button", { name: "맡김" }).closest("foreignObject")!;
    const center = { x: Number(tag.getAttribute("x")) + 60, y: Number(tag.getAttribute("y")) + 11 };
    const target = rects.w!;
    const distance = Math.hypot(center.x - (target.x + target.w / 2), center.y - (target.y + target.h / 2));
    expect(distance).toBeLessThan(120);
  });
});
