import { describe, expect, it, vi } from "vitest";
import { androidElements, androidHands, iosElements, iosHands } from "./deviceHands";
import { pasteMessage } from "./scrcpyProtocol";

const answering = (stdout = "") => vi.fn(async (_file: string, _args: string[]) => ({ stdout, stderr: "" }));

describe("iosElements", () => {
  it("places what has a name by its middle on the upright screen", () => {
    const told = {
      screen: { width: 800, height: 400 },
      elements: [
        { id: "a", type: "Button", label: "확인", value: "", enabled: false, frame: { x: 200, y: 100, width: 400, height: 40 } },
        { id: "b", type: "Slider", label: "소리", value: "3", enabled: true, frame: { x: 0, y: 0, width: 80, height: 40 } },
        { id: "c", type: "Group", label: "", value: "", enabled: true, frame: { x: 0, y: 0, width: 80, height: 40 } },
        { id: "d", type: "Button", label: "아래", value: "", enabled: true, frame: { x: 0, y: 900, width: 80, height: 40 } },
      ],
    };
    expect(iosElements(told)).toEqual([
      { kind: "Button", label: "확인", value: "disabled", x: 0.5, y: 0.3 },
      { kind: "Slider", label: "소리", value: "3", x: 0.05, y: 0.05 },
    ]);
  });
});

describe("androidElements", () => {
  it("reads names, states and places, and lists an empty field too", () => {
    const xml = `<?xml version='1.0'?><hierarchy rotation="0"><node text="" class="android.widget.FrameLayout" content-desc="" bounds="[0,0][1000,2000]"><node text="A &amp; &#54620;" class="android.widget.Button" content-desc="" enabled="false" bounds="[0,100][500,300]" /><node text="" class="android.widget.EditText" content-desc="" focused="true" bounds="[0,1000][1000,1200]" /><node text='5 > "3"' hint="검색" class="android.widget.EditText" content-desc="" bounds="[0,1000][1000,1200]" /></node></hierarchy>`;
    expect(androidElements(xml)).toEqual([
      { kind: "Button", label: "A & 한", value: "disabled", x: 0.25, y: 0.1 },
      { kind: "EditText", label: "", value: "focused", x: 0.5, y: 0.55 },
      { kind: "EditText", label: "검색", value: '5 > "3"', x: 0.5, y: 0.55 },
    ]);
  });

  it("places a dialog's buttons on the whole screen, not on the dialog", () => {
    const xml = `cur=1000x2000\n<?xml version='1.0'?><hierarchy rotation="0"><node text="" class="android.widget.FrameLayout" content-desc="" bounds="[100,800][900,1200]"><node text="확인" class="android.widget.Button" content-desc="" bounds="[700,1100][900,1200]" /></node></hierarchy>`;
    expect(androidElements(xml)).toEqual([{ kind: "Button", label: "확인", value: null, x: 0.8, y: 0.575 }]);
  });

  it("says so when the screen could not be read instead of telling nothing is there", () => {
    expect(() => androidElements("cur=1000x2000\n")).toThrow("읽지 못했어요");
  });
});

describe("androidHands", () => {
  const hands = (execFile = answering()) => ({ execFile, hands: androidHands({ execFile, adb: "adb", serialOf: async () => "emulator-5556", paste: async () => undefined }) });

  it("names the emulator in every adb command", async () => {
    const { execFile, hands: android } = hands();
    await Promise.allSettled([android.elements("android:A"), android.key("android:A", "enter"), android.apps("android:A"), android.openLink("android:A", "https://a.b")]);
    expect(execFile.mock.calls.every(([, args]) => args[0] === "-s" && args[1] === "emulator-5556")).toBe(true);
  });

  it("keeps a link one word for the device's shell", async () => {
    const { execFile, hands: android } = hands();
    await android.openLink("android:A", "app://x?a='$(reboot)'&b=1;reboot");
    expect(execFile.mock.calls[0]?.[1].at(-1)).toContain(`-d 'app://x?a='\\''$(reboot)'\\''&b=1;reboot' `);
  });

  it("refuses an app id that is a command, and says when the app is missing", async () => {
    await expect(hands().hands.openApp("android:A", "a; reboot")).rejects.toThrow();
    await expect(hands(answering("** No activities found to run, monkey aborted.")).hands.openApp("android:A", "com.none")).rejects.toThrow("com.none");
  });

  it("does not take an app for open that did not start", async () => {
    await expect(hands(answering("** SYS_KEYS has no physical keys but with factor 2.0%.")).hands.openApp("android:A", "com.shop")).rejects.toThrow("열지 못했어요");
    await expect(hands(answering("Events injected: 1")).hands.openApp("android:A", "com.shop")).resolves.toBeUndefined();
  });

  it("lists the apps a person installed first", async () => {
    const execFile = vi.fn(async (_file: string, args: string[]) => ({ stdout: args.at(-1)?.startsWith("pm") ? "package:com.shop\n" : "2 activities found:\n  com.android.settings/.Settings\n  com.shop/.Main\n", stderr: "" }));
    expect((await hands(execFile).hands.apps("android:A")).map(({ id }) => id)).toEqual(["com.shop", "com.android.settings"]);
  });
});

describe("iosHands", () => {
  const press = vi.fn(async () => undefined);

  it("tells the apps by the name a person sees", async () => {
    const apps = await iosHands(answering(JSON.stringify({ "com.apple.Bridge": { CFBundleDisplayName: "Watch", CFBundleName: "Bridge" }, "com.shop": {} })), press).apps("X");
    expect(apps).toEqual([{ id: "com.apple.Bridge", name: "Watch" }, { id: "com.shop", name: "com.shop" }]);
  });

  it("asks again for the elements when the simulator was not ready", async () => {
    const execFile = answering(JSON.stringify({ screen: { width: 1, height: 1 }, elements: [] }));
    execFile.mockRejectedValueOnce(new Error("ax_unavailable"));
    expect(await iosHands(execFile, press).elements("X")).toEqual([]);
  });

  it("types text that looks like an option as text", async () => {
    const execFile = answering();
    await iosHands(execFile, press).type("X", "--url 한글");
    expect(execFile.mock.calls[0]?.[1].slice(-2)).toEqual(["--", "--url 한글"]);
  });
});

describe("pasteMessage", () => {
  it("counts bytes, not letters", () => {
    const message = pasteMessage("한a");
    expect(message[0]).toBe(9);
    expect(message[9]).toBe(1);
    expect(message.readUInt32BE(10)).toBe(4);
    expect(message.subarray(14).toString("utf8")).toBe("한a");
  });
});
