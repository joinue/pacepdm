import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { unzipSync, strFromU8, strToU8 } from "fflate";
import { buildPartPackage, buildPartZipStream, partZipFilename } from "./part-package";
import { createFakeVault, readAll, type FakeVault } from "./__mocks__/fake-vault";

/**
 * The lifecycle filter is the safety-critical part of a part share: it is
 * what stops a supplier quoting from someone's work in progress. These tests
 * pin the two behaviours that must never regress silently — the default
 * withholds unreleased files, and the opt-in flags rather than hides them.
 *
 * Mocked at the Supabase client boundary. The mock honours `.eq()` filters,
 * because a mock that ignores them makes a missing tenant filter untestable
 * (see the note in docs/plans/codebase-hardening.md).
 */

const TENANT = "tenant-1";

interface Row {
  [key: string]: unknown;
}

function makeDb(tables: Record<string, Row[]>) {
  function query(table: string) {
    let rows = [...(tables[table] ?? [])];
    const api: Record<string, unknown> = {
      select: () => api,
      eq: (col: string, val: unknown) => {
        rows = rows.filter((r) => r[col] === val);
        return api;
      },
      is: (col: string, val: null) => {
        rows = rows.filter((r) => (r[col] ?? null) === val);
        return api;
      },
      order: () => api,
      // Pages the way PostgREST does, so `selectAll` reaches an empty page and stops.
      range: (from: number, to: number) => {
        rows = rows.slice(from, to + 1);
        return api;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      then: (resolve: (v: { data: Row[]; error: null }) => unknown) =>
        resolve({ data: rows, error: null }),
    };
    return api;
  }
  return {
    from: (table: string) => query(table),
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  } as never;
}

const PART = {
  id: "part-1",
  tenantId: TENANT,
  partNumber: "N1S-M-001",
  name: "Housing",
  description: null,
  revision: "R2",
  lifecycleState: "WIP",
  category: "MANUFACTURED",
  material: "6061",
  unit: "EA",
  weight: null,
  weightUnit: "kg",
  deletedAt: null,
};

/** Every folder open: what these tests mean when they say nothing of access. */
const ALL = { canView: () => true };

function fixture() {
  return {
    parts: [PART],
    part_files: [
      {
        partId: "part-1",
        role: "DRAWING",
        isPrimary: true,
        file: {
          id: "file-released",
          name: "DWG-001.pdf",
          folderId: "folder-open",
          fileType: "pdf",
          currentVersion: 3,
          revision: "B",
          lifecycleState: "Released",
          tenantId: TENANT,
          deletedAt: null,
        },
      },
      {
        partId: "part-1",
        role: "MODEL_3D",
        isPrimary: false,
        file: {
          id: "file-wip",
          name: "MODEL-001.step",
          folderId: "folder-open",
          fileType: "step",
          currentVersion: 1,
          revision: "A",
          lifecycleState: "WIP",
          tenantId: TENANT,
          deletedAt: null,
        },
      },
    ],
    file_versions: [
      { fileId: "file-released", version: 3, storageKey: "vault/dwg-001.pdf" },
      { fileId: "file-wip", version: 1, storageKey: "vault/model-001.step" },
    ],
    boms: [],
  };
}

describe("buildPartPackage folder access", () => {
  /** AUD-003 ACL-1, ACL-2: a package carried every linked file, whatever its folder. */
  it("leaves out a file in a folder the reader cannot open, and counts it apart", async () => {
    const fx = fixture();
    (fx.part_files[0].file as { folderId: string }).folderId = "folder-restricted";
    const pkg = await buildPartPackage(makeDb(fx), TENANT, "part-1", {
      includeWip: true,
      canView: (folderId) => folderId !== "folder-restricted",
    });
    expect(pkg!.files.map((f) => f.fileName)).toEqual(["MODEL-001.step"]);
    expect(pkg!.filesHidden).toBe(1);
    // Not counted as withheld: that count is about release state.
    expect(pkg!.filesWithheld).toBe(0);
  });

  it("hides nothing when every folder is open", async () => {
    const pkg = await buildPartPackage(makeDb(fixture()), TENANT, "part-1", ALL);
    expect(pkg!.filesHidden).toBe(0);
  });
});

describe("buildPartPackage lifecycle filter", () => {
  it("withholds unreleased files by default", async () => {
    const pkg = await buildPartPackage(makeDb(fixture()), TENANT, "part-1", ALL);
    expect(pkg).not.toBeNull();
    expect(pkg!.files.map((f) => f.fileName)).toEqual(["DWG-001.pdf"]);
    expect(pkg!.filesWithheld).toBe(1);
    expect(pkg!.preliminaryCount).toBe(0);
    expect(pkg!.includesWip).toBe(false);
  });

  it("includes unreleased files when opted in, flagged rather than hidden", async () => {
    const pkg = await buildPartPackage(makeDb(fixture()), TENANT, "part-1", {
      ...ALL,
      includeWip: true,
    });
    expect(pkg!.files).toHaveLength(2);
    expect(pkg!.filesWithheld).toBe(0);
    expect(pkg!.preliminaryCount).toBe(1);

    const wip = pkg!.files.find((f) => f.fileName === "MODEL-001.step");
    expect(wip!.isPreliminary).toBe(true);
    const released = pkg!.files.find((f) => f.fileName === "DWG-001.pdf");
    expect(released!.isPreliminary).toBe(false);
  });

  it("sorts released documents ahead of preliminary ones", async () => {
    // A recipient who reads only the top of the list must be reading the
    // approved work — even though the WIP file here is not the primary.
    const fx = fixture();
    fx.part_files[0].isPrimary = false;
    fx.part_files[1].isPrimary = true;
    const pkg = await buildPartPackage(makeDb(fx), TENANT, "part-1", { ...ALL, includeWip: true });
    expect(pkg!.files[0].isPreliminary).toBe(false);
    expect(pkg!.files[1].isPreliminary).toBe(true);
  });

  it("does not leak a file belonging to another tenant through the link row", async () => {
    const fx = fixture();
    (fx.part_files[0].file as Record<string, unknown>).tenantId = "tenant-2";
    const pkg = await buildPartPackage(makeDb(fx), TENANT, "part-1", { ...ALL, includeWip: true });
    expect(pkg!.files.map((f) => f.fileId)).toEqual(["file-wip"]);
  });

  it("returns null for a part in another tenant", async () => {
    const pkg = await buildPartPackage(makeDb(fixture()), "tenant-2", "part-1", ALL);
    expect(pkg).toBeNull();
  });

  it("skips a file whose current version row is missing without calling it withheld", async () => {
    const fx = fixture();
    fx.file_versions = fx.file_versions.filter((v) => v.fileId !== "file-released");
    const pkg = await buildPartPackage(makeDb(fx), TENANT, "part-1", ALL);
    expect(pkg!.files).toHaveLength(0);
    // The released file is broken, not suppressed — reporting it as withheld
    // would tell the sender to go release something that already is.
    expect(pkg!.filesWithheld).toBe(1);
  });
});

/**
 * The released version, not the current state. A file used to be in the
 * package only while its newest check-in was Released, so reopening a drawing
 * dropped it and the supplier's page read "rev B · Released" above "No
 * documents are available for this part yet."
 *
 * One drawing in each standing, with `R2` and `Z` as the letters: the letter
 * shown is the released version's own, never the file's current one.
 */
describe("buildPartPackage — which version of each document", () => {
  type FileOver = Record<string, unknown>;
  const linked = (id: string, file: FileOver, versions: Row[]) => ({
    link: {
      partId: "part-1",
      role: "DRAWING",
      isPrimary: false,
      file: {
        id,
        name: `${id}.pdf`,
        fileType: "pdf",
        tenantId: TENANT,
        deletedAt: null,
        ...file,
      },
    },
    versions: versions.map((v) => ({ fileId: id, storageKey: `vault/${id}-v${v.version}`, ...v })),
  });

  function db() {
    const docs = [
      // Released and untouched since.
      linked(
        "released",
        { currentVersion: 2, releasedVersion: 2, revision: "R2", lifecycleState: "Released" },
        [{ version: 2, revision: "R2" }]
      ),
      // Released as version 3 under R2, reopened (the letter moved to Z),
      // version 4 checked in.
      linked(
        "reopened",
        { currentVersion: 4, releasedVersion: 3, revision: "Z", lifecycleState: "WIP" },
        [
          { version: 3, revision: "R2" },
          { version: 4, revision: "Z" },
        ]
      ),
      linked(
        "never-released",
        { currentVersion: 1, releasedVersion: null, revision: "A", lifecycleState: "WIP" },
        [{ version: 1, revision: "A" }]
      ),
      linked(
        "obsolete",
        { currentVersion: 2, releasedVersion: 2, revision: "R2", lifecycleState: "Obsolete" },
        [{ version: 2, revision: "R2" }]
      ),
    ];
    return makeDb({
      parts: [PART],
      part_files: docs.map((d) => d.link),
      file_versions: docs.flatMap((d) => d.versions),
      boms: [],
    });
  }

  const byId = (pkg: Awaited<ReturnType<typeof buildPartPackage>>) =>
    Object.fromEntries(pkg!.files.map((f) => [f.fileId, f]));

  it("a released-only package hands over each file's released version", async () => {
    const pkg = await buildPartPackage(db(), TENANT, "part-1", ALL);
    const files = byId(pkg);

    expect(Object.keys(files).sort()).toEqual(["released", "reopened"]);
    expect(files.released).toMatchObject({ version: 2, revision: "R2", isPreliminary: false });
    // Version 3, the released one, at its own letter; not version 4 or Z.
    expect(files.reopened).toMatchObject({
      version: 3,
      revision: "R2",
      storageKey: "vault/reopened-v3",
      isPreliminary: false,
      lifecycleState: "Released",
    });
    expect(pkg!.preliminaryCount).toBe(0);
  });

  it("withholds a file that was never released, and an obsolete one", async () => {
    const pkg = await buildPartPackage(db(), TENANT, "part-1", ALL);
    expect(pkg!.filesWithheld).toBe(2);
  });

  it("a package that includes work in progress hands over the current version, stamped", async () => {
    const pkg = await buildPartPackage(db(), TENANT, "part-1", { ...ALL, includeWip: true });
    const files = byId(pkg);

    expect(files.released).toMatchObject({ version: 2, isPreliminary: false });
    expect(files.reopened).toMatchObject({
      version: 4,
      revision: "Z",
      storageKey: "vault/reopened-v4",
      isPreliminary: true,
      lifecycleState: "WIP",
    });
    expect(files["never-released"]).toMatchObject({ version: 1, isPreliminary: true });
    expect(pkg!.preliminaryCount).toBe(2);
  });

  /** "Preliminary" is the wrong label for a withdrawn drawing, so it is left out instead. */
  it("never includes an obsolete file, even with work in progress included", async () => {
    const pkg = await buildPartPackage(db(), TENANT, "part-1", { ...ALL, includeWip: true });
    expect(byId(pkg)).not.toHaveProperty("obsolete");
    expect(pkg!.filesWithheld).toBe(1);
  });

  it("puts the released version's letter in the zip manifest", async () => {
    const pkg = await buildPartPackage(db(), TENANT, "part-1", ALL);
    const vault = createFakeVault();
    vi.stubGlobal("fetch", vault.fetch);
    for (const f of pkg!.files) vault.blobs.set(f.storageKey, strToU8("x"));
    const zip = unzipSync(await readAll(buildPartZipStream(pkg!, vault.client)));
    vi.unstubAllGlobals();
    const manifest = JSON.parse(strFromU8(zip["manifest.json"]));

    expect(
      manifest.files.map((f: { fileName: string; revision: string; version: number }) => [
        f.fileName,
        f.revision,
        f.version,
      ])
    ).toEqual([
      ["released.pdf", "R2", 2],
      ["reopened.pdf", "R2", 3],
    ]);
  });
});

describe("buildPartZipStream", () => {
  let vault: FakeVault;

  beforeEach(() => {
    vault = createFakeVault();
    vi.stubGlobal("fetch", vault.fetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function unzip(stream: ReadableStream<Uint8Array>) {
    const files = unzipSync(await readAll(stream));
    return Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strFromU8(v)]));
  }

  it("names a file it could not fetch in MISSING.txt, and marks it not included", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const pkg = await buildPartPackage(makeDb(fixture()), TENANT, "part-1", {
      ...ALL,
      includeWip: true,
    });
    vault.blobs.set("vault/dwg-001.pdf", strToU8("drawing"));
    // vault/model-001.step is gone from storage.

    const files = await unzip(buildPartZipStream(pkg!, vault.client));

    expect(Object.keys(files)).toEqual([
      "DWG-001.pdf",
      "MISSING.txt",
      "READ-ME-FIRST.txt",
      "manifest.json",
    ]);
    expect(files["MISSING.txt"]).toContain("PRELIMINARY-MODEL-001.step");
    const manifest = JSON.parse(files["manifest.json"]);
    expect(manifest.unavailable).toEqual(["MODEL-001.step"]);
    expect(manifest.files.map((f: { included: boolean }) => f.included)).toEqual([true, false]);
  });
});

describe("partZipFilename", () => {
  it("is filesystem-safe and carries the revision", async () => {
    const pkg = await buildPartPackage(makeDb(fixture()), TENANT, "part-1", ALL);
    expect(partZipFilename(pkg!)).toBe("N1S-M-001-R2.zip");
  });

  it("strips characters Windows refuses", () => {
    const pkg = { partNumber: "A/B:C*D", revision: "R1" } as never;
    expect(partZipFilename(pkg)).toBe("A_B_C_D-R1.zip");
  });
});
