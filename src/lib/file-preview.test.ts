import { describe, it, expect } from "vitest";
import {
  extensionOf,
  storedExtension,
  previewKindFor,
  isSolidWorks,
  isUnreadableDrawing,
  opensIn3d,
  occtFormat,
  isPicture,
  thumbnailSourceFor,
} from "./file-preview";

describe("previewKindFor", () => {
  it.each([
    ["pdf", "pdf"],
    ["png", "image"],
    ["JPG", "image"],
    ["svg", "image"],
    ["csv", "text"],
    ["md", "text"],
    ["step", "cad"],
    ["igs", "cad"],
    ["stl", "cad"],
  ])("draws .%s as %s", (ext, kind) => {
    expect(previewKindFor(ext)).toBe(kind);
  });

  it("draws nothing for files the browser cannot read", () => {
    for (const ext of ["sldprt", "slddrw", "dwg", "dxf", "docx", "zip", ""]) {
      expect(previewKindFor(ext)).toBeNull();
    }
  });
});

describe("the SOLIDWORKS rule", () => {
  it("knows native SOLIDWORKS files, in any case", () => {
    expect(isSolidWorks("sldprt")).toBe(true);
    expect(isSolidWorks("SLDASM")).toBe(true);
    expect(isSolidWorks("slddrw")).toBe(true);
    expect(isSolidWorks("step")).toBe(false);
  });

  it("never sends one to the 3D viewer", () => {
    expect(opensIn3d("sldprt")).toBe(false);
    expect(opensIn3d("step")).toBe(true);
  });

  it("takes its thumbnail from the file itself", () => {
    expect(thumbnailSourceFor("sldprt")).toBe("solidworks");
  });
});

describe("thumbnailSourceFor", () => {
  it("makes thumbnails from images and PDFs, but never rasterises an SVG", () => {
    expect(thumbnailSourceFor("png")).toBe("image");
    expect(thumbnailSourceFor("bmp")).toBe("image");
    expect(thumbnailSourceFor("pdf")).toBe("pdf");
    expect(thumbnailSourceFor("svg")).toBeNull();
    expect(isPicture("svg")).toBe(true);
  });

  it("has nothing to read in a STEP or a text file", () => {
    expect(thumbnailSourceFor("step")).toBeNull();
    expect(thumbnailSourceFor("txt")).toBeNull();
  });
});

describe("occtFormat", () => {
  it("tells STEP from IGES and leaves the rest to three.js", () => {
    expect(occtFormat("stp")).toBe("step");
    expect(occtFormat("IGES")).toBe("iges");
    expect(occtFormat("stl")).toBeNull();
  });
});

describe("extensions", () => {
  it("reads the last extension of a name, lowercased", () => {
    expect(extensionOf("rev.2.Bracket.SLDPRT")).toBe("sldprt");
    expect(extensionOf("sldprt")).toBe("sldprt");
    expect(extensionOf("")).toBe("");
  });

  it("prefers the stored file type over the name", () => {
    expect(storedExtension({ fileType: "PDF", name: "drawing.slddrw" })).toBe("pdf");
    expect(storedExtension({ fileType: null, name: "Bracket.STEP" })).toBe("step");
  });

  it("names DWG and DXF as drawings it cannot read yet", () => {
    expect(isUnreadableDrawing("DXF")).toBe(true);
    expect(isUnreadableDrawing("pdf")).toBe(false);
  });
});
