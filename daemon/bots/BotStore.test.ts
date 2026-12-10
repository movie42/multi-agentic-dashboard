import { describe, expect, it } from "vitest";
import { defaultSia } from "../../src/common/bots/types.ts";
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
  it("writes sia on first read", async () => {
    const { store, files } = memory(null);
    expect(await store.list()).toEqual([defaultSia(7)]);
    expect(JSON.parse(files.get("/bots.json") ?? "{}").bots[0]).toMatchObject({ id: "sia", name: "sia" });
  });

  it("reads sia saved under her earlier name 시아 as sia", async () => {
    const { store } = memory(JSON.stringify({ bots: [{ ...defaultSia(1), name: "시아" }] }));
    expect((await store.list())[0]?.name).toBe("sia");
  });

  it("leaves an unreadable file alone and runs on the defaults", async () => {
    const { store, files } = memory("{oops");
    expect((await store.list()).map((bot) => bot.id)).toEqual(["sia"]);
    expect(files.get("/bots.json")).toBe("{oops");
  });

  it("saves new settings but keeps the creation time and refuses bad ones", async () => {
    const { store } = memory(JSON.stringify({ bots: [{ ...defaultSia(1) }] }));
    const saved = await store.save({ ...defaultSia(99), workerLimit: 2 });
    expect(saved).toMatchObject({ workerLimit: 2, createdAt: 1, updatedAt: 7 });
    expect(await store.save({ ...defaultSia(1), workerLimit: 51 })).toBeNull();
    expect(await store.save({ ...defaultSia(1), id: "ghost" })).toBeNull();
  });

  it("moves an earlier bots.json to the new shape once: sia becomes the default, her scope comes from her watch list, a backup is kept", async () => {
    const earlier = JSON.stringify({ bots: [{ ...defaultSia(1), scopeProjects: undefined, isDefault: undefined, schedule: { days: [1] }, diaryFolder: "/d", watch: [{ project: "/code/shop", slackChannels: ["#a"], jiraProjects: [], notionPages: [], figmaFiles: [] }] }] });
    const { store, files } = memory(earlier);
    const [sia] = await store.list();
    expect(sia).toMatchObject({ id: "sia", isDefault: true, scopeProjects: ["/code/shop"] });
    expect(files.get("/bots.json.before-multi.bak")).toBe(earlier);
    expect(JSON.parse(files.get("/bots.json") ?? "{}").bots[0]).toMatchObject({ isDefault: true, scopeProjects: ["/code/shop"] });
  });

  it("creates another sia, refuses a taken id, and never removes the default one", async () => {
    const { store } = memory(null);
    await store.list();
    const made = await store.create({ ...defaultSia(0), id: "compose", name: "컴포즈", isDefault: true, scopeProjects: ["/code/compose"] });
    expect(made).toMatchObject({ id: "compose", isDefault: false, createdAt: 7 });
    expect(await store.create({ ...defaultSia(0), id: "compose", name: "또" })).toBeNull();
    expect(await store.remove("sia")).toBe(false);
    expect(await store.remove("compose")).toBe(true);
    expect((await store.list()).map((bot) => bot.id)).toEqual(["sia"]);
  });
});
