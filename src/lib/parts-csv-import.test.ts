import { describe, it, expect } from "vitest";
import { canonicalPartState } from "./parts-csv-import";

describe("canonicalPartState", () => {
  it("accepts the part states in any capitalisation, trimmed", () => {
    expect(canonicalPartState("released")).toBe("Released");
    expect(canonicalPartState(" OBSOLETE ")).toBe("Obsolete");
    expect(canonicalPartState("wip")).toBe("WIP");
  });

  it("refuses anything else", () => {
    expect(canonicalPartState("Relased")).toBeNull();
    expect(canonicalPartState("In Review")).toBeNull();
    expect(canonicalPartState("Approved")).toBeNull();
  });
});
