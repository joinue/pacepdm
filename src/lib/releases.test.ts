import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { unzipSync, strFromU8, strToU8 } from "fflate";
import {
  buildReleaseZipStream,
  createReleaseFromEco,
  getReleaseById,
  hideReleaseFiles,
  loadReleaseBomLines,
  publicReleaseManifest,
  type ReleaseRow,
} from "./releases";
import { createFakeSupabase } from "./__mocks__/fake-supabase";
import { createFakeVault, readAll, type FakeVault } from "./__mocks__/fake-vault";

/**
 * A release zip is what a CM files as the record of what an ECO shipped. The
 * builder used to skip a file it could not fetch with nothing in the archive
 * to say so — while its own comment promised a note in manifest.json.
 */

let vault: FakeVault;

beforeEach(() => {
  vault = createFakeVault();
  vi.stubGlobal("fetch", vault.fetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function releaseFile(fileId: string, fileName: string) {
  return {
    fileId,
    fileName,
    fileType: fileName.split(".").pop() ?? "",
    versionId: `${fileId}-v1`,
    version: 1,
    revision: "B",
    storageKey: `tenant-1/${fileId}`,
    lifecycleState: "Released",
  };
}

function release(files: ReturnType<typeof releaseFile>[]): ReleaseRow {
  return {
    id: "rel-1",
    tenantId: "tenant-1",
    ecoId: "eco-1",
    ecoNumber: "ECO-0042",
    name: "ECO-0042 release",
    releasedAt: "2026-09-01T00:00:00.000Z",
    releasedById: "user-1",
    note: null,
    manifest: { parts: [], files, boms: [] },
  };
}

async function unzip(stream: ReadableStream<Uint8Array>) {
  const files = unzipSync(await readAll(stream));
  return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strFromU8(v)]));
}

describe("buildReleaseZipStream", () => {
  it("zips the release's files with a manifest", async () => {
    vault.blobs.set("tenant-1/f1", strToU8("drawing"));
    const files = await unzip(
      buildReleaseZipStream(release([releaseFile("f1", "DWG-001.pdf")]), vault.client)
    );
    expect(Object.keys(files)).toEqual(["DWG-001.pdf", "manifest.json"]);
    expect(files["DWG-001.pdf"]).toBe("drawing");
    const manifest = JSON.parse(files["manifest.json"]);
    expect(manifest).toMatchObject({ releaseId: "rel-1", ecoNumber: "ECO-0042" });
    expect(manifest.unavailable).toBeUndefined();
  });

  it("names a file it could not fetch in MISSING.txt and in the manifest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vault.blobs.set("tenant-1/f1", strToU8("drawing"));
    // tenant-1/f2 is not in storage.

    const files = await unzip(
      buildReleaseZipStream(
        release([releaseFile("f1", "DWG-001.pdf"), releaseFile("f2", "MODEL-001.step")]),
        vault.client
      )
    );

    expect(Object.keys(files)).toEqual(["DWG-001.pdf", "MISSING.txt", "manifest.json"]);
    expect(files["MISSING.txt"]).toContain("MODEL-001.step");
    expect(JSON.parse(files["manifest.json"]).unavailable).toEqual(["MODEL-001.step"]);
  });

  it("renames a release file called manifest.json rather than the manifest", async () => {
    vault.blobs.set("tenant-1/f1", strToU8("user data"));
    const files = await unzip(
      buildReleaseZipStream(release([releaseFile("f1", "manifest.json")]), vault.client)
    );
    expect(files["f1-manifest.json"]).toBe("user data");
    expect(JSON.parse(files["manifest.json"]).releaseId).toBe("rel-1");
  });
});

/**
 * Only the ECO's title used to leave the ECO, and a release's note was always
 * empty: someone holding the package could not read why the change was made.
 */
describe("the reason for the change travels with the release", () => {
  const eco = {
    id: "eco-1",
    tenantId: "tenant-1",
    ecoNumber: "ECO-0042",
    title: "Bracket hole 6.5 to 7.0 mm",
    reason: "DEFECT_FIX",
    description: "The bolt is M7 and would not pass.",
    deletedAt: null,
  };
  const change = {
    title: "Bracket hole 6.5 to 7.0 mm",
    reason: "DEFECT_FIX",
    reasonLabel: "Defect / Failure Fix",
    description: "The bolt is M7 and would not pass.",
  };

  it("captures it when the release is made, and fills the note from it", async () => {
    const fake = createFakeSupabase({ ecos: [eco], eco_items: [], releases: [] });

    const made = await createReleaseFromEco({
      db: fake.client as never,
      tenantId: "tenant-1",
      ecoId: "eco-1",
      userId: "user-1",
    });

    expect(made?.manifest.change).toEqual(change);
    expect(made?.note).toBe("Defect / Failure Fix: The bolt is M7 and would not pass.");
    expect(fake.tables.releases).toHaveLength(1);
  });

  it("puts it in the ZIP's manifest, in words", async () => {
    const withChange = { ...release([]), manifest: { parts: [], files: [], boms: [], change } };
    const files = await unzip(buildReleaseZipStream(withChange, vault.client));

    expect(JSON.parse(files["manifest.json"]).change).toEqual({
      title: "Bracket hole 6.5 to 7.0 mm",
      reason: "Defect / Failure Fix",
      description: "The bolt is M7 and would not pass.",
    });
  });

  it("fills it from the ECO for a release captured before it was recorded", async () => {
    const fake = createFakeSupabase({ ecos: [eco], releases: [{ ...release([]) }] });

    const read = await getReleaseById(fake.client as never, "tenant-1", "rel-1");

    expect(read?.manifest.change).toEqual(change);
    expect(read?.note).toBe("Defect / Failure Fix: The bolt is M7 and would not pass.");
  });

  it("leaves what a release captured alone, whatever the ECO says now", async () => {
    const captured = { ...change, description: "As it read on the day." };
    const fake = createFakeSupabase({
      ecos: [{ ...eco, description: "Edited afterwards." }],
      releases: [
        {
          ...release([]),
          note: "kept",
          manifest: { parts: [], files: [], boms: [], change: captured },
        },
      ],
    });

    const read = await getReleaseById(fake.client as never, "tenant-1", "rel-1");

    expect(read?.manifest.change?.description).toBe("As it read on the day.");
    expect(read?.note).toBe("kept");
  });
});

/**
 * What leaves the workspace with a release. The stored manifest holds each
 * BOM's cost total and every file's storage key, and described a BOM as a
 * name and a count. A share link and the ZIP are sent to suppliers.
 */
describe("a release as a recipient sees it", () => {
  const bom = {
    snapshotId: "snap-1",
    bomId: "bom-1",
    bomName: "Gear/box",
    bomRevision: "B",
    bomStatus: "RELEASED",
    itemCount: 2,
    flatTotalCost: 1234.5,
  };
  const withBom: ReleaseRow = {
    ...release([releaseFile("f1", "DWG-001.pdf")]),
    manifest: { parts: [], files: [releaseFile("f1", "DWG-001.pdf")], boms: [bom] },
  };
  const snapshot = {
    id: "snap-1",
    tenantId: "tenant-1",
    items: [
      {
        id: "i2",
        itemNumber: "2",
        partNumber: "typed-by-hand",
        name: "Cover",
        quantity: 1,
        unit: "ea",
        unitCost: 40,
        sortOrder: 2,
        part: null,
      },
      {
        id: "i1",
        itemNumber: "1",
        partNumber: null,
        name: "stale name",
        quantity: 4,
        unit: "ea",
        unitCost: 3.2,
        sortOrder: 1,
        part: { id: "p1", partNumber: "PN-1", name: "Housing", revision: "B" },
      },
    ],
  };

  it("reads each BOM's lines from the baseline frozen with the release, in order", async () => {
    const fake = createFakeSupabase({ bom_snapshots: [snapshot] });
    const lines = await loadReleaseBomLines(fake.client as never, "tenant-1", withBom);
    expect(lines.get("snap-1")).toEqual([
      {
        itemNumber: "1",
        partNumber: "PN-1",
        name: "Housing",
        revision: "B",
        quantity: 4,
        unit: "ea",
      },
      {
        itemNumber: "2",
        partNumber: "typed-by-hand",
        name: "Cover",
        revision: null,
        quantity: 1,
        unit: "ea",
      },
    ]);
  });

  it("does not read another workspace's baseline", async () => {
    const fake = createFakeSupabase({ bom_snapshots: [{ ...snapshot, tenantId: "tenant-2" }] });
    const lines = await loadReleaseBomLines(fake.client as never, "tenant-1", withBom);
    expect(lines.size).toBe(0);
  });

  it("carries no cost and no storage key", async () => {
    const fake = createFakeSupabase({ bom_snapshots: [snapshot] });
    const lines = await loadReleaseBomLines(fake.client as never, "tenant-1", withBom);
    const text = JSON.stringify(publicReleaseManifest(withBom, lines));
    expect(text).not.toContain("1234.5");
    expect(text).not.toContain("unitCost");
    expect(text).not.toContain("storageKey");
    expect(text).not.toContain("tenant-1/f1");
  });

  it("puts each BOM's lines in the ZIP as a CSV, and no cost in its manifest", async () => {
    const fake = createFakeSupabase({ bom_snapshots: [snapshot] });
    const bomLines = await loadReleaseBomLines(fake.client as never, "tenant-1", withBom);
    vault.blobs.set("tenant-1/f1", strToU8("pdf"));
    const files = await unzip(buildReleaseZipStream(withBom, vault.client, { bomLines }));

    // A slash in the BOM's name cannot make a folder in the archive.
    const csv = files["BOM Gear_box Rev B.csv"];
    expect(csv.split("\r\n")).toEqual([
      "Item,Part number,Name,Revision,Quantity,Unit",
      "1,PN-1,Housing,B,4,ea",
      "2,typed-by-hand,Cover,,1,ea",
    ]);
    expect(JSON.parse(files["manifest.json"]).boms).toEqual([
      { bomName: "Gear/box", bomRevision: "B", itemCount: 2 },
    ]);
    expect(files["manifest.json"]).not.toContain("1234.5");
  });
});

/**
 * A release package carried every file linked to a released part, whatever its
 * state, so a WIP rework or an obsolete drawing went to the supplier looking
 * like a released one (AUD-003 AUD-4).
 */
describe("what a release package ships", () => {
  function fakeWithPartFiles() {
    const fileRow = (id: string, lifecycleState: string) => ({
      id,
      tenantId: "tenant-1",
      name: `${id}.SLDDRW`,
      fileType: "SLDDRW",
      currentVersion: 1,
      revision: "B",
      lifecycleState,
      deletedAt: null,
    });
    return createFakeSupabase({
      ecos: [
        { id: "eco-1", tenantId: "tenant-1", ecoNumber: "ECO-0042", title: "T", deletedAt: null },
      ],
      eco_items: [{ id: "i-1", ecoId: "eco-1", partId: "p-1", fileId: null, bomId: null }],
      parts: [
        {
          id: "p-1",
          tenantId: "tenant-1",
          partNumber: "PRT-1",
          name: "Bracket",
          revision: "B",
          lifecycleState: "Released",
          deletedAt: null,
        },
      ],
      part_files: [
        { id: "pf-1", partId: "p-1", fileId: "released" },
        { id: "pf-2", partId: "p-1", fileId: "rework" },
        { id: "pf-3", partId: "p-1", fileId: "old" },
      ],
      files: [
        fileRow("released", "Released"),
        fileRow("rework", "WIP"),
        fileRow("old", "Obsolete"),
      ],
      file_versions: ["released", "rework", "old"].map((fileId) => ({
        id: `${fileId}-v1`,
        fileId,
        version: 1,
        storageKey: `tenant-1/${fileId}`,
      })),
      boms: [],
      releases: [],
    });
  }

  it("leaves out a linked file that is not Released, and names it", async () => {
    const fake = fakeWithPartFiles();
    const made = await createReleaseFromEco({
      db: fake.client as never,
      tenantId: "tenant-1",
      ecoId: "eco-1",
      userId: "user-1",
    });

    expect(made?.manifest.files.map((f) => f.fileId)).toEqual(["released"]);
    expect(
      [...(made?.manifest.excludedFiles ?? [])].sort((a, b) => a.fileName.localeCompare(b.fileName))
    ).toEqual([
      { fileName: "old.SLDDRW", lifecycleState: "Obsolete" },
      { fileName: "rework.SLDDRW", lifecycleState: "WIP" },
    ]);
    expect(made?.manifest.rebuiltAt).toBeUndefined();
  });

  it("marks a release built after implement as rebuilt", async () => {
    const made = await createReleaseFromEco({
      db: fakeWithPartFiles().client as never,
      tenantId: "tenant-1",
      ecoId: "eco-1",
      userId: "user-1",
      rebuilt: true,
    });
    expect(made?.manifest.rebuiltAt).toEqual(expect.any(String));
  });

  it("writes each file's state into the ZIP's manifest", async () => {
    vault.blobs.set("tenant-1/f-1", strToU8("drawing"));
    const files = await unzip(
      buildReleaseZipStream(release([releaseFile("f-1", "bracket.SLDDRW")]), vault.client)
    );
    expect(JSON.parse(files["manifest.json"]).files).toEqual([
      expect.objectContaining({ fileName: "bracket.SLDDRW", lifecycleState: "Released" }),
    ]);
  });
});

describe("hideReleaseFiles", () => {
  const files = [
    { id: "f-open", tenantId: "tenant-1", folderId: "folder-open" },
    { id: "f-secret", tenantId: "tenant-1", folderId: "folder-secret" },
  ];
  const canView = (folderId: string | null | undefined) => folderId !== "folder-secret";

  /** AUD-003 ACL-1, ACL-2: every reader got every file the release shipped. */
  it("takes out a file in a folder the reader cannot open, and counts it", async () => {
    const fake = createFakeSupabase({ files });
    const rel = release([releaseFile("f-open", "a.pdf"), releaseFile("f-secret", "b.pdf")]);
    const { release: seen, filesHidden } = await hideReleaseFiles(
      fake.client as never,
      "tenant-1",
      rel,
      canView
    );
    expect(seen.manifest.files.map((f) => f.fileId)).toEqual(["f-open"]);
    expect(filesHidden).toBe(1);
    // The record is not touched: a copy is returned.
    expect(rel.manifest.files).toHaveLength(2);
  });

  it("leaves out a file whose row is gone, since its folder cannot be checked", async () => {
    const fake = createFakeSupabase({ files });
    const { release: seen, filesHidden } = await hideReleaseFiles(
      fake.client as never,
      "tenant-1",
      release([releaseFile("f-open", "a.pdf"), releaseFile("f-purged", "c.pdf")]),
      () => true
    );
    expect(seen.manifest.files.map((f) => f.fileId)).toEqual(["f-open"]);
    expect(filesHidden).toBe(1);
  });

  it("does not read another tenant's file row to decide", async () => {
    const fake = createFakeSupabase({
      files: [{ id: "f-open", tenantId: "tenant-2", folderId: "folder-open" }],
    });
    const { filesHidden } = await hideReleaseFiles(
      fake.client as never,
      "tenant-1",
      release([releaseFile("f-open", "a.pdf")]),
      () => true
    );
    expect(filesHidden).toBe(1);
  });

  it("returns the release unchanged when every file is visible", async () => {
    const fake = createFakeSupabase({ files });
    const rel = release([releaseFile("f-open", "a.pdf")]);
    const result = await hideReleaseFiles(fake.client as never, "tenant-1", rel, canView);
    expect(result).toEqual({ release: rel, filesHidden: 0 });
  });
});
