import { describe, it, expect } from "vitest";
import { collapseSeats } from "./approval-inbox";

const seat = (id: string, requestId: string, stepId: string, status = "PENDING") => ({
  id,
  stepId,
  request: { id: requestId, status },
});

describe("collapseSeats", () => {
  it("keeps one seat per request, the first in the order given", () => {
    const open = collapseSeats(
      [seat("d1", "r1", "s1"), seat("d2", "r1", "s1"), seat("d3", "r2", "s1")],
      new Set()
    );
    expect(open.map((s) => s.id)).toEqual(["d1", "d3"]);
  });

  it("drops a step the caller has already voted on", () => {
    const open = collapseSeats(
      [seat("d1", "r1", "s1"), seat("d2", "r2", "s1")],
      new Set(["r1:s1"])
    );
    expect(open.map((s) => s.id)).toEqual(["d2"]);
  });

  it("keeps a later step of a request whose earlier step the caller decided", () => {
    const open = collapseSeats([seat("d1", "r1", "s2")], new Set(["r1:s1"]));
    expect(open.map((s) => s.id)).toEqual(["d1"]);
  });

  it("drops seats whose request is no longer pending, or missing", () => {
    const open = collapseSeats(
      [seat("d1", "r1", "s1", "APPROVED"), { id: "d2", stepId: "s1", request: null }],
      new Set()
    );
    expect(open).toEqual([]);
  });
});
