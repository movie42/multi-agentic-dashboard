import type { PanelSize, SimulatorPress, SimulatorScroll, SimulatorTouch } from "@/common/simulator/types";

/** The version the messages below and the stream are of; its server refuses any other. */
export const SCRCPY_VERSION = "5.0.1";

/** Makes the video start over with a whole picture. */
export const RESET_VIDEO = Buffer.of(17);

const TOUCH = 2;
const SCROLL = 3;
const KEY = 0;
const FINGER = BigInt(-2);
const TOUCH_ACTIONS = { begin: 0, end: 1, move: 2 } as const;
/** How far one step of a wheel scrolls on Android, in dp, and the most steps a message holds. */
const SCROLL_STEP_DP = 64;
const SCROLL_STEPS = 16;
const DP_DENSITY = 160;

const NAMED_KEYS = { home: 3, back: 4, app_switcher: 187 } as const;
/** The body's buttons by their HID page and usage, as the iOS ones are named. */
const BODY_KEYS: Readonly<Record<string, number>> = { "12 233": 24, "12 234": 25, "12 48": 26 };
const WAKE_KEY = 224;

function writePlace(message: Buffer, at: number, place: { x: number; y: number }, size: PanelSize): void {
  message.writeInt32BE(Math.min(size.width - 1, Math.round(place.x * size.width)), at);
  message.writeInt32BE(Math.min(size.height - 1, Math.round(place.y * size.height)), at + 4);
  message.writeUInt16BE(size.width, at + 8);
  message.writeUInt16BE(size.height, at + 10);
}

export function touchMessage(touch: SimulatorTouch, size: PanelSize): Buffer {
  const message = Buffer.alloc(32);
  message[0] = TOUCH;
  message[1] = TOUCH_ACTIONS[touch.type];
  message.writeBigInt64BE(FINGER, 2);
  writePlace(message, 10, touch, size);
  message.writeUInt16BE(touch.type === "end" ? 0 : 0xffff, 22);
  return message;
}

export function scrollMessage(scroll: SimulatorScroll, size: PanelSize, density: number): Buffer {
  const step = (SCROLL_STEP_DP * density) / DP_DENSITY;
  const fixed = (pixels: number) => Math.round(Math.max(-1, Math.min(1, pixels / step / SCROLL_STEPS)) * 0x7fff);
  const message = Buffer.alloc(21);
  message[0] = SCROLL;
  writePlace(message, 1, scroll, size);
  message.writeInt16BE(fixed(scroll.dx * size.width), 13);
  message.writeInt16BE(fixed(-scroll.dy * size.height), 15);
  return message;
}

/** A key going down and up again. */
function keyMessage(code: number): Buffer {
  const message = Buffer.alloc(28);
  [0, 1].forEach((action) => {
    message[action * 14] = KEY;
    message[action * 14 + 1] = action;
    message.writeInt32BE(code, action * 14 + 2);
  });
  return message;
}

const SET_CLIPBOARD = 9;
/** Puts the text on the device's clipboard and pastes it into the field that has the cursor. */
export function pasteMessage(text: string): Buffer {
  const bytes = Buffer.from(text, "utf8");
  const head = Buffer.alloc(14);
  head[0] = SET_CLIPBOARD;
  // Bytes 1 to 8 number the message for an answer, and 0 asks for none.
  head[9] = 1;
  head.writeUInt32BE(bytes.length, 10);
  return Buffer.concat([head, bytes]);
}

export const WAKE_UP = keyMessage(WAKE_KEY);

export function pressMessage(press: SimulatorPress): Buffer {
  const code = "key" in press ? NAMED_KEYS[press.key] : BODY_KEYS[`${press.page} ${press.usage}`];
  if (code === undefined) throw new Error("안드로이드에 없는 버튼이에요");
  return keyMessage(code);
}
