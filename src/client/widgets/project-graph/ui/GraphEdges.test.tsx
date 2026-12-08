import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { GraphEdge } from "../model/graph";
import type { Rect } from "../model/layout";
import { GraphEdges } from "./GraphEdges";

const rects: Record<string, Rect> = {
  sia: { x: 0, y: 600, w: 100, h: 50 },
  w: { x: 800, y: 0, w: 100, h: 50 },
};

const delegate: GraphEdge = { id: "l1", kind: "delegate", from: "sia", to: "w", linkId: "l1", paused: false, prompt: null, files: [], fromSia: true };

function renderEdges(edges: GraphEdge[]) {
  return render(
    <svg>
      <GraphEdges
        edges={edges}
        rectOf={(id) => rects[id] ?? null}
        obstacles={Object.values(rects)}
        ends={{}}
        endDrag={null}
        selectedId={null}
        focusClusters={new Set()}
        onSelect={() => {}}
      />
    </svg>,
  );
}

describe("GraphEdges", () => {
  it("draws a line as a square cable, not a curve", () => {
    const { container } = renderEdges([delegate]);
    const d = container.querySelector("path[d]")?.getAttribute("d") ?? "";
    expect(d).not.toContain("C");
    expect(d).toContain("L");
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
