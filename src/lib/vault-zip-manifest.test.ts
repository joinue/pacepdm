import { describe, it, expect } from "vitest";
import { vaultZipManifest, type ZipEntry } from "./vault-zip";

/**
 * A zip of the vault takes each file's current version whatever its state.
 * Out of the vault, nothing told a released drawing from work in progress.
 */
const entry = (name: string, info?: ZipEntry["info"]): ZipEntry => ({
  entryName: name,
  storageKey: `k/${name}`,
  info,
});

describe("vaultZipManifest", () => {
  it("says which revision and version each copy is, and which are not released", () => {
    const [manifest] = vaultZipManifest({
      included: [
        entry("bracket.pdf", { revision: "R2", version: 3, state: "Released", released: true }),
        entry("housing, v2.step", { revision: "Z", version: 4, state: "WIP", released: false }),
      ],
      missing: [],
    });

    expect(manifest.entryName).toBe("MANIFEST.csv");
    expect(manifest.text.trim().split("\r\n")).toEqual([
      "File,Revision,Version,State,This copy",
      "bracket.pdf,R2,3,Released,Released",
      '"housing, v2.step",Z,4,WIP,NOT RELEASED: work in progress',
    ]);
  });

  it("lists only what made it into the archive, and does not shadow a vault file", () => {
    const [manifest] = vaultZipManifest({
      included: [entry("MANIFEST.csv")],
      missing: [{ entry: entry("gone.pdf"), reason: "not found" }],
    });

    expect(manifest.entryName).toBe("MANIFEST (2).csv");
    expect(manifest.text).not.toContain("gone.pdf");
  });
});
