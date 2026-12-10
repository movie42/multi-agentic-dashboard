import { describe, expect, it } from "vitest";
import { siaTemplate } from "../../src/common/bots/types.ts";
import { BotStore } from "./BotStore.ts";

function memory(initial: string | null) {
  const files = new Map<string, string>(initial === null ? [] : [["/bots.json", initial]]);
  const store = new BotStore({
    file: "/bots.json",
    now: () => 7,
    read: async (file) => {
      const body = files.get(file);
      if (body === undefined) throw Object.assign(new Error("missing"), { code: "ENOENT" });
      return body;
    },
    write: async (file, body) => {
      files.set(file, body);
    },
  });
  return { store, files };
}

describe("BotStore", () => {
  it("starts with no sia: reading the list makes none", async () => {
    const { store, files } = memory(null);
    expect(await store.list()).toEqual([]);
    expect(files.has("/bots.json")).toBe(false);
  });

  it("leaves an unreadable file alone and lists no sia", async () => {
    const { store, files } = memory("{oops");
    expect(await store.list()).toEqual([]);
    expect(files.get("/bots.json")).toBe("{oops");
  });

  it("saves new settings but keeps the creation time and refuses bad ones", async () => {
    const { store } = memory(JSON.stringify({ bots: [{ ...siaTemplate(1), id: "compose" }] }));
    const saved = await store.save({ ...siaTemplate(99), id: "compose", workerLimit: 2 });
    expect(saved).toMatchObject({ workerLimit: 2, createdAt: 1, updatedAt: 7 });
    expect(await store.save({ ...siaTemplate(1), id: "compose", workerLimit: 51 })).toBeNull();
    expect(await store.save({ ...siaTemplate(1), id: "ghost" })).toBeNull();
  });

  it("removes the old central sia once, keeping a backup, and leaves the other sias", async () => {
    const earlier = JSON.stringify({ bots: [{ ...siaTemplate(1), id: "sia", isDefault: true }, { ...siaTemplate(1), id: "compose", name: "컴포즈" }] });
    const { store, files } = memory(earlier);
    expect((await store.list()).map((bot) => bot.id)).toEqual(["compose"]);
    expect(files.get("/bots.json.before-no-central.bak")).toBe(earlier);
    expect(JSON.parse(files.get("/bots.json") ?? "{}").bots.map((bot: { id: string }) => bot.id)).toEqual(["compose"]);
  });

  it("also drops sia from a file written before there were several sias", async () => {
    const earlier = JSON.stringify({ bots: [{ ...siaTemplate(1), id: "sia", scopeProjects: undefined }] });
    const { store } = memory(earlier);
    expect(await store.list()).toEqual([]);
  });

  it("creates a sia, refuses a taken id, and removes any sia", async () => {
    const { store } = memory(null);
    const made = await store.create({ ...siaTemplate(0), id: "compose", name: "컴포즈", scopeProjects: ["/code/compose"] });
    expect(made).toMatchObject({ id: "compose", createdAt: 7 });
    expect(made).not.toHaveProperty("isDefault");
    expect(await store.create({ ...siaTemplate(0), id: "compose", name: "또" })).toBeNull();
    expect(await store.remove("compose")).toBe(true);
    expect(await store.list()).toEqual([]);
  });
});
