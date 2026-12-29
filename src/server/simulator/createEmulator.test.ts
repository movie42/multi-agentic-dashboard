import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createEmulator, newEmulatorSchema } from "./createEmulator";

vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return { ...real, writeFile: vi.fn(real.writeFile) };
});

async function setUp(images: string[] = ["android-34/google_apis/arm64-v8a", "android-36/google_apis/arm64-v8a", "android-37/google_apis/x86_64"]) {
  const root = await mkdtemp(path.join(os.tmpdir(), "sia-avd-"));
  const folders = { sdk: path.join(root, "sdk"), avds: path.join(root, "avd") };
  await Promise.all(images.map((image) => mkdir(path.join(folders.sdk, "system-images", image), { recursive: true })));
  return folders;
}
const phone = newEmulatorSchema.parse({ name: "Galaxy S26", width: 1080, height: 2340 });

describe("createEmulator", () => {
  it("makes one of that size with the newest image this Mac can run", async () => {
    const folders = await setUp();
    expect(await createEmulator(phone, folders, "arm64-v8a")).toBe("Galaxy_S26");
    const config = await readFile(path.join(folders.avds, "Galaxy_S26.avd", "config.ini"), "utf8");
    expect(config).toContain("hw.lcd.width=1080\nhw.lcd.height=2340\n");
    expect(config).toContain("image.sysdir.1=system-images/android-36/google_apis/arm64-v8a/");
    expect(config).not.toContain("hinge");
    expect(await readFile(path.join(folders.avds, "Galaxy_S26.ini"), "utf8")).toContain("target=android-36");
  });

  it("gives a folding one a hinge in the middle and its cover", async () => {
    const folders = await setUp();
    await createEmulator({ ...phone, name: "Fold", width: 2448, height: 1848, cover: { width: 1248, height: 1972 } }, folders, "arm64-v8a");
    const config = await readFile(path.join(folders.avds, "Fold.avd", "config.ini"), "utf8");
    expect(config).toContain("hw.sensor.hinge.areas=1224-0-0-1848");
    expect(config).toContain("hw.displayRegion.0.1.width=1248");
  });

  it("leaves one that has the name already as it is", async () => {
    const folders = await setUp();
    await createEmulator(phone, folders, "arm64-v8a");
    const file = path.join(folders.avds, "Galaxy_S26.avd", "config.ini");
    const before = await readFile(file, "utf8");
    await expect(createEmulator({ ...phone, width: 720 }, folders, "arm64-v8a")).rejects.toThrow("이미 있어요");
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("leaves the name free when it could not be finished", async () => {
    const folders = await setUp();
    vi.mocked(writeFile).mockRejectedValueOnce(new Error("disk full"));
    await expect(createEmulator(phone, folders, "arm64-v8a")).rejects.toThrow("disk full");
    expect(await createEmulator(phone, folders, "arm64-v8a")).toBe("Galaxy_S26");
  });

  it("says so when there is no image, and takes no name that leaves the folder", async () => {
    await expect(createEmulator(phone, await setUp([]), "arm64-v8a")).rejects.toThrow("시스템 이미지");
    expect(newEmulatorSchema.safeParse({ ...phone, name: "../x" }).success).toBe(false);
  });
});
