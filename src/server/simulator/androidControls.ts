import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExecFileFn } from "@/server/shared/ports";
import type { AndroidControls } from "./AndroidHost";
import { endEmulator } from "./emulatorProcesses";

export interface AndroidSdk {
  root: string;
  adb: string;
  emulator: string;
  /** Where the virtual devices are kept. */
  avds: string;
}

/** Android Studio's own places, unless the environment names others. An app started from the Dock has no such environment. */
export function sdkFolder(env: NodeJS.ProcessEnv = process.env): AndroidSdk {
  const sdk = env.ANDROID_HOME ?? env.ANDROID_SDK_ROOT ?? path.join(os.homedir(), "Library", "Android", "sdk");
  const adb = path.join(sdk, "platform-tools", "adb");
  return {
    root: sdk,
    adb: existsSync(adb) ? adb : "adb",
    emulator: path.join(sdk, "emulator", "emulator"),
    avds: env.ANDROID_AVD_HOME ?? path.join(env.ANDROID_USER_HOME ?? path.join(os.homedir(), ".android"), "avd"),
  };
}

const HINGE = /hinge-angle0 = (-?[\d.]+)/;
const TURNS = { "0": 0, "90": 90, "180": 180, "270": 270 } as const;
const isTurn = (value: string | undefined): value is keyof typeof TURNS => value !== undefined && value in TURNS;

export function androidControls(execFile: ExecFileFn, sdk: AndroidSdk): AndroidControls {
  const adb = async (serial: string, ...args: string[]) => (await execFile(sdk.adb, ["-s", serial, ...args], { timeout: 10_000 })).stdout;
  return {
    hinge: async (serial) => {
      const told = HINGE.exec(await adb(serial, "emu", "sensor", "get", "hinge-angle0"))?.[1];
      if (told === undefined) throw new Error("no hinge angle");
      return Math.round(Number(told));
    },
    setHinge: async (serial, degrees) => {
      const told = await adb(serial, "emu", "sensor", "set", "hinge-angle0", String(degrees));
      // The emulator's console refuses with KO and still ends well.
      if (/^KO/m.test(told)) throw new Error("에뮬레이터가 접기를 받지 않았어요");
    },
    pose: async (serial) => {
      const told = await adb(serial, "shell", "wm size; dumpsys window displays | grep -o 'mCurrentRotation=ROTATION_[0-9]*'");
      const turn = /ROTATION_(\d+)/.exec(told)?.[1];
      const [, width, height] = /Physical size: (\d+)x(\d+)/.exec(told) ?? [];
      if (!isTurn(turn) || !width || !height) throw new Error("no pose");
      return { turned: TURNS[turn], panel: { width: Number(width), height: Number(height) } };
    },
    turn: async (serial) => void (await adb(serial, "emu", "rotate")),
    start: (avd) => {
      const folder = path.join(os.tmpdir(), "agent-control");
      mkdirSync(folder, { recursive: true });
      const log = openSync(path.join(folder, `emulator-${avd}.log`), "w");
      // On its own, so it stays on when sia ends, as an iOS simulator does.
      const child = spawn(sdk.emulator, ["-avd", avd, "-no-window"], { detached: true, stdio: ["ignore", log, log] });
      child.unref();
      closeSync(log);
      const exited = new Promise<void>((resolve) => {
        child.once("exit", () => resolve());
        child.once("error", (error) => {
          console.error("[android] emulator not started", avd, error);
          resolve();
        });
      });
      return { exited };
    },
    kill: async (serial) => void (await adb(serial, "emu", "kill")),
    end: (avd, force) => endEmulator(execFile, avd, force),
  };
}
