import path from "node:path";
import type { ExecFileFn } from "@/server/shared/ports";
import { runningEmulators } from "./emulatorProcesses";

export interface AndroidDevice {
  avd: string;
  name: string;
  os: string;
  /** Null while it is off or still starting. */
  serial: string | null;
  /** It runs but takes no commands: on its way up or down, whoever started it, or stuck there. */
  starting?: boolean;
}

export interface AndroidDevicesOptions {
  execFile: ExecFileFn;
  adb: string;
  /** Where the virtual devices are kept, each with a .ini file of its name. */
  avdFolder: string;
  readDir: (folder: string) => Promise<string[]>;
  readFile: (file: string) => Promise<string>;
}

/** Android's versions went one by one with the API level from this one on. */
const EVEN_API = 33;
const API_AHEAD = 20;
const PROPERTIES = "getprop sys.boot_completed; getprop ro.boot.qemu.avd_name; getprop ro.build.version.release";

const nameOf = (avd: string) => avd.replaceAll("_", " ");
const messageOf = (error: unknown) => (error instanceof Error ? error.message : error);

function versionOf(ini: string): string {
  const api = Number(/^target=android-(\d+)/m.exec(ini)?.[1]);
  if (!api) return "Android";
  return api >= EVEN_API ? `Android ${api - API_AHEAD}` : `Android API ${api}`;
}

/** The Android emulators of this Mac. A phone on the cable is left alone. */
export class AndroidDevices {
  /** What the emulators that are on told last, by serial. */
  private readonly known = new Map<string, AndroidDevice>();

  constructor(private readonly options: AndroidDevicesOptions) {}

  async list(): Promise<AndroidDevice[]> {
    const [installed, running, processes] = await Promise.all([this.installed(), this.running(), this.processes()]);
    const rest = installed
      .filter(({ avd }) => !running.some((device) => device.avd === avd))
      .map((device) => (processes.includes(device.avd) ? { ...device, starting: true } : device));
    const versions = new Map(installed.map(({ avd, os }) => [avd, os]));
    return [...running.map((device) => (device.starting ? { ...device, os: versions.get(device.avd) ?? device.os } : device)), ...rest];
  }

  /** adb does not see one that has just started, is closing or hangs. */
  private async processes(): Promise<string[]> {
    const found = await runningEmulators(this.options.execFile).catch((error: unknown) => {
      console.warn("[android] processes not read", messageOf(error));
      return [];
    });
    return found.map(({ avd }) => avd);
  }

  private async installed(): Promise<AndroidDevice[]> {
    const { avdFolder, readDir, readFile } = this.options;
    // No folder: Android Studio was never set up here.
    const files = (await readDir(avdFolder).catch(() => [])).filter((file) => file.endsWith(".ini"));
    return Promise.all(
      files.map(async (file) => {
        const avd = file.slice(0, -".ini".length);
        return { avd, name: nameOf(avd), os: versionOf(await readFile(path.join(avdFolder, file)).catch(() => "")), serial: null };
      }),
    );
  }

  private async running(): Promise<AndroidDevice[]> {
    const { execFile, adb } = this.options;
    const attached = await execFile(adb, ["devices"], { timeout: 10_000 }).catch((error: unknown) => {
      console.warn("[android] devices not read", messageOf(error));
      return null;
    });
    // adb did not answer once: what ran still runs.
    if (!attached) return [...this.known.values()];
    // One that is starting or stopping is offline.
    const serials = [...attached.stdout.matchAll(/^(emulator-\d+)\t(?:device|offline)$/gm)].flatMap(([, serial]) => serial ?? []);
    [...this.known.keys()].filter((serial) => !serials.includes(serial)).forEach((serial) => this.known.delete(serial));
    return (await Promise.all(serials.map((serial) => this.attached(serial)))).flat();
  }

  private async attached(serial: string): Promise<AndroidDevice[]> {
    const { execFile, adb } = this.options;
    const told = await execFile(adb, ["-s", serial, "shell", PROPERTIES], { timeout: 5000 }).catch((error: unknown) => {
      console.warn("[android] emulator not read", serial, messageOf(error));
      return null;
    });
    const known = this.known.get(serial);
    // Too busy to answer once: it is still what it was.
    if (!told && known) return [known];
    const [started, booted, release] = (told?.stdout ?? "").split("\n").map((line) => line.trim());
    // The emulator itself knows its name before Android runs in it.
    const avd = booted || (await this.nameOnConsole(serial));
    if (!avd) return [];
    if (started !== "1") return [{ avd, name: nameOf(avd), os: "Android", serial: null, starting: true }];
    const device = { avd, name: nameOf(avd), os: `Android ${release}`, serial };
    this.known.set(serial, device);
    return [device];
  }

  private async nameOnConsole(serial: string): Promise<string> {
    const { execFile, adb } = this.options;
    const { stdout } = await execFile(adb, ["-s", serial, "emu", "avd", "name"], { timeout: 5000 }).catch(() => ({ stdout: "" }));
    return stdout.split("\n")[0]?.trim() ?? "";
  }
}
