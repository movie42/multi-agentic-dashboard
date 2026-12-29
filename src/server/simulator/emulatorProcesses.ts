import type { ExecFileFn } from "@/server/shared/ports";

/** From the start of the line, so a command that only mentions an emulator is not taken for one. */
const EMULATOR = /^\s*(\d+) \/\S*\/qemu-system-\S+ (?:.* )?(?:-avd |@)([\w.-]+)(?= |$)/gm;

/** The Android emulators that run on this Mac, also the ones adb does not see. */
export async function runningEmulators(execFile: ExecFileFn): Promise<{ pid: string; avd: string }[]> {
  const { stdout } = await execFile("/bin/ps", ["-axo", "pid=,args="], { timeout: 5000, maxBuffer: 16 * 1024 * 1024 });
  return [...stdout.matchAll(EMULATOR)].flatMap(([, pid, avd]) => (pid && avd ? [{ pid, avd }] : []));
}

/** Ends the emulator itself. Without force it closes in its own time and saves its state. */
export async function endEmulator(execFile: ExecFileFn, avd: string, force: boolean): Promise<void> {
  const found = (await runningEmulators(execFile)).filter((emulator) => emulator.avd === avd);
  await Promise.all(found.map(({ pid }) => execFile("/bin/kill", [force ? "-KILL" : "-TERM", pid], { timeout: 5000 })));
}
