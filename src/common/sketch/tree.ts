import { boundsOf, shift } from "./ops";
import type { SketchItem, SketchPoint, SketchRect } from "./types";

/**
 * The canvas is one tree: every item has exactly one parent — a worktree or project frame, a section, or the canvas
 * itself. A parent moving moves what is in it; nothing moves its parent. Who belongs where is decided only when a
 * person puts something down (draws, drops, resizes), never guessed again from where things happen to be.
 *
 * A section is a container like a frame. Put down around whole frames it holds them (`holds`): it is then drawn
 * relative to the first of them, so it moves with them, and dragging it carries them. Drawings lying whole in it
 * when it is put down become its own (`parent` is the section).
 */

/** A worktree or project frame as drawn now. A worktree names the project frame it is in. */
export interface TreeFrame {
  id: string;
  rect: SketchRect;
  within?: string;
  /** The frame without the drawings it grew to wrap: what a section is judged to cover. Defaults to `rect`. */
  body?: SketchRect;
  inner?: SketchRect;
}

export interface TreeFrames {
  frames: readonly TreeFrame[];
  /** Each frame's corner as drawn now: what the items in it are placed by. */
  origins: ReadonlyMap<string, SketchPoint>;
  /** Each frame's corner before a frame drag began: a section holding frames stays there while one is dragged. */
  still?: ReadonlyMap<string, SketchPoint>;
}

export const sectionHolds = (item: SketchItem): readonly string[] => (item.kind === "section" ? (item.holds ?? []) : []);

const holdsWhole = (outer: SketchRect, inner: SketchRect) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
const area = (rect: SketchRect) => rect.w * rect.h;
const centerIn = (outer: SketchRect, inner: SketchRect) => {
  const x = inner.x + inner.w / 2;
  const y = inner.y + inner.h / 2;
  return x >= outer.x && x <= outer.x + outer.w && y >= outer.y && y <= outer.y + outer.h;
};
const overlap = (a: SketchRect, b: SketchRect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** A section holds a frame when it covers more than half of the frame's body and does not lie inside it. */
const covers = (box: SketchRect, frame: TreeFrame) => {
  const body = frame.body ?? frame.rect;
  return overlap(box, body) * 2 > area(body) && !holdsWhole(body, box);
};

/** Every item where it is shown: its stored spot moved by how far its parent has moved since it was put there. */
export function resolveTree(items: readonly SketchItem[], frames: TreeFrames): SketchItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const done = new Map<string, SketchItem>();
  const resolving = new Set<string>();
  const shown = (item: SketchItem): SketchItem => {
    const cached = done.get(item.id);
    if (cached) return cached;
    const parent = item.parent;
    const host = parent ? byId.get(parent.id) : undefined;
    resolving.add(item.id);
    const origin = !parent
      ? undefined
      : host?.kind === "section"
        ? resolving.has(host.id)
          ? undefined
          : cornerOf(shown(host))
        : (sectionHolds(item).length > 0 ? (frames.still ?? frames.origins) : frames.origins).get(parent.id);
    resolving.delete(item.id);
    const result = parent && origin ? shift(item, { x: origin.x - parent.x, y: origin.y - parent.y }) : item;
    done.set(item.id, result);
    return result;
  };
  return items.map(shown);
}

const cornerOf = (item: SketchItem): SketchPoint => {
  const box = boundsOf(item);
  return { x: box.x, y: box.y };
};

/** The fields that say where an item is; anything else about it never moves it. */
function withSpotOf(item: SketchItem, spot: SketchItem): SketchItem {
  if (item.kind === "arrow" && spot.kind === "arrow") return { ...item, x1: spot.x1, y1: spot.y1, x2: spot.x2, y2: spot.y2, ...parentOf(spot) };
  if (item.kind === "pen" && spot.kind === "pen") return { ...item, points: spot.points, ...parentOf(spot) };
  if ("x" in item && "x" in spot) return { ...item, x: spot.x, y: spot.y, ...parentOf(spot) };
  return item;
}
const parentOf = (item: SketchItem) => (item.parent ? { parent: item.parent } : {});
function withoutParent(item: SketchItem): SketchItem {
  const free = { ...item };
  delete free.parent;
  return free;
}

/**
 * Stores the canvas after a person put down the `touched` items, given every item where it is now shown (`world`).
 * Each touched item joins the innermost frame or section its middle is in; a touched section holds the frames it
 * goes all the way around (and does not lie in) and those dropped mostly in it, takes in the drawings beside it whose middle it now covers, and
 * gives back the ones it no longer covers. A section already in a frame stays in it when it is resized, or moved with
 * its middle still in the frame, and then only holds frames inside that one. Every other item keeps its parent and its stored spot, so it goes on following its parent.
 */
export interface CommitOptions {
  /** New drawings by where they were started: they go in the frame or section there, which grows to hold them. */
  startAt?: ReadonlyMap<string, SketchPoint>;
  /** Resized items: they stay in their parent, which grows or shrinks with them. */
  keep?: ReadonlySet<string>;
  taking?: ReadonlySet<string>;
  rooted?: ReadonlySet<string>;
}

export function homeFrameOf(items: ReadonlyMap<string, SketchItem>, frames: TreeFrames, id: string, depth = 0): string | undefined {
  const item = items.get(id);
  if (!item || depth > items.size) return undefined;
  const held = sectionHolds(item)[0];
  if (held) return frames.frames.find((frame) => frame.id === held)?.within;
  const host = item.parent?.id;
  if (host === undefined) return undefined;
  return frames.frames.some((frame) => frame.id === host) ? host : homeFrameOf(items, frames, host, depth + 1);
}

export function commitTree(stored: readonly SketchItem[], world: readonly SketchItem[], touched: ReadonlySet<string>, frames: TreeFrames, options: CommitOptions = {}): SketchItem[] {
  const storedById = new Map(stored.map((item) => [item.id, item]));
  const worldById = new Map(world.map((item) => [item.id, item]));
  const hostOf = (id: string) => storedById.get(id)?.parent?.id;
  /** Whether `id` sits, at any depth, in `ancestor`; a chain longer than the canvas is a loop and ends there. */
  const isInside = (id: string, ancestor: string, depth = 0): boolean => {
    const at = hostOf(id);
    if (at === undefined || depth > world.length) return false;
    return at === ancestor || isInside(at, ancestor, depth + 1);
  };
  /** The innermost frame or section the middle of `box` is in; a section only if it is the bigger of the two. */
  const containerOf = (box: SketchRect, skip: (id: string) => boolean): string | undefined => {
    const candidates = [
      ...frames.frames.filter((frame) => !skip(frame.id) && centerIn(frame.rect, box)).map((frame) => ({ id: frame.id, rect: frame.rect })),
      ...world
        .filter((item) => item.kind === "section" && !skip(item.id) && centerIn(boundsOf(item), box) && area(boundsOf(item)) > area(box))
        .map((item) => ({ id: item.id, rect: boundsOf(item) })),
    ];
    return candidates.sort((a, b) => area(a.rect) - area(b.rect))[0]?.id;
  };
  const at = (point: SketchPoint): SketchRect => ({ ...point, w: 0, h: 0 });
  /** Where a touched item goes: where it was started, its parent kept, or the innermost holder of its middle; never a frame it holds. */
  const homeOf = (id: string, box: SketchRect, held: ReadonlySet<string> = new Set()): string | undefined => {
    const home = homeFrameOf(storedById, frames, id);
    const onlyTouched = (other: string) => {
      const frame = worldById.get(id)?.kind === "section" && storedById.has(id) && other !== home ? frames.frames.find((entry) => entry.id === other) : undefined;
      return frame !== undefined && frame.id.startsWith("wt:") && !holdsWhole(frame.inner ?? frame.body ?? frame.rect, box);
    };
    const skip = (other: string) => other === id || held.has(other) || isInside(other, id) || onlyTouched(other);
    const start = options.startAt?.get(id);
    if (start) return containerOf(at(start), skip);
    const before = storedById.get(id);
    const kept = before?.parent?.id;
    if (options.keep?.has(id) && before && sectionHolds(before).length === 0 && !(kept && held.has(kept))) return kept;
    const landed = containerOf(box, skip);
    if (home === undefined || !options.rooted?.has(id)) return landed;
    return landed !== undefined && homeFrameOf(storedById, frames, landed) === home ? landed : home;
  };

  const top = [...touched].filter((id) => worldById.has(id) && ![...touched].some((other) => other !== id && isInside(id, other)));
  const parents = new Map<string, string | undefined>();
  const holds = new Map<string, string[]>();
  const sectionHome = new Map<string, string | undefined>();
  top.forEach((id) => {
    const item = worldById.get(id)!;
    const box = boundsOf(item);
    if (item.kind !== "section") {
      parents.set(id, homeOf(id, box));
      return;
    }
    const homeFrame = frames.frames.find((frame) => frame.id === homeFrameOf(storedById, frames, id));
    const heldBefore = sectionHolds(storedById.get(id) ?? item);
    const stays = homeFrame !== undefined && (options.keep?.has(id) || centerIn(homeFrame.rect, box));
    const held = frames.frames.filter((frame) => covers(box, frame) && (heldBefore.includes(frame.id) || (options.taking ? options.taking.has(frame.id) : holdsWhole(box, frame.body ?? frame.rect))) && (!stays || frame.within === homeFrame.id));
    const heldIds = new Set(held.map((frame) => frame.id));
    // A worktree in a held project is under the section too.
    const under = new Set([...heldIds, ...frames.frames.filter((frame) => frame.within && heldIds.has(frame.within)).map((frame) => frame.id)]);
    const home = homeOf(id, box, under) ?? (stays ? homeFrame.id : undefined);
    // One level only, so the section moves as one block with all it holds: projects if it holds any, else the
    // worktrees of one project.
    const isProject = (id: string) => frames.frames.some((frame) => frame.within === id);
    const outer = held
      .filter((frame) => !(frame.within && heldIds.has(frame.within)))
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    const projects = outer.filter((frame) => isProject(frame.id));
    const own = (projects.length > 0 ? projects : outer.filter((frame) => frame.within === outer[0]?.within)).map((frame) => frame.id);
    holds.set(id, own);
    sectionHome.set(id, home);
    parents.set(id, own[0] ?? home);
  });
  // A section put down takes in the drawings beside it that it covers whole, and gives back the ones it no longer covers.
  sectionHome.forEach((home, id) => {
    const box = boundsOf(worldById.get(id)!);
    world.forEach((item) => {
      if (item.id === id || parents.has(item.id) || touched.has(item.id) || isInside(id, item.id)) return;
      const itemBox = boundsOf(item);
      const host = hostOf(item.id);
      if (host === id && !centerIn(box, itemBox)) parents.set(item.id, containerOf(itemBox, (other) => other === id || other === item.id || isInside(other, item.id)));
      else if (host === home && centerIn(box, itemBox) && area(itemBox) < area(box)) parents.set(item.id, id);
    });
  });

  const originOf = (id: string): SketchPoint | undefined => {
    const host = worldById.get(id);
    return host?.kind === "section" ? cornerOf(host) : frames.origins.get(id);
  };
  const place = (item: SketchItem, host: string | undefined): SketchItem => {
    const origin = host ? originOf(host) : undefined;
    const free = withoutParent(item);
    return host && origin ? { ...free, parent: { id: host, x: origin.x, y: origin.y } } : free;
  };
  return world.map((item) => {
    const before = storedById.get(item.id);
    const decided = parents.has(item.id);
    const next = item.kind === "section" && holds.has(item.id) ? { ...item, holds: holds.get(item.id)! } : item;
    if (decided || !before) return place(next, decided ? parents.get(item.id) : item.parent?.id);
    return withSpotOf(next, before);
  });
}
