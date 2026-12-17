import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES } from "./vault-uploads";
import {
  MAX_UPLOAD_SIZE_MB_CEILING,
  parseExtensions,
  uploadLimitProblem,
  uploadLimitsFrom,
} from "./upload-limits";

const MB = 1024 * 1024;

describe("uploadLimitsFrom", () => {
  it("reads no limits from a workspace that set none", () => {
    expect(uploadLimitsFrom({})).toEqual({ maxBytes: null, extensions: null });
    expect(uploadLimitsFrom(null)).toEqual({ maxBytes: null, extensions: null });
    expect(uploadLimitsFrom({ maxUploadSizeMb: null, allowedExtensions: "  " })).toEqual({
      maxBytes: null,
      extensions: null,
    });
  });

  it("ignores a malformed size", () => {
    for (const bad of ["100", 0, -5, Number.NaN]) {
      expect(uploadLimitsFrom({ maxUploadSizeMb: bad }).maxBytes).toBeNull();
    }
  });

  it("reads a size in MB and a list of extensions", () => {
    expect(uploadLimitsFrom({ maxUploadSizeMb: 200, allowedExtensions: ".step, pdf" })).toEqual({
      maxBytes: 200 * MB,
      extensions: [".step", ".pdf"],
    });
  });
});

describe("parseExtensions", () => {
  it("normalises dots, case, wildcards and separators, and drops repeats", () => {
    expect(parseExtensions(".STEP, stp;*.pdf  .step")).toEqual([".step", ".stp", ".pdf"]);
  });
});

describe("uploadLimitProblem", () => {
  const limits = uploadLimitsFrom({ maxUploadSizeMb: 10, allowedExtensions: ".step, .pdf" });

  it("accepts a file inside both limits, whatever the case of its extension", () => {
    expect(uploadLimitProblem(limits, { fileName: "Bracket.STEP", size: 5 * MB })).toBeNull();
  });

  it("refuses another type, naming the ones allowed", () => {
    expect(uploadLimitProblem(limits, { fileName: "bracket.sldprt", size: 1 })).toBe(
      'This workspace accepts only .step, .pdf files, so "bracket.sldprt" cannot be uploaded. An admin can change this in Admin, Settings.'
    );
    expect(uploadLimitProblem(limits, { fileName: "README", size: 1 })).toMatch(/accepts only/);
  });

  it("refuses a file over the size, naming it", () => {
    expect(uploadLimitProblem(limits, { fileName: "big.pdf", size: 11 * MB })).toBe(
      '"big.pdf" is larger than 10 MB, the largest file this workspace accepts. An admin can change this in Admin, Settings.'
    );
  });

  it("accepts anything when the workspace set no limits", () => {
    expect(
      uploadLimitProblem(uploadLimitsFrom({}), { fileName: "x.anything", size: 4000 * MB })
    ).toBeNull();
  });
});

it("caps the setting at the platform's own limit", () => {
  expect(MAX_UPLOAD_SIZE_MB_CEILING * MB).toBe(MAX_UPLOAD_BYTES);
});

describe("PACE's own 5 GB cap", () => {
  const none = { maxBytes: null, extensions: null };

  it("refuses a file over 5 GB by name and size, whatever the workspace sets", () => {
    expect(uploadLimitProblem(none, { fileName: "scan.stl", size: 6.2 * 1024 ** 3 })).toBe(
      '"scan.stl" is 6.2 GB. A file can be at most 5 GB.'
    );
  });

  it("accepts a file of exactly 5 GB", () => {
    expect(uploadLimitProblem(none, { fileName: "scan.stl", size: 5 * 1024 ** 3 })).toBeNull();
  });
});
