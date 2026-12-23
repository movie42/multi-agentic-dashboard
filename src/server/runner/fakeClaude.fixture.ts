import type { VoiceMode, VoiceTerminal } from "./voice";

const wide = (char: string) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uff00-\uff60]/.test(char);
const widthOf = (text: string) => Array.from(text).reduce((sum, char) => sum + (wide(char) ? 2 : 1), 0);

function wrap(text: string, width: number): string[] {
  const rows: string[] = [""];
  const last = () => rows[rows.length - 1] ?? "";
  for (const [index, word] of text.split(" ").entries()) {
    const spaced = index === 0 ? word : `${last()} ${word}`;
    if (widthOf(spaced) < width) {
      rows[rows.length - 1] = spaced;
      continue;
    }
    if (index > 0) rows.push("");
    for (const char of word) {
      if (widthOf(last() + char) > width) rows.push("");
      rows[rows.length - 1] = last() + char;
    }
  }
  return rows;
}

interface FakeClaudeOptions {
  mode?: VoiceMode;
  cols?: number;
  boxRows?: number;
  silenceMs?: number;
  limitMs?: number;
}

const HOLD_GAP_MS = 500;
const TRANSCRIBE_MS = 300;

export class FakeClaude {
  prompt = "";
  recording = false;
  transcribing = false;
  notice = "";
  broken = false;
  starts = 0;
  escapes = 0;
  offline = false;
  dialog = false;
  cols: number;
  typed: string[] = [];
  #before = "";
  #startedAt = 0;
  #heardAt = 0;
  #keyAt = 0;
  #wrapped = { text: "", cols: 0, rows: [""] };
  #options: Required<Omit<FakeClaudeOptions, "cols">>;

  constructor(options: FakeClaudeOptions = {}) {
    this.cols = options.cols ?? 120;
    this.#options = { mode: "tap", boxRows: 11, silenceMs: 60_000, limitMs: 600_000, ...options };
  }

  readonly terminal: VoiceTerminal = {
    screen: async () => {
      if (this.offline) throw new Error("offline");
      this.#tick();
      return this.lines();
    },
    type: async (_handle, text) => {
      if (this.offline) throw new Error("offline");
      this.#tick();
      this.typed.push(text);
      this.#type(text);
    },
  };

  say(text: string): void {
    this.#tick();
    if (!this.recording) return;
    this.prompt = this.prompt ? `${this.prompt} ${text}` : text;
    this.#heardAt = Date.now();
  }

  end(notice: string): void {
    this.recording = false;
    this.notice = notice;
  }

  lines(): string[] {
    if (this.dialog) return ["Do you want to proceed?", "❯ 1. Yes", "  2. No"];
    if (this.#wrapped.text !== this.prompt || this.#wrapped.cols !== this.cols) {
      this.#wrapped = { text: this.prompt, cols: this.cols, rows: wrap(this.prompt, this.cols - 4) };
    }
    const { rows } = this.#wrapped;
    const hidden = Math.max(0, rows.length - this.#options.boxRows);
    const shown = rows.slice(hidden).map((row, index) => `${index === 0 && hidden === 0 ? "❯ " : "  "}${row}`);
    const top = hidden > 0 ? `─── ↑ ${hidden} more ` : "";
    const status = this.recording ? (this.#options.mode === "tap" ? "  ⏺ REC · tap to send" : "    listening…") : this.transcribing ? "    transcribing…" : "";
    return [
      "❯ 앞서 보낸 메시지",
      "",
      status,
      top + "─".repeat(this.cols - top.length),
      ...shown.map((row, index) => (index === shown.length - 1 && this.recording ? `${row}▁` : row)),
      "─".repeat(this.cols),
      `  ${this.notice}`,
    ];
  }

  #start(): void {
    this.notice = "";
    if (this.broken) return;
    this.starts += 1;
    this.recording = true;
    this.#before = this.prompt.trimEnd();
    this.prompt = this.#before;
    this.#startedAt = Date.now();
    this.#heardAt = Date.now();
  }

  #type(text: string): void {
    if (text === "\x1b") {
      this.escapes += 1;
      if (this.recording) this.prompt = this.#before;
      this.recording = false;
      return;
    }
    if (text.startsWith("\x7f")) {
      this.prompt = Array.from(this.prompt).slice(0, -text.length).join("");
      return;
    }
    if (text !== " ") return;
    this.#keyAt = Date.now();
    if (this.recording) {
      if (this.#options.mode === "tap") throw new Error("a second tap sends the prompt");
      return;
    }
    if (this.#options.mode === "tap" && this.prompt) {
      this.prompt += " ";
      return;
    }
    this.#start();
    if (!this.recording) this.prompt += " ";
  }

  #tick(): void {
    if (!this.recording) return;
    const now = Date.now();
    if (now - this.#startedAt >= this.#options.limitMs) return this.end("dictation stopped at its 10m limit");
    if (this.#options.mode === "hold") {
      if (now - this.#keyAt < HOLD_GAP_MS) return;
      this.recording = false;
      this.transcribing = true;
      setTimeout(() => (this.transcribing = false), TRANSCRIBE_MS);
      return;
    }
    if (now - this.#heardAt >= this.#options.silenceMs) this.end("dictation stopped after 1m with no new words");
  }
}
