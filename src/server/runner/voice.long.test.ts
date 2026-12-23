import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DICTATION_HANDLE } from "@/common/runner/types";
import { FakeClaude } from "./fakeClaude.fixture";
import { createVoice, type VoiceMode, type VoiceOptions } from "./voice";

const HANDLE = "session";

function setup(options: ConstructorParameters<typeof FakeClaude>[0] = {}, handle = HANDLE, voiceOptions: VoiceOptions = {}) {
  const claude = new FakeClaude(options);
  const mode: VoiceMode = options.mode ?? "tap";
  const voice = createVoice(claude.terminal, { mode: async () => mode, ...voiceOptions });
  const listen = async (ms: number) => {
    for (const _ of Array.from({ length: Math.ceil(ms / 400) })) {
      await vi.advanceTimersByTimeAsync(400);
      await voice.read(handle);
    }
  };
  const settle = async <T,>(work: Promise<T>): Promise<T> => {
    const settled = work.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    );
    await vi.advanceTimersByTimeAsync(15_000);
    const result = await settled;
    if ("error" in result) throw result.error;
    return result.value;
  };
  const start = async () => {
    const started = voice.toggle(handle);
    await vi.advanceTimersByTimeAsync(500);
    return started;
  };
  return { claude, voice, listen, start, stop: () => settle(voice.toggle(handle, "stop")), settle };
}

const sentence = (index: number) => `${index}번째 문장을 이어서 말하고 있어요`;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe.each(["tap", "hold"] as const)("speaking for a long time in %s mode", (mode) => {
  it("keeps every word after the prompt box scrolls", async () => {
    const { claude, voice, listen, start, stop } = setup({ mode, cols: 60 });
    await start();
    const said = Array.from({ length: 60 }, (_, index) => sentence(index));
    for (const text of said) {
      claude.say(text);
      await listen(1200);
    }
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: true, transcript: said.join(" ") });
    await expect(stop()).resolves.toEqual({ recording: false, transcript: said.join(" ") });
    expect(claude.prompt).toBe("");
  });

  it.each([
    { how: "by renewing in a pause", renewAfterMs: 40_000 },
    { how: "after Claude Code stops at it", renewAfterMs: 600_000 },
  ])("goes on past Claude Code's own time limit $how", async ({ renewAfterMs }) => {
    const { claude, voice, listen, start, stop } = setup({ mode, limitMs: 60_000 }, HANDLE, { renewAfterMs });
    await start();
    const said = Array.from({ length: 30 }, (_, index) => sentence(index));
    for (const text of said) {
      while (!claude.recording) await listen(400);
      claude.say(text);
      await listen(5000);
    }
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: true });
    await expect(stop()).resolves.toEqual({ recording: false, transcript: said.join(" ") });
    expect(claude.starts).toBeGreaterThan(2);
  });

  it("keeps the microphone off for under a second when it renews a recording", async () => {
    const { claude, voice, start } = setup({ mode }, HANDLE, { renewAfterMs: 20_000 });
    await start();
    claude.say("쉬기 전 말");
    const heard: boolean[] = [];
    for (const step of Array.from({ length: 600 }, (_, index) => index)) {
      await vi.advanceTimersByTimeAsync(50);
      if (step % 8 === 0) await voice.read(HANDLE);
      heard.push(claude.recording);
    }
    expect(claude.starts).toBe(2);
    expect(heard.filter((on) => !on).length * 50).toBeLessThan(1000);
  });

  it("turns the microphone off when the screen stops checking in and keeps the words for it", async () => {
    const { claude, voice, listen, start } = setup({ mode });
    await start();
    claude.say("화면을 떠나기 전 말");
    await listen(800);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(claude.recording).toBe(false);
    const typed = claude.typed.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claude.typed.length).toBe(typed);
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: false, transcript: "화면을 떠나기 전 말" });
  });

  it("gives up after a few failed restarts, keeps the words and says so", async () => {
    const { claude, voice, listen, start } = setup({ mode });
    await start();
    claude.say("끊기기 전 말");
    await listen(800);
    claude.broken = true;
    claude.end("dictation stopped: lost the connection");
    await listen(60_000);
    const typed = claude.typed.length;
    const ended = await voice.read(HANDLE);
    expect(ended).toMatchObject({ recording: false, transcript: "끊기기 전 말" });
    expect(ended.notice).toBeTruthy();
    await listen(60_000);
    expect(claude.typed.length).toBe(typed);
    expect(claude.prompt).toBe("");
  });

  it("returns what was said when the terminal goes away", async () => {
    const { claude, voice, listen, start } = setup({ mode });
    await start();
    claude.say("사라지기 전 말");
    await listen(800);
    claude.offline = true;
    await listen(20_000);
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: false, transcript: "사라지기 전 말" });
  });
});

describe("Claude Code ending a tap recording by itself", () => {
  it("restarts after a minute of silence and joins what is said next", async () => {
    const { claude, listen, start, stop } = setup();
    await start();
    claude.say("앞부분이에요");
    await listen(70_000);
    expect(claude.recording).toBe(true);
    claude.say("뒷부분이에요");
    await listen(800);
    await expect(stop()).resolves.toEqual({ recording: false, transcript: "앞부분이에요 뒷부분이에요" });
    expect(claude.starts).toBe(2);
  });

  it("goes on through silence longer than the restart allowance", async () => {
    const { claude, listen, start, stop } = setup({ silenceMs: 25_000 });
    await start();
    await listen(150_000);
    claude.say("이제 말해요");
    await listen(800);
    await expect(stop()).resolves.toEqual({ recording: false, transcript: "이제 말해요" });
  });

  it("recovers from one lost connection", async () => {
    const { claude, listen, start, stop } = setup();
    await start();
    claude.say("하나");
    await listen(800);
    claude.end("dictation stopped: lost the connection");
    await listen(6000);
    claude.say("둘");
    await listen(800);
    await expect(stop()).resolves.toEqual({ recording: false, transcript: "하나 둘" });
  });

  it("returns the words when the person stops right after Claude Code did", async () => {
    const { claude, listen, start, stop } = setup();
    await start();
    claude.say("멈추기 직전 말");
    await listen(800);
    claude.end("dictation stopped after 1m with no new words");
    await expect(stop()).resolves.toEqual({ recording: false, transcript: "멈추기 직전 말" });
    expect(claude.prompt).toBe("");
    expect(claude.escapes).toBe(0);
  });

  it("does not type into a dialog that took the prompt's place", async () => {
    const { claude, voice, listen, start } = setup();
    await start();
    claude.say("대화상자 전 말");
    await listen(800);
    const typed = claude.typed.length;
    claude.end("");
    claude.dialog = true;
    await listen(20_000);
    expect(claude.typed.length).toBe(typed);
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: false, transcript: "대화상자 전 말" });
  });

  it("does not restart when the person edited the prompt in the terminal", async () => {
    const { claude, voice, listen, start } = setup();
    await start();
    claude.say("고치던 말");
    await listen(800);
    claude.end("dictation stopped: the prompt changed");
    await listen(5000);
    expect(claude.starts).toBe(1);
    expect(claude.prompt).toBe("고치던 말");
    await expect(voice.read(HANDLE)).resolves.toMatchObject({ recording: false, transcript: "고치던 말" });
  });
});

describe("the prompt box", () => {
  it("keeps every word when the terminal is resized while speaking", async () => {
    const { claude, listen, start, stop } = setup({ cols: 80 });
    await start();
    const said = Array.from({ length: 80 }, (_, index) => sentence(index));
    for (const [index, text] of said.entries()) {
      if (index === 40) claude.cols = 57;
      if (index === 60) claude.cols = 110;
      claude.say(text);
      await listen(800);
    }
    await expect(stop()).resolves.toEqual({ recording: false, transcript: said.join(" ") });
  });

  it("clears words left in the hidden dictation session before starting", async () => {
    const { claude, start, stop, listen } = setup({}, DICTATION_HANDLE);
    claude.prompt = Array.from({ length: 80 }, (_, index) => sentence(index)).join(" ");
    await expect(start()).resolves.toEqual({ recording: true });
    claude.say("새 말");
    await listen(800);
    await expect(stop()).resolves.toEqual({ recording: false, transcript: "새 말" });
  });
});
