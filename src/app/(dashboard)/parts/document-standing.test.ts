import { describe, it, expect } from "vitest";
import { documentStanding } from "./document-standing";
import type { PartDocument } from "./parts-types";

/**
 * The line under each file on a part's sheet. The sheet said "Released ·
 * Revision B" for the part and gave its files a name and a role, so nothing
 * told someone building the part which drawing revision they were opening.
 *
 * R2 and Z are used because they are the letters arithmetic gets wrong: the
 * released letter is the released version's own, never derived.
 */
const doc = (over: Partial<PartDocument>): PartDocument => ({
  id: "f1",
  name: "bracket-drawing.pdf",
  partNumber: null,
  fileType: "pdf",
  revision: "R2",
  lifecycleState: "Released",
  currentVersion: 3,
  releasedVersion: 3,
  releasedRevision: "R2",
  ...over,
});

describe("documentStanding", () => {
  it("reads as released while the newest check-in is the released one", () => {
    expect(documentStanding(doc({}), true)).toEqual({ text: "Rev R2 · Released", warn: false });
  });

  it("says a released version is available behind work in progress", () => {
    expect(
      documentStanding(doc({ revision: "Z", lifecycleState: "WIP", currentVersion: 4 }), true)
    ).toEqual({ text: "Rev Z · WIP — released Rev R2 available", warn: false });
  });

  it("says so when the file was reopened and nothing has been checked in", () => {
    expect(documentStanding(doc({ revision: "Z", lifecycleState: "WIP" }), true)).toEqual({
      text: "Rev R2 · Released, reopened for Rev Z",
      warn: false,
    });
  });

  it("warns that a document was never released when its part is", () => {
    const sketch = doc({ revision: "A", lifecycleState: "WIP", releasedVersion: null });
    expect(documentStanding({ ...sketch, releasedRevision: null }, true)).toEqual({
      text: "Rev A · WIP — never released, though the part is",
      warn: true,
    });
  });

  it("does not warn about an unreleased document on a part that is not released either", () => {
    const sketch = doc({
      revision: "A",
      lifecycleState: "In Review",
      releasedVersion: null,
      releasedRevision: null,
    });
    expect(documentStanding(sketch, false)).toEqual({ text: "Rev A · In Review", warn: false });
  });

  it("warns off an obsolete document", () => {
    expect(documentStanding(doc({ lifecycleState: "Obsolete" }), true)).toEqual({
      text: "Rev R2 · Obsolete — do not build from this",
      warn: true,
    });
  });
});
