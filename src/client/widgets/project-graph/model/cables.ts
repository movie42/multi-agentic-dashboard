import { sidePoint, type EdgeEnds, type EdgeGeometry, type Point, type Rect, type Side, type Size } from "./layout";

/**
 * Square cable routing, the way cables are dressed in a rack: every line runs straight and turns at
 * right angles, keeps clear of the boxes and frames it does not belong to by running in the gaps
 * between them, and lines leaving the same box share a run as one bundle, laid side by side.
 *
 * The rules, for every line whoever made it:
 * 1. Lines on one side of a box each get their own place on it, in the order they part, so they do not cross.
 * 2. Between two boxes a line runs down the middle of the gap; it never reaches into a box, its own two included.
 * 3. Lines sharing a run lie side by side in the order they leave it.
 * 4. A tag sits where it covers no other tag, no box, no frame's title and, if it can, no other line, as near the line's end as that allows.
 * 5. Two boxes facing each other almost level are joined by one straight piece.
 */

export interface CableRequest {
  id: string;
  /** Cables of one group (lines leaving one box) are drawn to share runs. */
  group: string;
  from: Rect;
  to: Rect;
  ends?: EdgeEnds;
  /** The size of the line's tag. */
  tag?: Size;
}

export interface Cable extends EdgeGeometry {
  /** The corners of the cable, from start to end. */
  points: Point[];
}

/** How far a cable keeps from a box it passes. */
const CLEARANCE = 14;
/** The straight piece a cable leaves and enters a box with, where the gap to the next box has room for it. */
const STUB = 28;
/** The space between cables laid side by side in one run. */
const LANE_GAP = 10;
/** The space between line ends on one side of a box, where the side is long enough: a tag fits on each line. */
const END_GAP = 24;
/** A bundle stays this narrow, so it fits the gap between two boxes. */
const BUNDLE_WIDTH = 24;
/** Line ends keep this far from a box's corners. */
const CORNER_ROOM = 10;
/** Ends this close to level are drawn level. */
const LEVEL = 24;
const BEND_COST = 40;
/** Running through a box it does not belong to costs this many times the length. */
const CROSS_COST = 12;
/** A run another cable of the group already takes costs this share of its length, which pulls the group into a bundle. */
const SHARED_COST = 0.4;
const CORNER_RADIUS = 8;
const TAG: Size = { w: 48, h: 22 };
/** Between a tag and the box its line enters, so the arrow head shows. */
const TAG_ROOM = 16;
const TAG_STEP = 8;
/** What a tag's spot costs: covering a tag or a box, covering another line, sitting on a corner, and each pixel back from the end. */
const TAG_COST = { covered: 1000, line: 60, corner: 20, back: 0.1 };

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

interface SidePort {
  side: Side;
  at: Point;
}

/** The free distance from a box's side to the nearest box facing it. */
function roomAt(rect: Rect, side: Side, boxes: Rect[]): number {
  const rooms = boxes.flatMap((other) => {
    if (contains(other, rect) || contains(rect, other)) return [];
    const beside = side === "left" || side === "right" ? other.y < rect.y + rect.h && rect.y < other.y + other.h : other.x < rect.x + rect.w && rect.x < other.x + other.w;
    if (!beside) return [];
    const room = { left: rect.x - other.x - other.w, right: other.x - rect.x - rect.w, top: rect.y - other.y - other.h, bottom: other.y - rect.y - rect.h }[side];
    return room >= 0 ? [room] : [];
  });
  return Math.min(Infinity, ...rooms);
}

/** A box with its clearance; in a narrow gap both boxes' clearances end at its middle. */
function padOf(rect: Rect, boxes: Rect[]): Rect {
  const clear = (side: Side) => Math.min(CLEARANCE, roomAt(rect, side, boxes) / 2);
  const x = Math.round(rect.x - clear("left"));
  const y = Math.round(rect.y - clear("top"));
  return { x, y, w: Math.round(rect.x + rect.w + clear("right")) - x, h: Math.round(rect.y + rect.h + clear("bottom")) - y };
}

/** A side already settled or pinned is kept; otherwise every side is offered and the cheapest route picks one. */
function endsOf(request: CableRequest, boxes: Rect[], settled?: { from: SidePort; to: SidePort }): Ends {
  const port = (rect: Rect, { side, at }: SidePort, entering: boolean): Port => {
    const step = STEP[side];
    const stub = Math.min(STUB, roomAt(rect, side, boxes) / 2);
    const off = { x: Math.round(at.x + step.dx * stub), y: Math.round(at.y + step.dy * stub) };
    return { at, off, dir: entering ? OPPOSITE[step.dir]! : step.dir };
  };
  const offered = (rect: Rect, pinned: Side | undefined): SidePort[] => (pinned ? [pinned] : SIDES).map((side) => ({ side, at: round(sidePoint(rect, side)) }));
  return {
    outs: (settled ? [settled.from] : offered(request.from, request.ends?.from)).map((end) => port(request.from, end, false)),
    ins: (settled ? [settled.to] : offered(request.to, request.ends?.to)).map((end) => port(request.to, end, true)),
  };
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

const directionOf = (a: Point, b: Point): Point => ({ x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) });
const along = (point: Point, direction: Point) => point.x * direction.x + point.y * direction.y;
const leftOf = (direction: Point): Point => ({ x: direction.y, y: -direction.x });

/**
 * Two cables set off along one run the same way: below 0 when the first has to lie left of the second for them to part
 * without crossing, above 0 when right of it, 0 when they never part.
 */
function partingSide(a: Point[], b: Point[]): number {
  const turnAt = (path: Point[], corner: number, left: Point) => {
    const [at, next] = [path[corner], path[corner + 1]];
    return at && next ? -Math.sign(along(directionOf(at, next), left)) : 0;
  };
  for (const index of range(1, Math.min(a.length, b.length))) {
    const direction = directionOf(a[index - 1]!, a[index]!);
    const left = leftOf(direction);
    const [reachA, reachB] = [along(a[index]!, direction), along(b[index]!, direction)];
    if (reachA < reachB) return turnAt(a, index, left);
    if (reachA > reachB) return -turnAt(b, index, left);
    const [turnA, turnB] = [turnAt(a, index, left), turnAt(b, index, left)];
    if (turnA !== turnB) return turnA - turnB;
    if (turnA === 0) return 0;
  }
  return 0;
}

/** `partingSide` as an order across the run: below 0 when the first goes at the smaller x or y. */
function acrossOrder(a: Point[], b: Point[]): number {
  const left = leftOf(directionOf(a[0]!, a[1]!));
  return -partingSide(a, b) * (left.x + left.y);
}

interface Run {
  cable: number;
  segment: number;
  lo: number;
  hi: number;
}

/** A cable's points from its run on, toward the run's higher or lower end. */
function onward(points: Point[], { segment }: Run, up: boolean): Point[] {
  const [a, b] = [points[segment]!, points[segment + 1]!];
  const rises = b.x + b.y > a.x + a.y;
  return rises === up ? points.slice(segment) : points.slice(0, segment + 2).toReversed();
}

/** Lays cables that share a run side by side, in the order they leave it. A line's piece at a box keeps its place there and the others make room. */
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
  const settle = (group: Run[]) => {
    const order = (a: Run, b: Run) => {
      const [one, two] = [paths[a.cable]!, paths[b.cable]!];
      return acrossOrder(onward(one, a, true), onward(two, b, true)) || acrossOrder(onward(one, a, false), onward(two, b, false)) || a.cable - b.cable;
    };
    const sorted = [...group].sort(order);
    const atBox = sorted.findIndex(({ cable, segment }) => segment === 0 || segment === paths[cable]!.length - 2);
    const middle = atBox >= 0 ? atBox : (sorted.length - 1) / 2;
    const gap = Math.min(LANE_GAP, BUNDLE_WIDTH / Math.max(1, sorted.length - 1));
    sorted.forEach(({ cable, segment }, index) => {
      offsets[cable]![segment] = (index - middle) * gap;
    });
  };
  for (const runs of lines.values()) {
    const groups = [...runs]
      .sort((a, b) => a.lo - b.lo)
      .reduce<{ reach: number; runs: Run[] }[]>((all, run) => {
        const last = all.at(-1);
        if (!last || run.lo >= last.reach) return [...all, { reach: run.hi, runs: [run] }];
        last.runs.push(run);
        last.reach = Math.max(last.reach, run.hi);
        return all;
      }, []);
    groups.filter((group) => group.runs.length > 1).forEach((group) => settle(group.runs));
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

const sideAt = (rect: Rect, at: Point): Side => SIDES.find((side) => {
  const middle = round(sidePoint(rect, side));
  return middle.x === at.x && middle.y === at.y;
})!;
const isUpright = (side: Side) => side === "left" || side === "right";

/** Gives the line ends on each side of a box their own places, in the order the lines part. `paths` run from side middle to side middle. */
function settleEnds(requests: CableRequest[], paths: Point[][]): { from: SidePort; to: SidePort }[] {
  const ends = requests.flatMap((request, cable) => {
    const points = paths[cable]!;
    return (["from", "to"] as const).map((end) => {
      const rect = request[end];
      const path = end === "from" ? points : points.toReversed();
      const side = sideAt(rect, path[0]!);
      return { cable, end, rect, side, path, key: `${rect.x},${rect.y},${rect.w},${rect.h},${side}` };
    });
  });
  const settled = paths.map((points, cable) => ({
    from: { side: sideAt(requests[cable]!.from, points[0]!), at: points[0]! },
    to: { side: sideAt(requests[cable]!.to, points.at(-1)!), at: points.at(-1)! },
  }));
  const bySide = Map.groupBy(ends, (entry) => entry.key);
  for (const group of bySide.values()) {
    const { rect, side } = group[0]!;
    const length = isUpright(side) ? rect.h : rect.w;
    const gap = Math.min(END_GAP, Math.max(0, length - CORNER_ROOM * 2) / Math.max(1, group.length - 1));
    [...group]
      .sort((a, b) => acrossOrder(a.path, b.path) || a.cable - b.cable)
      .forEach(({ cable, end, path }, index) => {
        const by = (index - (group.length - 1) / 2) * gap;
        const at = path[0]!;
        settled[cable]![end] = { side, at: round(isUpright(side) ? { x: at.x, y: at.y + by } : { x: at.x + by, y: at.y }) };
      });
  }
  // A lone end moves level with the end it faces, so the line between them is straight.
  requests.forEach((request, cable) => {
    const { from, to } = settled[cable]!;
    if (OPPOSITE[STEP[from.side].dir] !== STEP[to.side].dir) return;
    const axis = isUpright(from.side) ? "y" : "x";
    if (Math.abs(from.at[axis] - to.at[axis]) > LEVEL) return;
    const lone = (["to", "from"] as const).find((end) => bySide.get(ends[cable * 2 + (end === "from" ? 0 : 1)]!.key)!.length === 1);
    if (!lone) return;
    const level = settled[cable]![lone === "to" ? "from" : "to"].at[axis];
    const rect = request[lone];
    const [lo, hi] = axis === "y" ? [rect.y, rect.y + rect.h] : [rect.x, rect.x + rect.w];
    if (level < lo + CORNER_ROOM || level > hi - CORNER_ROOM) return;
    const { side, at } = settled[cable]![lone];
    settled[cable]![lone] = { side, at: { ...at, [axis]: level } };
  });
  return settled;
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

const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Points along a cable every few pixels, from its end back, with how far back each is. */
function spotsAlong(points: Point[]): { at: Point; back: number }[] {
  const backward = points.toReversed();
  const pieces = backward.slice(1).map((to, index) => ({ from: backward[index]!, to, length: Math.abs(to.x - backward[index]!.x) + Math.abs(to.y - backward[index]!.y) }));
  return pieces.flatMap(({ from, to, length }, index) => {
    const before = pieces.slice(0, index).reduce((sum, piece) => sum + piece.length, 0);
    const way = directionOf(from, to);
    return range(0, Math.floor(length / TAG_STEP) + 1).map((step) => ({ at: { x: from.x + way.x * step * TAG_STEP, y: from.y + way.y * step * TAG_STEP }, back: before + step * TAG_STEP }));
  });
}

/** Where each cable's tag sits, one after another. */
function placeTags(cables: { points: Point[]; tag: Size; walls: Rect[] }[]): Point[] {
  const strips = cables.map(({ points }) =>
    points.slice(1).map((b, index): Rect => {
      const a = points[index]!;
      return { x: Math.min(a.x, b.x) - 1, y: Math.min(a.y, b.y) - 1, w: Math.abs(a.x - b.x) + 2, h: Math.abs(a.y - b.y) + 2 };
    }),
  );
  const placed: Rect[] = [];
  return cables.map(({ points, tag, walls }, index) => {
    const spots = spotsAlong(points);
    const length = spots.at(-1)?.back ?? 0;
    const cornerIn = (spot: Rect) => points.slice(1, -1).some((corner) => meets(spot, { ...corner, w: 0, h: 0 }));
    const entry = directionOf(points.at(-2)!, points.at(-1)!);
    const clear = Math.min(length / 2, TAG_ROOM + (entry.x !== 0 ? tag.w : tag.h) / 2);
    const costed = spots
      .filter(({ back }) => back >= clear && back <= Math.max(clear + TAG_STEP, length - TAG_ROOM))
      .map(({ at, back }) => {
        const spot: Rect = { x: at.x - tag.w / 2, y: at.y - tag.h / 2, ...tag };
        const covered = [...placed, ...walls].filter((other) => meets(spot, other)).length;
        const crossed = strips.filter((strip, other) => other !== index && strip.some((piece) => meets(spot, piece))).length;
        return { at, spot, cost: covered * TAG_COST.covered + crossed * TAG_COST.line + (cornerIn(spot) ? TAG_COST.corner : 0) + back * TAG_COST.back };
      });
    const best = costed.reduce<(typeof costed)[number] | null>((least, entry) => (!least || entry.cost < least.cost ? entry : least), null);
    if (best) placed.push(best.spot);
    return best?.at ?? points[0]!;
  });
}

/** Routes every cable on one grid, each between the sides offered to it. */
function routeAll(requests: CableRequest[], boxes: Rect[], pads: Rect[], settled?: { from: SidePort; to: SidePort }[]): Point[][] {
  const ends = requests.map((request, index) => endsOf(request, boxes, settled?.[index]));
  const grid = new Grid(
    pads,
    ends.flatMap((end) => [...end.outs, ...end.ins].map((port) => port.off)),
  );
  const sharedByGroup = new Map<string, { h: Set<number>; v: Set<number> }>();
  return requests.map((request, index) => {
    const holders = new Set(boxes.flatMap((rect, pad) => (holdsEnd(rect, request) ? [pad] : [])));
    const shared = sharedByGroup.get(request.group) ?? { h: new Set<number>(), v: new Set<number>() };
    sharedByGroup.set(request.group, shared);
    const found = search(grid, ends[index]!, holders, shared);
    const path = corners([found.out.at, ...found.path.map((vertex) => grid.point(vertex)), found.in.at]);
    // Two boxes lying on each other can leave a single point.
    return path.length > 1 ? path : [path[0]!, path[0]!];
  });
}

/** A frame around one of the cable's own boxes: the cable has to go into it. */
const holdsEnd = (rect: Rect, { from, to }: CableRequest) => [from, to].some((end) => contains(rect, end) && !sameRect(rect, end));

/**
 * Routes every cable by the rules above. A cable may enter the frames that hold its own two boxes; every other box is a
 * wall it goes around unless there is no way round. The first pass picks the sides, the second runs from each line's own place on them.
 * A line may cross a frame's title (`titles`), but no tag covers one.
 */
export function routeCables(requests: CableRequest[], obstacles: Rect[], titles: Rect[] = []): Map<string, Cable> {
  if (requests.length === 0) return new Map();
  const boxes = obstacles.filter((rect, index) => obstacles.findIndex((other) => sameRect(other, rect)) === index);
  const pads = boxes.map((rect) => padOf(rect, boxes));
  const settled = settleEnds(requests, routeAll(requests, boxes, pads));
  const laid = spread(routeAll(requests, boxes, pads, settled));
  const tags = placeTags(requests.map((request, index) => ({ points: laid[index]!, tag: request.tag ?? TAG, walls: [...boxes.filter((rect) => !holdsEnd(rect, request)), ...titles] })));
  return new Map(
    requests.map((request, index) => {
      const points = laid[index]!;
      return [request.id, { points, d: pathOf(points), mid: tags[index]!, start: points[0]!, end: points.at(-1)! }];
    }),
  );
}
