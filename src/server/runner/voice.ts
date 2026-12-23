import { DICTATION_HANDLE } from "@/common/runner/types";
import { hear, heardText, readPrompt, readPromptBox, type HeardText } from "./promptBox";

export interface VoiceTerminal {
  screen(handle: string): Promise<string[]>;
  type(handle: string, text: string): Promise<void>;
}

export type VoiceMode = "hold" | "tap";
export type VoiceIntent = "toggle" | "stop";
export type VoiceToggleResult = { recording: true } | { recording: false; transcript: string };
export interface VoiceReadResult {
  recording: boolean;
  transcript: string;
  notice?: string;
}

export interface VoiceOptions {
  mode?: () => Promise<VoiceMode>;
  startTimeoutMs?: number;
  settleMs?: number;
  stopTimeoutMs?: number;
  pollMs?: number;
  watchMs?: number;
  repeatMs?: number;
  idleReleaseMs?: number;
  renewAfterMs?: number;
  renewPauseMs?: number;
  restartDelaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const VOICE_KEY = " ";
const BACKSPACE = "\x7f";
const ESCAPE = "\x1b";
const RECORDING_MARKS = ["⏺ REC", "listening…", "listening..."];
const TRANSCRIBING_MARK = "transcribing";
const CLEAR_SLACK = 4;
const CLEAR_READS = 40;
const CLEAR_RETRY_READS = 10;
const GONE_READS = 2;
const RESTART_SETTLE_READS = 2;
const MAX_FAILED_READS = 10;
const HEALTHY_RECORDING_MS = 20_000;
const ENDED_BY_PERSON = /dictation stopped: the /;
const ENDED_BY_CLAUDE = /dictation stopped|Voice (?:connection failed|stream error|input is failing)/;

export const VOICE_DRAFT_ERROR = "터미널 입력창에 쓰던 글이 있어서 음성을 켤 수 없어요. 입력창을 비우고 다시 눌러 주세요.";
export const VOICE_OFF_ERROR = "이 세션은 음성 모드가 꺼져 있어요. 터미널에서 /voice로 켠 뒤 다시 눌러 주세요.";
export const VOICE_FAILED_NOTICE = "음성 입력이 끊겨서 멈췄어요. 그때까지 받아쓴 글은 입력창에 넣었어요.";
export const VOICE_IDLE_NOTICE = "화면이 응답하지 않아 음성 입력을 멈췄어요. 그때까지 받아쓴 글은 입력창에 넣었어요.";

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const statusShows = (lines: string[], marks: string[]) => {
  const status = readPromptBox(lines)?.status ?? "";
  return marks.some((mark) => status.includes(mark));
};

export function isRecording(lines: string[]): boolean {
  return statusShows(lines, RECORDING_MARKS);
}

type EndReason = "stopped" | "idle" | "interrupted" | "failed";

interface Take {
  handle: string;
  mode: VoiceMode;
  committed: string;
  heard: HeardText | null;
  key: ReturnType<typeof setInterval> | null;
  startedAt: number;
  changedAt: number;
  lastSeen: number;
  goneReads: number;
  failedReads: number;
  failures: number;
  stopRequested: boolean;
  ended: EndReason | null;
  done: Promise<void>;
}

const joinSpeech = (before: string, after: string) => [before, after].filter(Boolean).join(" ");
const transcriptOf = (take: Take) => joinSpeech(take.committed, heardText(take.heard));

function noticeOf(reason: EndReason): string | undefined {
  if (reason === "failed") return VOICE_FAILED_NOTICE;
  return reason === "idle" ? VOICE_IDLE_NOTICE : undefined;
}

export function createVoice(terminal: VoiceTerminal, options: VoiceOptions = {}) {
  const {
    mode = async () => "hold" as const,
    startTimeoutMs = 2000,
    settleMs = 1000,
    stopTimeoutMs = 10_000,
    pollMs = 150,
    watchMs = 300,
    repeatMs = 40,
    idleReleaseMs = 3000,
    renewAfterMs = 480_000,
    renewPauseMs = 1500,
    restartDelaysMs = [0, 2000, 5000, 10_000],
    sleep = defaultSleep,
    now = Date.now,
  } = options;
  const takes = new Map<string, Take>();
  const settleReads = Math.max(1, Math.ceil(settleMs / pollMs));
  const maxReads = Math.max(1, Math.ceil(stopTimeoutMs / pollMs));

  const createTake = (handle: string, voiceMode: VoiceMode): Take => ({
    handle,
    mode: voiceMode,
    committed: "",
    heard: null,
    key: null,
    startedAt: now(),
    changedAt: now(),
    lastSeen: now(),
    goneReads: 0,
    failedReads: 0,
    failures: 0,
    stopRequested: false,
    ended: null,
    done: Promise.resolve(),
  });

  const release = (take: Take) => {
    if (take.key) clearInterval(take.key);
    take.key = null;
  };

  const press = (take: Take) => {
    const keys = { sent: 0 };
    release(take);
    take.key = setInterval(() => {
      if (now() - take.lastSeen > idleReleaseMs) {
        console.warn("[voice] releasing an unattended hold", take.handle);
        release(take);
        return;
      }
      keys.sent += 1;
      terminal.type(take.handle, VOICE_KEY).catch((error: unknown) => {
        console.warn("[voice] key repeat failed", error);
        release(take);
      });
    }, repeatMs);
    return keys;
  };

  const observe = (take: Take, lines: string[]) => {
    const box = readPromptBox(lines);
    if (!box?.framed) return;
    const before = heardText(take.heard);
    if (before && !box.text && !isRecording(lines)) return;
    take.heard = hear(take.heard, box);
    if (heardText(take.heard) !== before) take.changedAt = now();
  };

  const commit = (take: Take) => {
    take.committed = transcriptOf(take);
    take.heard = null;
  };

  const waitForRecording = async (handle: string): Promise<boolean> => {
    const poll = async (left: number): Promise<boolean> => {
      if (isRecording(await terminal.screen(handle))) return true;
      if (left <= 1) return false;
      await sleep(pollMs);
      return poll(left - 1);
    };
    return poll(Math.floor(startTimeoutMs / pollMs) + 1);
  };

  const begin = async (take: Take): Promise<boolean> => {
    const keys = take.mode === "hold" ? press(take) : { sent: 1 };
    if (take.mode === "tap") await terminal.type(take.handle, VOICE_KEY);
    const recording = await waitForRecording(take.handle).catch((error: unknown) => {
      release(take);
      throw error;
    });
    if (recording) {
      take.startedAt = now();
      take.changedAt = now();
      take.goneReads = 0;
      return true;
    }
    release(take);
    if (keys.sent > 0) await terminal.type(take.handle, BACKSPACE.repeat(keys.sent));
    return false;
  };

  const settle = async (take: Take, steadyReads: number): Promise<{ recording: boolean }> => {
    const poll = async (last: string | null, steady: number, reads: number): Promise<{ recording: boolean }> => {
      await sleep(pollMs);
      const lines = await terminal.screen(take.handle);
      observe(take, lines);
      const current = heardText(take.heard);
      const recording = isRecording(lines);
      const busy = statusShows(lines, [TRANSCRIBING_MARK]) || (take.mode === "hold" && recording);
      const nextSteady = !busy && current === last ? steady + 1 : 0;
      if (nextSteady >= steadyReads || reads + 1 >= maxReads) return { recording };
      return poll(current, nextSteady, reads + 1);
    };
    return poll(null, 0, 0);
  };

  const finish = async (take: Take, steadyReads = settleReads): Promise<void> => {
    release(take);
    const { recording } = await settle(take, steadyReads);
    const spoken = heardText(take.heard);
    commit(take);
    if (recording && take.mode === "tap") await terminal.type(take.handle, ESCAPE);
    else if (spoken) await terminal.type(take.handle, BACKSPACE.repeat(Array.from(spoken).length + CLEAR_SLACK));
  };

  const wipe = async (handle: string, retryFrom: number): Promise<"empty" | "full" | "covered"> => {
    const poll = async (reads: number): Promise<"empty" | "full" | "covered"> => {
      const box = readPromptBox(await terminal.screen(handle));
      if (!box?.framed) return "covered";
      if (!box.text) return "empty";
      if (reads >= CLEAR_READS) return "full";
      if (reads % CLEAR_RETRY_READS === retryFrom) await terminal.type(handle, BACKSPACE.repeat((box.hidden + box.rows.length) * box.cols));
      await sleep(pollMs);
      return poll(reads + 1);
    };
    return poll(0);
  };

  const leaving = (take: Take): EndReason | null => {
    if (take.stopRequested) return "stopped";
    return now() - take.lastSeen > idleReleaseMs ? "idle" : null;
  };

  const pause = async (take: Take, ms: number): Promise<EndReason | null> => {
    const until = now() + ms;
    while (now() < until && !leaving(take)) await sleep(pollMs);
    return leaving(take);
  };

  const restart = async (take: Take): Promise<EndReason | null> => {
    while (take.failures < restartDelaysMs.length) {
      const left = await pause(take, restartDelaysMs[take.failures] ?? 0);
      if (left) return left;
      const prompt = await wipe(take.handle, CLEAR_RETRY_READS - 1);
      if (prompt === "covered") return "interrupted";
      if (prompt === "empty" && (await begin(take))) return null;
      take.failures += 1;
    }
    return "failed";
  };

  const endedByPerson = (take: Take, lines: string[]): boolean => {
    const box = readPromptBox(lines);
    if (!box?.framed) return true;
    const around = `${box.status}\n${box.footer}`;
    if (ENDED_BY_PERSON.test(around)) return true;
    return take.handle !== DICTATION_HANDLE && !box.text && !ENDED_BY_CLAUDE.test(around);
  };

  const readScreen = async (take: Take): Promise<string[] | null> => {
    try {
      const lines = await terminal.screen(take.handle);
      take.failedReads = 0;
      return lines;
    } catch (error) {
      take.failedReads += 1;
      if (take.failedReads >= MAX_FAILED_READS) throw error;
      return null;
    }
  };

  const follow = async (take: Take): Promise<EndReason> => {
    while (true) {
      const left = leaving(take);
      if (left) {
        await finish(take);
        return left;
      }
      await sleep(watchMs);
      if (leaving(take)) continue;
      const lines = await readScreen(take);
      if (!lines) continue;
      if (isRecording(lines)) {
        take.goneReads = 0;
        observe(take, lines);
        if (now() - take.startedAt < renewAfterMs || now() - take.changedAt < renewPauseMs) continue;
        console.log("[voice] renewing a long recording", take.handle);
      } else {
        take.goneReads += 1;
        if (take.goneReads < GONE_READS) continue;
        observe(take, lines);
        if (endedByPerson(take, lines)) {
          release(take);
          commit(take);
          return "interrupted";
        }
        console.warn("[voice] Claude Code ended the recording", take.handle, readPromptBox(lines)?.footer.trim());
      }
      const healthy = now() - take.startedAt >= HEALTHY_RECORDING_MS || heardText(take.heard) !== "";
      await finish(take, RESTART_SETTLE_READS);
      take.failures = healthy ? 0 : take.failures + 1;
      const ended = await restart(take);
      if (ended) return ended;
    }
  };

  const run = async (take: Take): Promise<void> => {
    try {
      take.ended = await follow(take);
    } catch (error) {
      console.warn("[voice] recording ended with an error", take.handle, error);
      take.ended = "failed";
    }
    release(take);
    commit(take);
  };

  const stop = async (take: Take): Promise<VoiceToggleResult> => {
    take.stopRequested = true;
    await take.done;
    if (takes.get(take.handle) === take) takes.delete(take.handle);
    return { recording: false, transcript: transcriptOf(take) };
  };

  return {
    async toggle(handle: string, intent: VoiceIntent = "toggle"): Promise<VoiceToggleResult> {
      const current = takes.get(handle);
      if (current && (intent === "stop" || !current.ended)) return stop(current);
      takes.delete(handle);
      const before = await terminal.screen(handle);
      const recording = isRecording(before);
      if (!recording && intent === "stop") return { recording: false, transcript: "" };
      const take = createTake(handle, await mode());
      if (recording) {
        observe(take, before);
        take.stopRequested = true;
        take.done = run(take);
        return stop(take);
      }
      if (handle === DICTATION_HANDLE && readPrompt(before)) await wipe(handle, 0);
      if (!(await begin(take))) throw new Error(readPrompt(before) ? VOICE_DRAFT_ERROR : VOICE_OFF_ERROR);
      take.lastSeen = now();
      takes.set(handle, take);
      take.done = run(take);
      return { recording: true };
    },
    async read(handle: string): Promise<VoiceReadResult> {
      const take = takes.get(handle);
      if (take) {
        take.lastSeen = now();
        const notice = take.ended ? noticeOf(take.ended) : undefined;
        return { recording: !take.ended, transcript: transcriptOf(take), ...(notice ? { notice } : {}) };
      }
      const lines = await terminal.screen(handle);
      const recording = isRecording(lines);
      return { recording, transcript: recording ? readPrompt(lines) : "" };
    },
  };
}

export function withDictation<T extends { toggle(handle: string, intent?: VoiceIntent): Promise<VoiceToggleResult> }>(voice: T, ensure: () => Promise<void>): T {
  return {
    ...voice,
    async toggle(handle: string, intent: VoiceIntent = "toggle") {
      if (handle === DICTATION_HANDLE && intent === "toggle") await ensure();
      return voice.toggle(handle, intent);
    },
  };
}
