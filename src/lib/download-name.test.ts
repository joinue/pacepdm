import { describe, it, expect } from "vitest";
import { downloadName } from "./download-name";

/** A downloaded drawing carried no revision in its name. */
describe("downloadName", () => {
  it("puts the revision in a document's name", () => {
    expect(downloadName("bracket-drawing.pdf", "R2")).toBe("bracket-drawing_RevR2.pdf");
    expect(downloadName("bracket.step", "Z")).toBe("bracket_RevZ.step");
  });

  it("keeps a native CAD file's name: assemblies find their parts by it", () => {
    expect(downloadName("Bracket.SLDPRT", "R2")).toBe("Bracket.SLDPRT");
    expect(downloadName("frame.iam", "Z")).toBe("frame.iam");
    expect(downloadName("layout.dwg", "Z")).toBe("layout.dwg");
  });

  it("does not repeat a revision the name already ends with", () => {
    expect(downloadName("bracket-drawing_RevR2.pdf", "R2")).toBe("bracket-drawing_RevR2.pdf");
    expect(downloadName("bracket Rev Z.pdf", "Z")).toBe("bracket Rev Z.pdf");
  });

  it("leaves the name alone with no revision or no extension", () => {
    expect(downloadName("notes.txt", null)).toBe("notes.txt");
    expect(downloadName("README", "R2")).toBe("README");
  });
});
