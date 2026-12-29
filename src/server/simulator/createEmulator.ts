import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { errorCode } from "@/server/shared/ports";

const side = z.number().int().min(320).max(4096);
export const newEmulatorSchema = z.object({
  name: z.string().trim().regex(/^[A-Za-z0-9][\w .-]{0,60}$/),
  width: side,
  height: side,
  density: z.number().int().min(120).max(640).default(420),
  /** The outer screen of one that folds like a book. */
  cover: z.object({ width: side, height: side }).optional(),
});
export type NewEmulator = z.infer<typeof newEmulatorSchema>;

interface Folders {
  /** Android's SDK, which holds the system images. */
  sdk: string;
  avds: string;
}

interface SystemImage {
  api: number;
  tag: string;
  abi: string;
}

const namesIn = (folder: string): Promise<string[]> =>
  readdir(folder).catch((error: unknown): string[] => {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return [];
    throw error;
  });

/** The newest phone image on this Mac. */
async function newestImage(sdk: string, abi: string): Promise<SystemImage | null> {
  const root = path.join(sdk, "system-images");
  const found = await Promise.all(
    (await namesIn(root)).map(async (platform) => {
      const api = Number(/^android-(\d+)$/.exec(platform)?.[1]);
      if (!api) return [];
      const tags = (await namesIn(path.join(root, platform))).filter((tag) => tag.startsWith("google_apis") || tag === "default");
      const abis = await Promise.all(tags.map(async (tag) => ((await namesIn(path.join(root, platform, tag))).includes(abi) ? [{ api, tag, abi }] : [])));
      return abis.flat();
    }),
  );
  return found.flat().toSorted((a, b) => b.api - a.api || a.tag.length - b.tag.length)[0] ?? null;
}

/** An emulator's settings; the emulator fills in the rest when it first starts. */
export function emulatorConfig({ width, height, density, cover }: NewEmulator, { api, tag, abi }: SystemImage): string {
  const settings: Record<string, string | number> = {
    "avd.ini.encoding": "UTF-8",
    "abi.type": abi,
    "hw.cpu.arch": abi === "x86_64" ? "x86_64" : "arm64",
    "hw.cpu.ncore": 4,
    "hw.ramSize": 4096,
    "vm.heapSize": "228M",
    "disk.dataPartition.size": 6442450944,
    "hw.gpu.enabled": "yes",
    "hw.gpu.mode": "host",
    "hw.keyboard": "no",
    "hw.lcd.width": width,
    "hw.lcd.height": height,
    "hw.lcd.density": density,
    "hw.accelerometer": "yes",
    "hw.sensors.orientation": "yes",
    "image.sysdir.1": `system-images/android-${api}/${tag}/${abi}/`,
    "tag.id": tag,
    ...(cover
      ? {
          // Android's own rules for folding are chosen by this device's name.
          "hw.device.manufacturer": "Google",
          "hw.device.name": "pixel_9_pro_fold",
          "hw.displayRegion.0.1.width": cover.width,
          "hw.displayRegion.0.1.height": cover.height,
          "hw.displayRegion.0.1.xOffset": 0,
          "hw.displayRegion.0.1.yOffset": 0,
          "hw.sensor.hinge": "yes",
          "hw.sensor.hinge.count": 1,
          "hw.sensor.hinge.type": 1,
          "hw.sensor.hinge.sub_type": 1,
          "hw.sensor.hinge.ranges": "0-180",
          "hw.sensor.hinge.defaults": 180,
          "hw.sensor.hinge.areas": `${Math.round(width / 2)}-0-0-${height}`,
          "hw.sensor.hinge.fold_to_displayRegion.0.1_at_posture": 1,
          "hw.sensor.hinge.resizable.config": 1,
          "hw.sensor.posture_list": "1, 2, 3",
          "hw.sensor.hinge_angles_posture_definitions": "0-30, 30-150, 150-180",
        }
      : {}),
  };
  return `${Object.entries(settings).map(([key, value]) => `${key}=${value}`).join("\n")}\n`;
}

/** Makes an emulator out of an image this Mac has, and tells its name. */
export async function createEmulator(wanted: NewEmulator, { sdk, avds }: Folders, abi = process.arch === "arm64" ? "arm64-v8a" : "x86_64"): Promise<string> {
  if (wanted.cover && wanted.width <= wanted.cover.width) throw new Error("펼친 화면이 커버 화면보다 넓어야 해요");
  const image = await newestImage(sdk, abi);
  if (!image) throw new Error("이 맥에 안드로이드 시스템 이미지가 없어요. Android Studio의 SDK Manager에서 먼저 받아야 해요.");
  const avd = wanted.name.replaceAll(" ", "_");
  const folder = path.join(avds, `${avd}.avd`);
  const taken = (error: unknown): never => {
    throw errorCode(error) === "EEXIST" ? new Error("같은 이름의 에뮬레이터가 이미 있어요") : error;
  };
  await mkdir(avds, { recursive: true });
  // The list reads the .ini, so one without its settings never shows.
  if ((await namesIn(avds)).includes(`${avd}.ini`)) throw new Error("같은 이름의 에뮬레이터가 이미 있어요");
  await mkdir(folder).catch(taken);
  try {
    await writeFile(path.join(folder, "config.ini"), emulatorConfig(wanted, image));
    await writeFile(path.join(avds, `${avd}.ini`), `avd.ini.encoding=UTF-8\npath=${folder}\npath.rel=avd/${avd}.avd\ntarget=android-${image.api}\n`, { flag: "wx" }).catch(taken);
  } catch (error) {
    // Made just now by this call; left behind it would keep the name taken with nothing in the list.
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
  return avd;
}
