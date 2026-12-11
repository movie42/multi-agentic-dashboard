/** What the editor tab holds for one file, next to what the disk had when it was last read or saved. */
export interface Buffer {
  /** The disk content and mtime the text was last in step with; null before the first read. */
  baseline: { content: string; mtimeMs: number } | null;
  /** The editor's text. */
  text: string;
  dirty: boolean;
  /** Bumped whenever the editor must take `text` from here instead of from the person's typing. */
  replace: number;
  /** A disk change that arrived while the person had unsaved edits; held until they choose. */
  external: { content: string; mtimeMs: number } | null;
  /** The last save was refused because the disk changed after the file was opened. */
  conflict: boolean;
}

export type BufferEvent =
  | { type: "loaded"; content: string; mtimeMs: number }
  | { type: "edited"; text: string }
  | { type: "saved"; content: string; mtimeMs: number }
  | { type: "conflict" }
  | { type: "take-disk" };

export const initialBuffer: Buffer = { baseline: null, text: "", dirty: false, replace: 0, external: null, conflict: false };

export function bufferReducer(buffer: Buffer, event: BufferEvent): Buffer {
  switch (event.type) {
    case "loaded": {
      if (buffer.baseline?.mtimeMs === event.mtimeMs) return buffer;
      const disk = { content: event.content, mtimeMs: event.mtimeMs };
      if (buffer.dirty) return { ...buffer, external: disk };
      return { ...buffer, baseline: disk, text: event.content, replace: buffer.replace + 1, external: null, conflict: false };
    }
    case "edited":
      return { ...buffer, text: event.text, dirty: event.text !== (buffer.baseline?.content ?? "") };
    case "saved":
      return { ...buffer, baseline: { content: event.content, mtimeMs: event.mtimeMs }, dirty: buffer.text !== event.content, external: null, conflict: false };
    case "conflict":
      return { ...buffer, conflict: true };
    case "take-disk": {
      const disk = buffer.external ?? buffer.baseline;
      if (!disk) return buffer;
      return { ...buffer, baseline: disk, text: disk.content, dirty: false, replace: buffer.replace + 1, external: null, conflict: false };
    }
  }
}
