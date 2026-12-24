import { routeCables, type Cable, type CableRequest } from "../model/cables";
import { arrowIdOf, type EdgeKind, type GraphEdge } from "../model/graph";
import { edgeGeometry, sharedLanes, type EdgeEnds, type EdgeGeometry, type Point, type Rect, type Size } from "../model/layout";
import { edgeLabel } from "./GraphEdges";

export interface Lane {
  edges: GraphEdge[];
  /** The line whose direction, style and pinned sides the shared line follows. */
  lead: GraphEdge;
  /** The lines that show a tag. */
  tagged: GraphEdge[];
  geometry: EdgeGeometry;
  faint: boolean;
}

/** An arrow drawn by hand from box to box. */
export interface DrawnArrow {
  id: string;
  from: string;
  to: string;
  /** The words on it: its name and its button. */
  tags: string[];
}

interface LinesToLay {
  edges: GraphEdge[];
  arrows: DrawnArrow[];
  rectOf: (id: string) => Rect | null;
  /** Every box and frame on the canvas; lines run in the gaps between them. */
  obstacles: Rect[];
  /** The frames' title strips, which no tag covers. */
  titles: Rect[];
  /** Sides a person pinned, by link id, or by arrow id for a line kept as an arrow. */
  ends: Record<string, EdgeEnds>;
  /** The line end being dragged, drawn to the pointer until it lands. */
  endDrag: { edgeId: string; end: "from" | "to"; point: Point } | null;
  selectedId: string | null;
  /** Clusters of the selected boxes; same-file lines touching them are drawn in full, the rest faint and untagged. */
  focusClusters: ReadonlySet<string>;
}

/** Lines between the same two boxes take the look of the first of these among them. */
const LEAD_ORDER: EdgeKind[] = ["delegate", "next", "report", "watch", "fork", "overlap"];

/** About how wide a tag with these words is; Korean letters take a full width. */
const tagWidth = (words: string) => 16 + [...words].reduce((sum, letter) => sum + (letter > "\u2e80" ? 11 : 6.5), 0);
const tagSize = (labels: string[]): Size => ({ w: labels.reduce((sum, label) => sum + tagWidth(label), 0) + Math.max(0, labels.length - 1) * 4, h: 22 });

const stripUnset = (ends: EdgeEnds): EdgeEnds => ({ ...(ends.from && { from: ends.from }), ...(ends.to && { to: ends.to }) });

/** Lays every line on the canvas by the one set of rules in `routeCables`, whoever made it: the lines between boxes and the arrows drawn by hand. */
export function layLines({ edges, arrows, rectOf, obstacles, titles, ends, endDrag, selectedId, focusClusters }: LinesToLay): { lanes: Lane[]; arrowCables: ReadonlyMap<string, Cable> } {
  const isFaint = (edge: GraphEdge) => edge.kind === "overlap" && !focusClusters.has(edge.from) && !focusClusters.has(edge.to);
  const pinsOf = (edge: GraphEdge): EdgeEnds => {
    const id = edge.linkId ?? arrowIdOf(edge);
    return (id && ends[id]) || {};
  };
  const dragged = endDrag ? edges.find((edge) => edge.id === endDrag.edgeId) : undefined;
  const routed = sharedLanes(edges.filter((edge) => edge !== dragged)).flatMap((group) => {
    const tagged = group.filter((edge) => !isFaint(edge)).sort((a, b) => LEAD_ORDER.indexOf(a.kind) - LEAD_ORDER.indexOf(b.kind));
    const lead = tagged[0] ?? group[0];
    const from = lead && rectOf(lead.from);
    const to = lead && rectOf(lead.to);
    if (!from || !to) return [];
    const inLeadDirection = (edge: GraphEdge): EdgeEnds => {
      const pins = pinsOf(edge);
      return edge.from === lead.from ? pins : { from: pins.to, to: pins.from };
    };
    const selected = group.find((edge) => edge.id === selectedId);
    const pinned = [selected, lead, ...group].reduceRight<EdgeEnds>((acc, edge) => (edge ? { ...acc, ...stripUnset(inLeadDirection(edge)) } : acc), {});
    const request: CableRequest = { id: lead.id, group: lead.from, from, to, ends: pinned, tag: tagSize(tagged.map(edgeLabel)) };
    return [{ group, lead, tagged, request }];
  });
  const drawn = arrows.flatMap(({ id, from, to, tags }): CableRequest[] => {
    const [start, end] = [rectOf(from), rectOf(to)];
    return start && end ? [{ id: `drawn:${id}`, group: from, from: start, to: end, ends: ends[id], tag: tagSize(tags) }] : [];
  });
  const cables = routeCables([...routed.map((entry) => entry.request), ...drawn], obstacles, titles);
  const lanes: Lane[] = routed.flatMap(({ group, lead, tagged }) => {
    const geometry = cables.get(lead.id);
    return geometry ? [{ edges: group, lead, tagged, geometry, faint: group.every(isFaint) }] : [];
  });
  if (dragged && endDrag) {
    const from = rectOf(dragged.from);
    const to = rectOf(dragged.to);
    const pinned = pinsOf(dragged);
    const geometry =
      endDrag.end === "from" && to
        ? edgeGeometry(endDrag.point, to, { to: pinned.to })
        : endDrag.end === "to" && from
          ? edgeGeometry(from, endDrag.point, { from: pinned.from })
          : null;
    if (geometry) lanes.push({ edges: [dragged], lead: dragged, tagged: [dragged], geometry, faint: false });
  }
  return { lanes, arrowCables: new Map(arrows.flatMap(({ id }) => { const cable = cables.get(`drawn:${id}`); return cable ? [[id, cable] as const] : []; })) };
}
