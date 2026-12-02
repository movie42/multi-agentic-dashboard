import { describe, expect, it } from "vitest";
import { requestTodoCard, takeTodoCardRequest } from "./cardRequest";

describe("todo card request", () => {
  it("hands the requested card to the board once", () => {
    requestTodoCard("card-1");
    expect(takeTodoCardRequest()).toBe("card-1");
    expect(takeTodoCardRequest()).toBeNull();
  });
});
