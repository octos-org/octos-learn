import { describe, expect, it } from "vitest";
import { dockAnchor } from "./result-dock";

describe("docked cards under a lesson's result", () => {
  const node = (id: string, relation: string, anchor: string) => ({ id, content: {}, placement: { relation, anchor } });
  const board = { nodes: {
    last: node("last", "below", "earlier"),
    result: node("result", "below", "last"),
    beside: node("beside", "right_of", "last"),
  } };

  it("lays practice docked on the last card out under the takeaway written below it", () => {
    expect(dockAnchor(board, ["result"], "last")).toBe("result");
    expect(dockAnchor(board, ["last"], "earlier")).toBe("last");
  });

  it("keeps every other anchor", () => {
    // Not a takeaway, not directly below, or not on the board yet.
    expect(dockAnchor(board, [], "last")).toBe("last");
    expect(dockAnchor(board, ["beside"], "last")).toBe("last");
    expect(dockAnchor(board, ["missing"], "last")).toBe("last");
    expect(dockAnchor(board, ["result"], "earlier")).toBe("earlier");
    expect(dockAnchor(null, ["result"], "last")).toBe("last");
  });
});
