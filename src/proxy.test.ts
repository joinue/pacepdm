import { describe, it, expect } from "vitest";
import { config } from "./proxy";

/**
 * Which paths skip the sign-in proxy. Files a viewer fetches must, or a
 * share-link guest gets the login page's HTML instead of the file.
 */
const matched = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);

describe("proxy matcher", () => {
  it("leaves the PDF viewer's worker, fonts and decoders alone", () => {
    expect(matched("/pdfjs/pdf.worker.min.mjs")).toBe(false);
    expect(matched("/pdfjs/standard_fonts/FoxitSans.pfb")).toBe(false);
    expect(matched("/pdfjs/cmaps/UniJIS-UCS2-H.bcmap")).toBe(false);
  });

  it("leaves the 3D engine alone", () => {
    expect(matched("/occt/occt-import-js.wasm")).toBe(false);
  });

  it("still guards the app's pages and routes", () => {
    expect(matched("/vault")).toBe(true);
    expect(matched("/api/files")).toBe(true);
    expect(matched("/share/abc")).toBe(true);
  });
});
