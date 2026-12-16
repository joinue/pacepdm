import { describe, it, expect } from "vitest";
import {
  folderSummary,
  formatFileSize,
  shortFolderPath,
  needsNeutralExport,
  isNeutralCadFile,
} from "./vault-types";

/**
 * `needsNeutralExport` decides whether the upload dialog nudges someone to
 * attach a STEP. Getting it wrong in one direction nags on every upload; in
 * the other it silently lets a vault fill with files nobody can look inside.
 */
describe("needsNeutralExport", () => {
  it.each(["bracket.sldprt", "gearbox.sldasm", "layout.slddrw"])(
    "flags %s, which can only ever render as a 2D bitmap",
    (name) => {
      expect(needsNeutralExport(name)).toBe(true);
    }
  );

  it("is case-insensitive, because Windows writes .SLDPRT", () => {
    expect(needsNeutralExport("BRACKET.SLDPRT")).toBe(true);
    expect(needsNeutralExport("Bracket.SldPrt")).toBe(true);
  });

  it.each(["bracket.step", "bracket.stp", "bracket.iges", "model.stl", "model.obj"])(
    "does not flag %s, which the viewer opens directly",
    (name) => {
      expect(needsNeutralExport(name)).toBe(false);
    }
  );

  it.each(["drawing.pdf", "notes.txt", "sheet.csv", "photo.png"])(
    "does not flag %s, which is not CAD at all",
    (name) => {
      expect(needsNeutralExport(name)).toBe(false);
    }
  );

  /** A name containing the string but not as its extension is not a match. */
  it("matches on the extension, not on the name containing it", () => {
    expect(needsNeutralExport("sldprt-notes.txt")).toBe(false);
    expect(needsNeutralExport("about-sldasm.pdf")).toBe(false);
  });

  it("handles a file with no extension", () => {
    expect(needsNeutralExport("README")).toBe(false);
    expect(needsNeutralExport("")).toBe(false);
  });

  it("uses the last extension on a multi-dotted name", () => {
    expect(needsNeutralExport("bracket.rev-b.sldprt")).toBe(true);
    expect(needsNeutralExport("bracket.sldprt.bak")).toBe(false);
  });
});

describe("isNeutralCadFile", () => {
  it.each(["a.step", "a.stp", "a.iges", "a.igs", "a.stl", "a.obj"])("accepts %s", (name) => {
    expect(isNeutralCadFile(name)).toBe(true);
  });

  it("rejects native SolidWorks documents", () => {
    expect(isNeutralCadFile("bracket.sldprt")).toBe(false);
  });

  /** The two sets must not overlap, or a file would be both. */
  it("never agrees with needsNeutralExport", () => {
    for (const name of ["a.sldprt", "a.sldasm", "a.slddrw", "a.step", "a.stl", "a.pdf"]) {
      expect(isNeutralCadFile(name) && needsNeutralExport(name)).toBe(false);
    }
  });
});

describe("formatFileSize", () => {
  it.each([
    [0, "0 B"],
    [512, "512 B"],
    [1023, "1023 B"],
    [1024, "1.0 KB"],
    [1048575, "1024.0 KB"],
    [1048576, "1.0 MB"],
    [5 * 1048576, "5.0 MB"],
  ])("renders %i bytes as %s", (bytes, expected) => {
    expect(formatFileSize(bytes)).toBe(expected);
  });
});

/**
 * The line under a folder's name. It used to read the first level only, so a
 * folder organised into subfolders said "0 files" however much it held.
 */
describe("folderSummary", () => {
  const summary = (files: number, children: number, totalFiles = files, totalChildren = children) =>
    folderSummary({ files, children, totalFiles, totalChildren });

  it("leads with every file beneath the folder, not just the first level", () => {
    expect(summary(0, 2, 12, 3)).toBe("12 files, 2 folders");
  });

  it("counts subfolders at the first level only — what opening it will show", () => {
    expect(summary(3, 1, 3, 5)).toBe("3 files, 1 folder");
  });

  it("never spells out a zero beside something that is not", () => {
    expect(summary(0, 2)).toBe("2 folders");
    expect(summary(4, 0)).toBe("4 files");
  });

  it("says Empty when there is nothing beneath at all", () => {
    expect(summary(0, 0)).toBe("Empty");
  });

  it("pluralises", () => {
    expect(summary(1, 1)).toBe("1 file, 1 folder");
    expect(summary(2, 2)).toBe("2 files, 2 folders");
  });
});

describe("shortFolderPath", () => {
  it("keeps a short path whole", () => {
    expect(shortFolderPath("/Projects/Gearbox", "Gearbox")).toBe("Projects/Gearbox");
  });

  it("keeps the end of a deep path, where the file actually is", () => {
    expect(shortFolderPath("/Programs/FEMTO/Release/Mechanical", "Mechanical")).toBe(
      "…/Release/Mechanical"
    );
  });

  it("falls back to the folder's name when there is no path", () => {
    expect(shortFolderPath("", "Drawings")).toBe("Drawings");
    expect(shortFolderPath(null, "Drawings")).toBe("Drawings");
  });
});
