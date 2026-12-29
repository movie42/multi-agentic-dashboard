import { mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { SketchItem } from "@/common/sketch/types";
import { SketchStore } from "./SketchStore";

const note = (id: string): Extract<SketchItem, { kind: "note" }> => ({ kind: "note", id, x: 0, y: 0, w: 100, h: 80, color: "yellow", text: id });

async function setup(initial?: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "sketches-"));
  const file = path.join(dir, "sketches.json");
  if (initial !== undefined) await writeFile(file, initial);
  return { dir, file, store: (warn: (scope: string) => void = () => undefined) => new SketchStore(file, warn, () => 1000) };
}

describe("SketchStore", () => {
  it("reads an empty canvas without writing a file", async () => {
    const { store, dir } = await setup();
    expect(await store().read("/repo")).toEqual([]);
    expect(await readdir(dir)).toEqual([]);
  });

  it("keeps each canvas apart when saves arrive together", async () => {
    const { store, file } = await setup();
    const sketches = store();
    await Promise.all([sketches.write("/a", [note("a")]), sketches.write("/b", [note("b")])]);
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(Object.keys(saved.boards).sort()).toEqual(["/a", "/b"]);
    expect(await sketches.read("/a")).toEqual([note("a")]);
  });

  it("waits while another process holds the file, then saves on top of what that process wrote", async () => {
    const { store, file } = await setup(JSON.stringify({ boards: {} }));
    await writeFile(`${file}.lock`, "other");
    const saving = store().write("/a", [note("a")]);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(JSON.parse(await readFile(file, "utf8")).boards).toEqual({});
    await writeFile(file, JSON.stringify({ boards: { "/b": [note("b")] } }));
    await rm(`${file}.lock`);
    await saving;
    expect(Object.keys(JSON.parse(await readFile(file, "utf8")).boards).sort()).toEqual(["/a", "/b"]);
  });

  it("takes over a lock a crashed process left behind", async () => {
    const { store, file } = await setup(JSON.stringify({ boards: {} }));
    await writeFile(`${file}.lock`, "crashed");
    const old = new Date(Date.now() - 60_000);
    await utimes(`${file}.lock`, old, old);
    await store().write("/a", [note("a")]);
    expect(Object.keys(JSON.parse(await readFile(file, "utf8")).boards)).toEqual(["/a"]);
  });

  it("keeps the capture an agent just took when a board read before that is saved, but not one a person removed", async () => {
    const { store } = await setup();
    const sketches = store();
    const shot = (id: string, at: number, byAgent: boolean) => ({ id, kind: "image" as const, path: `/${id}.jpg`, at, sent: false, byAgent });
    const phone: SketchItem = { kind: "simulator", id: "sim", x: 0, y: 0, w: 100, h: 100, color: "ink", device: null };
    // The store's clock stands at 1000.
    await sketches.update(() => ({ "/a": [{ ...phone, captures: [shot("new", 900, true), shot("old", 0, true), shot("mine", 900, false)] }] }));
    await sketches.write("/a", [{ ...phone, captures: [] }]);
    const [kept] = await sketches.read("/a");
    expect(kept?.kind === "simulator" && kept.captures?.map(({ id }) => id)).toEqual(["new", "old"]);
    const later = await setup(JSON.stringify({ boards: { "/a": [{ ...phone, captures: [shot("old", 0, true)] }] } }));
    const clock = new SketchStore(later.file, () => undefined, () => 60_000);
    await clock.write("/a", [phone]);
    expect((await clock.read("/a"))[0]).toEqual(phone);
  });

  it("keeps a simulator a session just put on the canvas, and its arrow, when a board read before that is saved", async () => {
    const { store } = await setup();
    const box = { x: 0, y: 0, w: 320, h: 720, color: "ink" } as const;
    const phone: SketchItem = { kind: "simulator", id: "sim", ...box, device: null, beside: "s1" };
    const arrow: SketchItem = { kind: "arrow", id: "line", x1: 0, y1: 0, x2: 0, y2: 0, color: "ink", from: "sim", to: "s1" };
    const sketches = store();
    await sketches.write("/a", [phone, arrow]);
    await sketches.write("/a", [note("a")]);
    expect(await sketches.read("/a")).toEqual([note("a"), phone, arrow]);
    // The canvas gave it its spot; from then on a person can take it away.
    await sketches.write("/a", [{ kind: "simulator", id: "sim", ...box, device: null }]);
    await sketches.write("/a", [note("a")]);
    expect(await sketches.read("/a")).toEqual([note("a")]);
  });

  it("drops a canvas's entry when its drawing is emptied", async () => {
    const { store, file } = await setup();
    const sketches = store();
    await sketches.write("/a", [note("a")]);
    await sketches.write("/a", []);
    expect(JSON.parse(await readFile(file, "utf8")).boards).toEqual({});
  });

  it("moves a broken file aside instead of overwriting it", async () => {
    const { store, dir } = await setup("{not json");
    const warnings: string[] = [];
    expect(await store((scope) => warnings.push(scope)).read("/a")).toEqual([]);
    expect(warnings).toEqual(["sketches"]);
    expect(await readdir(dir)).toEqual(["sketches.json.1000.bak"]);
  });

  describe("with an item another version of the app drew", () => {
    const unknown = { kind: "kind-of-a-newer-build", id: "s", x: 0, y: 0, w: 10, h: 10, color: "ink" };
    const saved = async (file: string) => JSON.parse(await readFile(file, "utf8")).boards;

    it("reads the rest of the canvas and leaves the file in place", async () => {
      const { store, dir } = await setup(JSON.stringify({ boards: { "/a": [note("a"), unknown] } }));
      expect(await store().read("/a")).toEqual([note("a")]);
      expect(await readdir(dir)).toEqual(["sketches.json"]);
    });

    it("keeps that item through saves of its canvas, of another one, and of every canvas", async () => {
      const { store, file } = await setup(JSON.stringify({ boards: { "/a": [note("a"), unknown] } }));
      const sketches = store();
      await sketches.write("/a", [note("b")]);
      expect(await saved(file)).toEqual({ "/a": [note("b"), unknown] });
      await sketches.write("/a", []);
      await sketches.write("/b", [note("c")]);
      expect(await saved(file)).toEqual({ "/a": [unknown], "/b": [note("c")] });
      await sketches.update(() => ({ "/b": [note("d")] }));
      expect(await saved(file)).toEqual({ "/a": [unknown], "/b": [note("d")] });
    });
  });

  it("edits every canvas in one step and leaves the file alone when nothing changes", async () => {
    const { store, file } = await setup();
    const sketches = store();
    await sketches.write("/a", [note("a")]);
    await sketches.update((boards) => ({ ...boards, "/b": [note("b")] }));
    expect(await sketches.read("/b")).toEqual([note("b")]);
    const before = await readFile(file, "utf8");
    await sketches.update(() => null);
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("keeps an answer the daemon wrote over a save made from the board before it", async () => {
    const { store } = await setup();
    const sketches = store();
    await sketches.write("/repo", [note("out"), note("b")]);
    await sketches.update((boards) => ({ ...boards, "/repo": (boards["/repo"] ?? []).map((item) => (item.id === "out" ? { ...item, text: "에이전트 답", answeredAt: 2000 } : item)) }));
    await sketches.write("/repo", [{ ...note("out"), text: "옛 내용" }, { ...note("b"), text: "사람이 고침" }]);
    expect(await sketches.read("/repo")).toEqual([{ ...note("out"), text: "에이전트 답", answeredAt: 2000 }, { ...note("b"), text: "사람이 고침" }]);
  });

  it("lets a person edit an answer once their board has it", async () => {
    const { store } = await setup();
    const sketches = store();
    await sketches.write("/repo", [{ ...note("out"), text: "에이전트 답", answeredAt: 2000 }]);
    await sketches.write("/repo", [{ ...note("out"), text: "고친 답", answeredAt: 2000 }]);
    expect(await sketches.read("/repo")).toEqual([{ ...note("out"), text: "고친 답", answeredAt: 2000 }]);
  });

  it("keeps the session the daemon started for an agent over a save made before it", async () => {
    const { store } = await setup();
    const sketches = store();
    const agent: SketchItem = { kind: "agent", id: "b", x: 0, y: 0, w: 220, h: 140, color: "ink", shape: "rect", role: null, persona: null, prompt: "", model: null, effort: null, sessionId: null, cwd: "/repo" };
    await sketches.write("/repo", [agent]);
    await sketches.update((boards) => ({ ...boards, "/repo": [{ ...agent, sessionId: "s-1" }] }));
    await sketches.write("/repo", [{ ...agent, x: 40 }]);
    expect(await sketches.read("/repo")).toEqual([{ ...agent, x: 40, sessionId: "s-1" }]);
  });
});
