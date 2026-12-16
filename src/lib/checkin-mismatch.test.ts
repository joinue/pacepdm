import { describe, it, expect } from "vitest";
import { checkinMismatch } from "./checkin-mismatch";

/** Check-in took any file as the next version, with nothing said. */
describe("checkinMismatch", () => {
  it("says nothing when the names match, whatever the case", () => {
    expect(checkinMismatch("Bracket-Drawing.PDF", "bracket-drawing.pdf")).toBeNull();
  });

  it("flags a different type as probably the wrong file", () => {
    const m = checkinMismatch("bracket-drawing.pdf", "bracket.step");
    expect(m?.kind).toBe("type");
    expect(m?.message).toBe(
      '"bracket.step" is a .step file, and this would become the next version of ' +
        '"bracket-drawing.pdf", a .pdf file. That is usually the wrong file.'
    );
  });

  it("only notes a different name of the same type", () => {
    const m = checkinMismatch("bracket-drawing.pdf", "bracket-drawing (1).pdf");
    expect(m?.kind).toBe("name");
    expect(m?.message).toMatch(/will be stored as the next version of "bracket-drawing.pdf"/);
  });

  it("handles a name with no extension", () => {
    expect(checkinMismatch("README", "notes.txt")?.kind).toBe("type");
    expect(checkinMismatch("README", "readme")).toBeNull();
  });
});
