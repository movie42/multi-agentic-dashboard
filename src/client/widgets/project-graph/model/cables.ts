import { sidePoint, type EdgeEnds, type EdgeGeometry, type Point, type Rect, type Side } from "./layout";

/**
 * Square cable routing, the way cables are dressed in a rack: every line runs straight and turns at
 * right angles, keeps clear of the boxes and frames it does not belong to by running in the gaps
 * between them, and lines leaving the same box share a run as one bundle, laid side by side.
 */

export interface CableRequest {
  id: string;
  /** Cables of one group (lines leaving one box) are drawn to share runs. */
  group: string;
  from: Rect;
  to: Rect;
  ends?: EdgeEnds;
}

export interface Cable extends EdgeGeometry {
  /** The corners of the cable, from start to end. */
  points: Point[];
}

/** How far a cable keeps from a box it passes. */
const CLEARANCE = 14;
/** The straight piece a cable leaves and enters a box with; longer than the clearance, so it starts outside it. */
const STUB = 28;
/** The space between cables laid side by side in one run. */
const LANE_GAP = 6;
const BEND_COST = 40;
/** Running through a box it does not belong to costs this many times the length. */
const CROSS_COST = 12;
/** A run another cable of the group already takes costs this share of its length, which pulls the group into a bundle. */
const SHARED_COST = 0.4;
const CORNER_RADIUS = 8;
/** Where along the cable, back from its end, its label sits. */
const LABEL_BACK = 44;

const STEP: Record<Side, { dir: number; dx: number; dy: number }> = {
  right: { dir: 0, dx: 1, dy: 0 },
  left: { dir: 1, dx: -1, dy: 0 },
  bottom: { dir: 2, dx: 0, dy: 1 },
  top: { dir: 3, dx: 0, dy: -1 },
};
const OPPOSITE = [1, 0, 3, 2];

const contains = (outer: Rect, inner: Rect) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const round = (point: Point): Point => ({ x: Math.round(point.x), y: Math.round(point.y) });
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, offset) => from + offset);
const DIRS = [0, 1, 2, 3];

interface Port {
  /** On the box's side. */
  at: Point;
  /** Off the box, where the routed part begins or ends. */
  off: Point;
  /** Leaving: the direction the cable sets off in. Entering: the direction it travels into the box. */
  dir: number;
}

interface Ends {
  outs: Port[];
  ins: Port[];
}

const SIDES: Side[] = ["top", "right", "bottom", "left"];

/** A pinned side is kept; otherwise every side is offered and the cheapest route picks one. */
function endsOf(request: CableRequest): Ends {
  const port = (rect: Rect, side: Side, entering: boolean): Port => {
    const at = round(sidePoint(rect, side));
    const step = STEP[side];
    return { at, off: { x: at.x + step.dx * STUB, y: at.y + step.dy * STUB }, dir: entering ? OPPOSITE[step.dir]! : step.dir };
  };
  const fromSides = request.ends?.from ? [request.ends.from] : SIDES;
  const toSides = request.ends?.to ? [request.ends.to] : SIDES;
  return { outs: fromSides.map((side) => port(request.from, side, false)), ins: toSides.map((side) => port(request.to, side, true)) };
}

/** Grid lines at every padded box edge and every cable end; cables run only along them. */
class Grid {
  readonly xs: number[];
  readonly ys: number[];
  private readonly xIndex: Map<number, number>;
  private readonly yIndex: Map<number, number>;
  /** Padded boxes a horizontal step (i → i+1 on row j) or a vertical step (j → j+1 on column i) runs inside, by step. */
  readonly hInside: number[][];
  readonly vInside: number[][];

  constructor(
    readonly pads: Rect[],
    points: Point[],
  ) {
    const all = [...pads.flatMap((pad) => [{ x: pad.x, y: pad.y }, { x: pad.x + pad.w, y: pad.y + pad.h }]), ...points];
    const minX = Math.min(...all.map((point) => point.x)) - 40;
    const maxX = Math.max(...all.map((point) => point.x)) + 40;
    const minY = Math.min(...all.map((point) => point.y)) - 40;
    const maxY = Math.max(...all.map((point) => point.y)) + 40;
    this.xs = [...new Set([minX, maxX, ...all.map((point) => point.x)])].sort((a, b) => a - b);
    this.ys = [...new Set([minY, maxY, ...all.map((point) => point.y)])].sort((a, b) => a - b);
    this.xIndex = new Map(this.xs.map((x, index) => [x, index]));
    this.yIndex = new Map(this.ys.map((y, index) => [y, index]));
    const nx = this.xs.length;
    const ny = this.ys.length;
    this.hInside = Array.from({ length: nx * ny }, () => []);
    this.vInside = Array.from({ length: nx * ny }, () => []);
    pads.forEach((pad, padIndex) => {
      const i0 = this.xIndex.get(pad.x)!;
      const i1 = this.xIndex.get(pad.x + pad.w)!;
      const j0 = this.yIndex.get(pad.y)!;
      const j1 = this.yIndex.get(pad.y + pad.h)!;
      range(j0 + 1, j1).forEach((j) => range(i0, i1).forEach((i) => this.hInside[j * nx + i]!.push(padIndex)));
      range(i0 + 1, i1).forEach((i) => range(j0, j1).forEach((j) => this.vInside[j * nx + i]!.push(padIndex)));
    });
  }

  vertex(point: Point): number {
    return this.yIndex.get(point.y)! * this.xs.length + this.xIndex.get(point.x)!;
  }

  point(vertex: number): Point {
    const nx = this.xs.length;
    return { x: this.xs[vertex % nx]!, y: this.ys[Math.floor(vertex / nx)]! };
  }
}

/** A step from a vertex in a direction: the vertex it reaches and the step's id for `hInside`/`vInside` and sharing. */
function stepOf(grid: Grid, vertex: number, dir: number): { to: number; step: number; horizontal: boolean } | null {
  const nx = grid.xs.length;
  const ny = grid.ys.length;
  const i = vertex % nx;
  const j = Math.floor(vertex / nx);
  if (dir === 0) return i + 1 < nx ? { to: vertex + 1, step: vertex, horizontal: true } : null;
  if (dir === 1) return i > 0 ? { to: vertex - 1, step: vertex - 1, horizontal: true } : null;
  if (dir === 2) return j + 1 < ny ? { to: vertex + nx, step: vertex, horizontal: false } : null;
  return j > 0 ? { to: vertex - nx, step: vertex - nx, horizontal: false } : null;
}

class Heap {
  private readonly keys: number[] = [];
  private readonly values: number[] = [];

  get size() {
    return this.keys.length;
  }

  peek(): number {
    return this.keys[0]!;
  }

  push(key: number, value: number) {
    this.keys.push(key);
    this.values.push(value);
    // eslint-disable-next-line no-restricted-syntax -- heap sift position
    let index = this.keys.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.keys[parent]! <= key) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  pop(): number {
    const top = this.values[0]!;
    const lastKey = this.keys.pop()!;
    const lastValue = this.values.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.values[0] = lastValue;
      // eslint-disable-next-line no-restricted-syntax -- heap sift position
      let index = 0;
      for (;;) {
        const left = index * 2 + 1;
        const right = left + 1;
        // eslint-disable-next-line no-restricted-syntax -- heap sift position
        let least = index;
        if (left < this.keys.length && this.keys[left]! < this.keys[least]!) least = left;
        if (right < this.keys.length && this.keys[right]! < this.keys[least]!) least = right;
        if (least === index) break;
        this.swap(index, least);
        index = least;
      }
    }
    return top;
  }

  private swap(a: number, b: number) {
    [this.keys[a], this.keys[b]] = [this.keys[b]!, this.keys[a]!];
    [this.values[a], this.values[b]] = [this.values[b]!, this.values[a]!];
  }
}

/** The cheapest square path from any offered side to any offered side; boxes it may not enter only cost more, so a path always exists. */
function search(grid: Grid, ends: Ends, ignored: ReadonlySet<number>, shared: { h: Set<number>; v: Set<number> }): { path: number[]; out: Port; in: Port } {
  const states = grid.xs.length * grid.ys.length * 4;
  const cost = new Float64Array(states).fill(Infinity);
  const previous = new Int32Array(states).fill(-1);
  const targets = new Map(ends.ins.map((port) => [grid.vertex(port.off), port]));
  const goals = ends.ins.map((port) => port.off);
  const estimate = (vertex: number) => {
    const point = grid.point(vertex);
    return Math.min(...goals.map((goal) => Math.abs(point.x - goal.x) + Math.abs(point.y - goal.y))) * SHARED_COST;
  };
  const heap = new Heap();
  for (const port of ends.outs) {
    const vertex = grid.vertex(port.off);
    const state = vertex * 4 + port.dir;
    cost[state] = 0;
    heap.push(estimate(vertex), state);
  }
  // eslint-disable-next-line no-restricted-syntax -- search state
  let best = Infinity;
  // eslint-disable-next-line no-restricted-syntax -- search state
  let bestState = -1;
  while (heap.size > 0 && heap.peek() < best) {
    const state = heap.pop();
    const vertex = state >> 2;
    const dir = state & 3;
    const here = cost[state]!;
    const arrival = targets.get(vertex);
    if (arrival) {
      const total = here + (dir === arrival.dir ? 0 : BEND_COST);
      if (total < best) {
        best = total;
        bestState = state;
      }
    }
    for (const next of DIRS) {
      if (next === OPPOSITE[dir]) continue;
      const step = stepOf(grid, vertex, next);
      if (!step) continue;
      const a = grid.point(vertex);
      const b = grid.point(step.to);
      const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const pads = (step.horizontal ? grid.hInside : grid.vInside)[step.step]!;
      const inside = pads.length === 0 ? 0 : pads.filter((pad) => !ignored.has(pad)).length;
      const isShared = (step.horizontal ? shared.h : shared.v).has(step.step);
      const weight = length * (1 + CROSS_COST * inside) * (isShared && inside === 0 ? SHARED_COST : 1) + (next === dir ? 0 : BEND_COST);
      const nextState = step.to * 4 + next;
      if (here + weight < cost[nextState]!) {
        cost[nextState] = here + weight;
        previous[nextState] = state;
        heap.push(here + weight + estimate(step.to), nextState);
      }
    }
  }
  const path: number[] = [];
  // eslint-disable-next-line no-restricted-syntax -- walking the predecessor chain
  for (let state = bestState; state !== -1; state = previous[state]!) path.unshift(state >> 2);
  path.slice(1).forEach((b, index) => {
    const a = path[index]!;
    (Math.abs(a - b) === 1 ? shared.h : shared.v).add(Math.min(a, b));
  });
  const firstPoint = grid.point(path[0]!);
  const out = ends.outs.find((port) => port.off.x === firstPoint.x && port.off.y === firstPoint.y)!;
  return { path, out, in: targets.get(path.at(-1)!)! };
}

/** Drops the points that sit on a straight run, keeping only the corners. */
function corners(points: Point[]): Point[] {
  const kept = points.filter((point, index) => index === 0 || point.x !== points[index - 1]!.x || point.y !== points[index - 1]!.y);
  return kept.filter((point, index) => {
    if (index === 0 || index === kept.length - 1) return true;
    const before = kept[index - 1]!;
    const after = kept[index + 1]!;
    return !((before.x === point.x && point.x === after.x) || (before.y === point.y && point.y === after.y));
  });
}

interface Run {
  cable: number;
  segment: number;
  lo: number;
  hi: number;
}

/**
 * Lays cables that share a run side by side: each run's cables get their own lane, ordered by
 * where they end so the bundle unravels without crossing itself. A first or last piece moves its
 * end along the box's side, so cables sharing a side leave it side by side too.
 */
function spread(paths: Point[][]): Point[][] {
  const lines = new Map<string, Run[]>();
  paths.forEach((points, cable) => {
    points.slice(0, -1).forEach((a, segment) => {
      const b = points[segment + 1]!;
      const horizontal = a.y === b.y;
      const key = horizontal ? `h${a.y}` : `v${a.x}`;
      const [lo, hi] = horizontal ? [Math.min(a.x, b.x), Math.max(a.x, b.x)] : [Math.min(a.y, b.y), Math.max(a.y, b.y)];
      lines.set(key, [...(lines.get(key) ?? []), { cable, segment, lo, hi }]);
    });
  });
  const offsets = paths.map((points) => points.map(() => 0));
  for (const [key, runs] of lines) {
    const horizontal = key.startsWith("h");
    const sorted = [...runs].sort((a, b) => a.lo - b.lo);
    // eslint-disable-next-line no-restricted-syntax -- interval sweep state
    let group: Run[] = [];
    // eslint-disable-next-line no-restricted-syntax -- interval sweep state
    let reach = -Infinity;
    const settle = () => {
      const cables = [...new Set(group.map((run) => run.cable))].sort((a, b) => {
        const endA = paths[a]!.at(-1)!;
        const endB = paths[b]!.at(-1)!;
        return horizontal ? endA.y - endB.y || endA.x - endB.x : endA.x - endB.x || endA.y - endB.y;
      });
      for (const run of group) offsets[run.cable]![run.segment] = (cables.indexOf(run.cable) - (cables.length - 1) / 2) * LANE_GAP;
    };
    for (const run of sorted) {
      if (run.lo >= reach && group.length > 0) {
        settle();
        group = [];
      }
      group.push(run);
      reach = Math.max(reach, run.hi);
    }
    if (group.length > 0) settle();
  }
  return paths.map((points, cable) =>
    points.map((point, index) => {
      const lines = [index - 1, index].filter((segment) => segment >= 0 && segment < points.length - 1).map((segment) => ({ a: points[segment]!, b: points[segment + 1]!, offset: offsets[cable]![segment]! }));
      const vertical = lines.find((line) => line.a.x === line.b.x);
      const horizontal = lines.find((line) => line.a.y === line.b.y);
      return { x: point.x + (vertical?.offset ?? 0), y: point.y + (horizontal?.offset ?? 0) };
    }),
  );
}

/** The path through the corners, each corner rounded off. */
function pathOf(points: Point[]): string {
  const parts = [`M ${points[0]!.x} ${points[0]!.y}`];
  points.slice(1, -1).forEach((corner, offset) => {
    const before = points[offset]!;
    const after = points[offset + 2]!;
    const lengthIn = Math.hypot(corner.x - before.x, corner.y - before.y);
    const lengthOut = Math.hypot(after.x - corner.x, after.y - corner.y);
    const radius = Math.min(CORNER_RADIUS, lengthIn / 2, lengthOut / 2);
    const enter = { x: corner.x - ((corner.x - before.x) / (lengthIn || 1)) * radius, y: corner.y - ((corner.y - before.y) / (lengthIn || 1)) * radius };
    const leave = { x: corner.x + ((after.x - corner.x) / (lengthOut || 1)) * radius, y: corner.y + ((after.y - corner.y) / (lengthOut || 1)) * radius };
    parts.push(`L ${enter.x} ${enter.y}`, `Q ${corner.x} ${corner.y} ${leave.x} ${leave.y}`);
  });
  const last = points.at(-1)!;
  parts.push(`L ${last.x} ${last.y}`);
  return parts.join(" ");
}

/** The point a set distance back from the cable's end, or its middle on a short cable. */
function labelPoint(points: Point[]): Point {
  const total = points.slice(1).reduce((sum, point, index) => sum + Math.abs(point.x - points[index]!.x) + Math.abs(point.y - points[index]!.y), 0);
  // eslint-disable-next-line no-restricted-syntax -- distance still to walk back
  let left = Math.min(LABEL_BACK, total / 2);
  // eslint-disable-next-line no-restricted-syntax -- walking back from the end
  for (let index = points.length - 1; index > 0; index -= 1) {
    const a = points[index]!;
    const b = points[index - 1]!;
    const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (length >= left) return { x: a.x + ((b.x - a.x) / (length || 1)) * left, y: a.y + ((b.y - a.y) / (length || 1)) * left };
    left -= length;
  }
  return points[0]!;
}

/**
 * Routes every cable on one grid. A cable may enter the boxes and frames that hold its own two
 * boxes; every other box is a wall it goes around unless there is no way round.
 */
export function routeCables(requests: CableRequest[], obstacles: Rect[]): Map<string, Cable> {
  if (requests.length === 0) return new Map();
  const unique = obstacles.filter((rect, index) => obstacles.findIndex((other) => sameRect(other, rect)) === index);
  const pads = unique.map((rect) => ({
    x: Math.round(rect.x - CLEARANCE),
    y: Math.round(rect.y - CLEARANCE),
    w: Math.round(rect.w + CLEARANCE * 2),
    h: Math.round(rect.h + CLEARANCE * 2),
  }));
  const ends = requests.map(endsOf);
  const grid = new Grid(
    pads,
    ends.flatMap((end) => [...end.outs, ...end.ins].map((port) => port.off)),
  );
  const sharedByGroup = new Map<string, { h: Set<number>; v: Set<number> }>();
  const paths = requests.map((request, index) => {
    const end = ends[index]!;
    const ignored = new Set(
      unique.flatMap((rect, pad) => {
        const holds = (box: Rect) => contains(rect, box);
        return holds(request.from) || holds(request.to) ? [pad] : [];
      }),
    );
    const shared = sharedByGroup.get(request.group) ?? { h: new Set<number>(), v: new Set<number>() };
    sharedByGroup.set(request.group, shared);
    const found = search(grid, end, ignored, shared);
    return corners([found.out.at, ...found.path.map((vertex) => grid.point(vertex)), found.in.at]);
  });
  const laid = spread(paths);
  return new Map(
    requests.map((request, index) => {
      const points = laid[index]!;
      return [request.id, { points, d: pathOf(points), mid: labelPoint(points), start: points[0]!, end: points.at(-1)! }];
    }),
  );
}
