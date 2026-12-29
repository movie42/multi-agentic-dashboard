import { describe, expect, it } from "vitest";
import { fakeExecFile } from "@/server/shared/fakes";
import { endEmulator, runningEmulators } from "./emulatorProcesses";

const QEMU = "/Users/me/Library/Android/sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64";
const PROCESSES = [
  `  501 ${QEMU}-headless -avd Galaxy_Fold -no-window`,
  `  502 ${QEMU} -netdelay none -avd Galaxy_Fold_2 -qt-hide-window`,
  `  503 ${QEMU} @Old.Phone`,
  `  504 /bin/zsh -c pgrep -f ${QEMU}-headless -avd Galaxy_Fold`,
  "  505 /usr/bin/vim notes -avd Galaxy_Fold",
].join("\n");

function setup() {
  const kills: string[][] = [];
  const execFile = fakeExecFile(({ file, args }) => {
    if (file === "/bin/ps") return PROCESSES;
    kills.push([file, ...args]);
    return "";
  });
  return { execFile, kills };
}

describe("the emulators' processes", () => {
  it("are found however the emulator was started, and nothing else is taken for one", async () => {
    expect(await runningEmulators(setup().execFile)).toEqual([
      { pid: "501", avd: "Galaxy_Fold" },
      { pid: "502", avd: "Galaxy_Fold_2" },
      { pid: "503", avd: "Old.Phone" },
    ]);
  });

  it("end one by one: only the one asked for, and by force only when told to", async () => {
    const { execFile, kills } = setup();
    await endEmulator(execFile, "Galaxy_Fold", false);
    await endEmulator(execFile, "Galaxy_Fold", true);
    await endEmulator(execFile, "Not_Running", true);
    expect(kills).toEqual([
      ["/bin/kill", "-TERM", "501"],
      ["/bin/kill", "-KILL", "501"],
    ]);
  });
});
