import { describe, expect, it } from "vitest";
import { bufferReducer, initialBuffer, type Buffer } from "./buffer";

const opened = (): Buffer => bufferReducer(initialBuffer, { type: "loaded", content: "a\n", mtimeMs: 1 });

describe("bufferReducer", () => {
  it("shows the disk content on first load and is clean", () => {
    const buffer = opened();
    expect(buffer).toMatchObject({ baseline: { content: "a\n", mtimeMs: 1 }, text: "a\n", dirty: false, replace: 1 });
  });

  it("turns dirty on an edit and clean again when the edit is undone", () => {
    const edited = bufferReducer(opened(), { type: "edited", text: "b\n" });
    expect(edited.dirty).toBe(true);
    expect(bufferReducer(edited, { type: "edited", text: "a\n" }).dirty).toBe(false);
  });

  it("takes an agent's change straight into a clean buffer", () => {
    const next = bufferReducer(opened(), { type: "loaded", content: "agent\n", mtimeMs: 2 });
    expect(next).toMatchObject({ text: "agent\n", baseline: { mtimeMs: 2 }, dirty: false, replace: 2, external: null });
  });

  it("keeps the person's edits and holds an agent's change aside while dirty", () => {
    const edited = bufferReducer(opened(), { type: "edited", text: "mine\n" });
    const next = bufferReducer(edited, { type: "loaded", content: "agent\n", mtimeMs: 2 });
    expect(next).toMatchObject({ text: "mine\n", dirty: true, external: { content: "agent\n", mtimeMs: 2 } });
  });

  it("becomes clean at the saved content and mtime after a save", () => {
    const edited = bufferReducer(opened(), { type: "edited", text: "mine\n" });
    const saved = bufferReducer(edited, { type: "saved", content: "mine\n", mtimeMs: 3 });
    expect(saved).toMatchObject({ baseline: { content: "mine\n", mtimeMs: 3 }, dirty: false, conflict: false });
    // The poll that follows a save reports the same mtime and must not replace the text again.
    expect(bufferReducer(saved, { type: "loaded", content: "mine\n", mtimeMs: 3 }).replace).toBe(saved.replace);
  });

  it("asks before overwriting when the save was refused as a conflict", () => {
    const edited = bufferReducer(opened(), { type: "edited", text: "mine\n" });
    expect(bufferReducer(edited, { type: "conflict" })).toMatchObject({ conflict: true, dirty: true, text: "mine\n" });
  });

  it("throws the edits away and shows the disk when the person picks the disk version", () => {
    const edited = bufferReducer(opened(), { type: "edited", text: "mine\n" });
    const held = bufferReducer(edited, { type: "loaded", content: "agent\n", mtimeMs: 2 });
    const next = bufferReducer(held, { type: "take-disk" });
    expect(next).toMatchObject({ text: "agent\n", dirty: false, external: null, conflict: false, baseline: { mtimeMs: 2 } });
    expect(next.replace).toBe(held.replace + 1);
  });
});
