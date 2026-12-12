import { EditorSelection, EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { lineSelectionOf } from "./lineSelection";

const doc = "one\ntwo\nthree\nfour\n";
const at = (anchor: number, head: number) => EditorState.create({ doc, selection: EditorSelection.single(anchor, head) });

describe("lineSelectionOf", () => {
  it("is null for a bare cursor", () => {
    expect(lineSelectionOf(at(5, 5))).toBeNull();
  });

  it("covers every line the selection touches, with their whole text", () => {
    expect(lineSelectionOf(at(5, 10))).toEqual({ startLine: 2, endLine: 3, text: "two\nthree" });
  });

  it("leaves out the line a selection ends at the very start of", () => {
    expect(lineSelectionOf(at(4, 14))).toEqual({ startLine: 2, endLine: 3, text: "two\nthree" });
  });

  it("reads a backwards drag the same way", () => {
    expect(lineSelectionOf(at(10, 5))).toEqual({ startLine: 2, endLine: 3, text: "two\nthree" });
  });
});
