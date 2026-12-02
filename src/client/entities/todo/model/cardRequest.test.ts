import { describe, expect, it } from "vitest";
import { clearTodoCardRequest, peekTodoCardRequest, requestTodoCard } from "./cardRequest";

describe("todo card request", () => {
  it("keeps the requested card until the board clears it", () => {
    requestTodoCard("card-1");
    expect(peekTodoCardRequest()).toBe("card-1");
    expect(peekTodoCardRequest()).toBe("card-1");
    clearTodoCardRequest();
    expect(peekTodoCardRequest()).toBeNull();
  });
});
