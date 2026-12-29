import { describe, expect, it } from "vitest";
import type { ExecFileFn } from "@/server/shared/ports";
import { AndroidDevices } from "./AndroidDevices";

const FOLDER = "/home/avd";
const INI: Record<string, string> = { Galaxy_Z_Fold8_API_36: "path=/x\ntarget=android-36\n", Old_Phone: "target=android-30\n" };

function setup({ attached, props = {}, names = {}, adbFails = false, isDown = () => false, processes = "" }: { processes?: string; attached: string; props?: Record<string, string>; names?: Record<string, string>; adbFails?: boolean; isDown?: () => boolean }) {
  const calls: string[][] = [];
  const execFile: ExecFileFn = async (file, args) => {
    if (file === "/bin/ps") return { stdout: processes, stderr: "" };
    calls.push(args);
    if (adbFails || isDown()) throw new Error("spawn adb ENOENT");
    if (args[0] === "devices") return { stdout: `List of devices attached\n${attached}\n`, stderr: "" };
    const serial = args[1] ?? "";
    if (args[2] === "emu") return { stdout: `${names[serial] ?? ""}\r\nOK\r\n`, stderr: "" };
    if (props[serial] === "busy") throw new Error("timed out");
    return { stdout: props[serial] ?? "", stderr: "" };
  };
  const devices = new AndroidDevices({
    execFile,
    adb: "adb",
    avdFolder: FOLDER,
    readDir: async () => ["Galaxy_Z_Fold8_API_36.ini", "Galaxy_Z_Fold8_API_36.avd", "Old_Phone.ini"],
    readFile: async (file) => INI[file.slice(FOLDER.length + 1, -".ini".length)] ?? "",
  });
  return { devices, calls };
}

describe("AndroidDevices", () => {
  it("tells the running emulators by their virtual device, whatever adb calls them today", async () => {
    const running = async (serial: string) => setup({ attached: `${serial}\tdevice`, props: { [serial]: "1\nGalaxy_Z_Fold8_API_36\n16\n" } }).devices.list();
    expect(await running("emulator-5554")).toContainEqual({ avd: "Galaxy_Z_Fold8_API_36", name: "Galaxy Z Fold8 API 36", os: "Android 16", serial: "emulator-5554" });
    expect(await running("emulator-5560")).toContainEqual({ avd: "Galaxy_Z_Fold8_API_36", name: "Galaxy Z Fold8 API 36", os: "Android 16", serial: "emulator-5560" });
  });

  it("lists the ones that are off with the version they are made for", async () => {
    expect(await setup({ attached: "" }).devices.list()).toEqual([
      { avd: "Galaxy_Z_Fold8_API_36", name: "Galaxy Z Fold8 API 36", os: "Android 16", serial: null },
      { avd: "Old_Phone", name: "Old Phone", os: "Android API 30", serial: null },
    ]);
  });

  it("tells one that is still starting from one that is off", async () => {
    const { devices } = setup({ attached: "emulator-5554\tdevice\nemulator-5556\toffline", props: { "emulator-5554": "\nGalaxy_Z_Fold8_API_36\n16\n" }, names: { "emulator-5556": "Old_Phone" } });
    expect((await devices.list()).map(({ avd, serial, starting }) => [avd, serial, starting])).toEqual([
      ["Galaxy_Z_Fold8_API_36", null, true],
      ["Old_Phone", null, true],
    ]);
  });

  it("tells one that runs without adb seeing it from one that is off", async () => {
    const { devices } = setup({ attached: "", processes: "  77 /sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64 -avd Old_Phone\n" });
    expect((await devices.list()).map(({ avd, serial, starting }) => [avd, serial, starting])).toEqual([
      ["Galaxy_Z_Fold8_API_36", null, undefined],
      ["Old_Phone", null, true],
    ]);
  });

  it("does not take one for off that is too busy to answer once", async () => {
    const props: Record<string, string> = { "emulator-5554": "1\nGalaxy_Z_Fold8_API_36\n16\n" };
    const { devices } = setup({ attached: "emulator-5554\tdevice", props, names: { "emulator-5554": "Galaxy_Z_Fold8_API_36" } });
    await devices.list();
    props["emulator-5554"] = "busy";
    expect(await devices.list()).toContainEqual(expect.objectContaining({ avd: "Galaxy_Z_Fold8_API_36", serial: "emulator-5554" }));
  });

  it("keeps what was running when adb itself fails once", async () => {
    const options = { attached: "emulator-5554\tdevice", props: { "emulator-5554": "1\nGalaxy_Z_Fold8_API_36\n16\n" } };
    const adb = { down: false };
    const { devices } = setup({ ...options, isDown: () => adb.down });
    await devices.list();
    adb.down = true;
    expect(await devices.list()).toContainEqual(expect.objectContaining({ avd: "Galaxy_Z_Fold8_API_36", serial: "emulator-5554" }));
  });

  it("neither lists nor talks to a phone on the cable", async () => {
    const { devices, calls } = setup({ attached: "R5AB123CDEF\tdevice" });
    expect(await devices.list()).toHaveLength(2);
    expect(calls.flat()).not.toContain("R5AB123CDEF");
  });

  it("still lists what is installed when adb is missing", async () => {
    expect(await setup({ attached: "", adbFails: true }).devices.list()).toHaveLength(2);
  });
});
