import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_ROLES } from "@/common/roles/roles";
import { RoleStore } from "./RoleStore";

async function setup(initial?: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "roles-"));
  const file = path.join(dir, "roles.json");
  if (initial !== undefined) await writeFile(file, initial);
  return new RoleStore(file, () => undefined);
}

describe("RoleStore", () => {
  it("reads the default roles before anything is saved", async () => {
    expect(await (await setup()).read()).toEqual(DEFAULT_ROLES);
  });

  it("keeps edited roles and brings them back", async () => {
    const store = await setup();
    const edited = DEFAULT_ROLES.map((role) => (role.id === "review" ? { ...role, model: "opus" as const, skills: ["how"] } : role));
    await store.write(edited);
    expect((await store.read()).find((role) => role.id === "review")).toMatchObject({ model: "opus", skills: ["how"] });
  });

  it("falls back to the defaults when the file is unreadable", async () => {
    expect(await (await setup("{ not json")).read()).toEqual(DEFAULT_ROLES);
  });
});
