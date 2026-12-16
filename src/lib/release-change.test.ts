import { describe, it, expect } from "vitest";
import { releaseChangeFromEco, releaseNote, startOf } from "./release-change";

/** The part of an ECO that leaves it with the release: why the change was made. */
describe("releaseChangeFromEco", () => {
  it("carries the title, the reason as a person reads it, and the description", () => {
    expect(
      releaseChangeFromEco({
        title: "Bracket hole 6.5 to 7.0 mm",
        reason: "DEFECT_FIX",
        description: "  The bolt is M7 and would not pass.  ",
      })
    ).toEqual({
      title: "Bracket hole 6.5 to 7.0 mm",
      reason: "DEFECT_FIX",
      reasonLabel: "Defect / Failure Fix",
      description: "The bolt is M7 and would not pass.",
    });
  });

  it("leaves out what the ECO did not give", () => {
    expect(releaseChangeFromEco({ title: "Rename", reason: null, description: "" })).toEqual({
      title: "Rename",
      reason: null,
      reasonLabel: null,
      description: null,
    });
  });

  it("shows a reason it has no label for as stored, not as nothing", () => {
    expect(releaseChangeFromEco({ title: "x", reason: "TOOLING" }).reasonLabel).toBe("TOOLING");
  });
});

describe("releaseNote", () => {
  const change = (reason: string | null, description: string | null) =>
    releaseChangeFromEco({ title: "t", reason, description });

  it("reads as the reason, then the description", () => {
    expect(releaseNote(change("DEFECT_FIX", "The bolt is M7."))).toBe(
      "Defect / Failure Fix: The bolt is M7."
    );
    expect(releaseNote(change("COST_REDUCTION", null))).toBe("Cost Reduction");
    expect(releaseNote(change(null, "The bolt is M7."))).toBe("The bolt is M7.");
  });

  it("is empty when the ECO said neither", () => {
    expect(releaseNote(change(null, null))).toBeNull();
  });
});

describe("startOf", () => {
  it("leaves a short description alone, on one line", () => {
    expect(startOf("The bolt\n is M7.")).toBe("The bolt is M7.");
  });

  it("cuts a long one at a word", () => {
    const cut = startOf("word ".repeat(100), 40);
    expect(cut.length).toBeLessThanOrEqual(41);
    expect(cut.endsWith("word…")).toBe(true);
  });
});
