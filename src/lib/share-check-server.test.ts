import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * What the pre-send check reads. The cases worth pinning are the ones a pure
 * rule cannot see: which version of a drawing a PDF is measured against, that
 * an ECO on a part counts for the part's files and the other way round, and
 * that nothing from another workspace or a closed folder gets in.
 */

const state: { fake: FakeSupabase; closed: Set<string> } = {
  fake: createFakeSupabase(),
  closed: new Set(),
};
const buildPartPackage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/part-package", () => ({ buildPartPackage }));
vi.mock("@/lib/folder-access", async (original) => {
  const actual = await original<typeof import("@/lib/folder-access")>();
  return {
    ...actual,
    getFolderAccessScope: async () => ({
      ...actual.openScope(),
      restrictedAny: state.closed.size > 0,
      allowed: new Set(["folder-1", "folder-2"].filter((f) => !state.closed.has(f))),
      denied: state.closed,
      restricted: state.closed,
    }),
  };
});

import { createScopedDb } from "./tenant-db";
import { loadShareFindings } from "./share-check-server";

const T = "t1";
const user = { id: "u1", tenantId: T, roleId: "r1", role: { permissions: [] } };

const file = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  name,
  fileType: name.split(".").pop()!.toLowerCase(),
  folderId: "folder-1",
  currentVersion: 1,
  releasedVersion: 1,
  lifecycleState: "Released",
  deletedAt: null,
  ...over,
});
const version = (fileId: string, v: number, createdAt: string) => ({
  id: `${fileId}-v${v}`,
  fileId,
  version: v,
  createdAt,
});
const eco = (id: string, status: string, tenantId = T) => ({
  id,
  tenantId,
  ecoNumber: id.toUpperCase(),
  status,
  deletedAt: null,
});

const check = (
  resourceType: "file" | "part" | "bom" | "release" | "package",
  resourceId: string,
  includeWip = false
) =>
  loadShareFindings(createScopedDb(T, state.fake.client as never), user, {
    resourceType,
    resourceId,
    includeWip,
  });

beforeEach(() => {
  vi.clearAllMocks();
  state.closed = new Set();
  state.fake = createFakeSupabase({
    files: [],
    file_versions: [],
    part_files: [],
    eco_items: [],
    ecos: [],
    boms: [],
  });
});

describe("loadShareFindings: a file", () => {
  it("warns when the PDF's released version is older than its drawing's", async () => {
    state.fake.tables.files = [
      file("pdf", "Bracket.pdf"),
      file("drw", "Bracket.SLDDRW", { currentVersion: 2, releasedVersion: 2 }),
    ];
    state.fake.tables.file_versions = [
      version("pdf", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 2, "2026-12-01T00:00:00.000Z"),
    ];
    const findings = await check("file", "pdf");
    expect(findings.map((f) => f.code)).toEqual(["stale-copy"]);
    expect(findings[0].message).toMatch(/Bracket\.SLDDRW/);
  });

  /** The drawing reopened for its next revision does not make the released PDF stale. */
  it("measures a released-only link against the drawing's released version", async () => {
    state.fake.tables.files = [
      file("pdf", "Bracket.pdf"),
      file("drw", "Bracket.SLDDRW", {
        currentVersion: 2,
        releasedVersion: 1,
        lifecycleState: "WIP",
      }),
    ];
    state.fake.tables.file_versions = [
      version("pdf", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 2, "2026-12-01T00:00:00.000Z"),
    ];
    expect(await check("file", "pdf")).toEqual([]);
    // A link that includes work in progress hands over the newest of each.
    expect((await check("file", "pdf", true)).map((f) => f.code)).toEqual(["stale-copy"]);
  });

  it("does not take a same-named drawing in another folder, or a closed one, for the source", async () => {
    state.fake.tables.files = [
      file("pdf", "Bracket.pdf"),
      file("drw", "Bracket.SLDDRW", {
        folderId: "folder-2",
        currentVersion: 2,
        releasedVersion: 2,
      }),
    ];
    state.fake.tables.file_versions = [
      version("pdf", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 2, "2026-12-01T00:00:00.000Z"),
    ];
    expect(await check("file", "pdf")).toEqual([]);

    // On the same part it is the source, wherever it is kept...
    state.fake.tables.part_files = [
      { id: "l1", partId: "p1", fileId: "pdf" },
      { id: "l2", partId: "p1", fileId: "drw" },
    ];
    expect((await check("file", "pdf")).map((f) => f.code)).toEqual(["stale-copy"]);

    // ...unless the sender cannot open the folder it is in.
    state.closed = new Set(["folder-2"]);
    expect(await check("file", "pdf")).toEqual([]);
  });

  it("warns that a file never released, or obsolete, shows the recipient nothing", async () => {
    state.fake.tables.files = [
      file("new", "spec.pdf", { releasedVersion: null, lifecycleState: "WIP" }),
      file("old", "old.pdf", { lifecycleState: "Obsolete" }),
    ];
    expect((await check("file", "new")).map((f) => f.code)).toEqual(["nothing-to-show"]);
    expect(await check("file", "new", true)).toEqual([]);
    expect((await check("file", "old")).map((f) => f.code)).toEqual(["obsolete"]);
  });

  it("counts a change order on a part the file is a document of", async () => {
    state.fake.tables.files = [file("pdf", "Bracket.pdf")];
    state.fake.tables.part_files = [{ id: "l1", partId: "p1", fileId: "pdf" }];
    state.fake.tables.eco_items = [{ id: "i1", ecoId: "eco-1", partId: "p1", fileId: null }];
    state.fake.tables.ecos = [eco("eco-1", "APPROVED")];
    const findings = await check("file", "pdf");
    expect(findings.map((f) => f.code)).toEqual(["change-approved"]);
    expect(findings[0].message).toMatch(/ECO-1 is approved/);
  });

  it("ignores a change order that is implemented, rejected, or another workspace's", async () => {
    state.fake.tables.files = [file("pdf", "Bracket.pdf")];
    state.fake.tables.eco_items = [
      { id: "i1", ecoId: "eco-1", partId: null, fileId: "pdf" },
      { id: "i2", ecoId: "eco-2", partId: null, fileId: "pdf" },
      { id: "i3", ecoId: "eco-3", partId: null, fileId: "pdf" },
    ];
    state.fake.tables.ecos = [
      eco("eco-1", "IMPLEMENTED"),
      eco("eco-2", "REJECTED"),
      eco("eco-3", "APPROVED", "t2"),
    ];
    expect(await check("file", "pdf")).toEqual([]);
  });

  it("is not found for a file in a folder the sender cannot open", async () => {
    state.fake.tables.files = [file("pdf", "Bracket.pdf")];
    state.closed = new Set(["folder-1"]);
    await expect(check("file", "pdf")).rejects.toMatchObject({ status: 404 });
  });
});

describe("loadShareFindings: a part", () => {
  const pkg = (files: { fileId: string; fileName: string; version: number }[], over = {}) => ({
    partId: "p1",
    lifecycleState: "Released",
    files: files.map((f) => ({ ...f, fileType: f.fileName.split(".").pop()!.toLowerCase() })),
    ...over,
  });

  it("is not found when the part is", async () => {
    buildPartPackage.mockResolvedValue(null);
    await expect(check("part", "p1")).rejects.toMatchObject({ status: 404 });
  });

  it("warns about an empty package, and a change order on one of the part's files", async () => {
    buildPartPackage.mockResolvedValue(pkg([]));
    state.fake.tables.files = [file("drw", "Bracket.SLDDRW", { releasedVersion: null })];
    state.fake.tables.part_files = [{ id: "l1", partId: "p1", fileId: "drw" }];
    state.fake.tables.eco_items = [{ id: "i1", ecoId: "eco-1", partId: null, fileId: "drw" }];
    state.fake.tables.ecos = [eco("eco-1", "IN_REVIEW")];
    expect((await check("part", "p1")).map((f) => f.code)).toEqual([
      "nothing-to-show",
      "change-in-review",
    ]);
  });

  it("measures the package's PDF against the drawing in the same package", async () => {
    buildPartPackage.mockResolvedValue(
      pkg([
        { fileId: "drw", fileName: "Bracket.SLDDRW", version: 2 },
        { fileId: "pdf", fileName: "Bracket.pdf", version: 1 },
      ])
    );
    state.fake.tables.files = [
      file("pdf", "Bracket.pdf"),
      file("drw", "Bracket.SLDDRW", { currentVersion: 2, releasedVersion: 2 }),
    ];
    state.fake.tables.part_files = [
      { id: "l1", partId: "p1", fileId: "pdf" },
      { id: "l2", partId: "p1", fileId: "drw" },
    ];
    state.fake.tables.file_versions = [
      version("pdf", 1, "2026-11-01T00:00:00.000Z"),
      version("drw", 2, "2026-12-01T00:00:00.000Z"),
    ];
    expect((await check("part", "p1")).map((f) => f.code)).toEqual(["stale-copy"]);
  });

  it("notes a drawing going out with no PDF", async () => {
    buildPartPackage.mockResolvedValue(
      pkg([{ fileId: "drw", fileName: "Bracket.SLDDRW", version: 1 }])
    );
    state.fake.tables.files = [file("drw", "Bracket.SLDDRW")];
    state.fake.tables.part_files = [{ id: "l1", partId: "p1", fileId: "drw" }];
    const findings = await check("part", "p1");
    expect(findings.map((f) => [f.code, f.level])).toEqual([["no-viewable-copy", "note"]]);
  });
});

describe("loadShareFindings: a BOM and a release", () => {
  const bom = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    tenantId: T,
    name: "Frame",
    revision: "A",
    status: "RELEASED",
    previousRevisionId: null,
    supersededById: null,
    deletedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...over,
  });

  it("warns when no revision of the BOM is released", async () => {
    state.fake.tables.boms = [bom("b1", { status: "DRAFT" })];
    expect((await check("bom", "b1")).map((f) => f.code)).toEqual(["nothing-to-show"]);
    expect(await check("bom", "b1", true)).toEqual([]);
  });

  /** The link was made for Rev A; the change order carries Rev B. */
  it("counts a change order on a later revision of the same BOM", async () => {
    state.fake.tables.boms = [
      bom("b1", { supersededById: null }),
      bom("b2", { revision: "B", status: "DRAFT", previousRevisionId: "b1" }),
    ];
    state.fake.tables.eco_items = [{ id: "i1", ecoId: "eco-1", bomId: "b2" }];
    state.fake.tables.ecos = [eco("eco-1", "APPROVED")];
    expect((await check("bom", "b1")).map((f) => f.code)).toEqual(["change-approved"]);
  });

  it("is not found for a BOM that is gone", async () => {
    await expect(check("bom", "nope")).rejects.toMatchObject({ status: 404 });
  });

  it("reads nothing for a release", async () => {
    expect(await check("release", "r1")).toEqual([]);
  });
});

describe("loadShareFindings: a package", () => {
  const PKG = "pkg-1";
  beforeEach(() => {
    state.fake.tables.share_packages = [
      { id: PKG, tenantId: T, name: "RFQ", note: null, deletedAt: null },
    ];
    state.fake.tables.share_package_items = [
      { id: "i1", tenantId: T, packageId: PKG, itemType: "file", itemId: "new", position: 0 },
      { id: "i2", tenantId: T, packageId: PKG, itemType: "file", itemId: "closed", position: 1 },
    ];
    state.fake.tables.files = [
      file("new", "spec.pdf", { releasedVersion: null, lifecycleState: "WIP" }),
      file("closed", "secret.pdf", { folderId: "folder-2" }),
    ];
  });

  it("names the item in each warning, with a key of its own", async () => {
    const findings = await check("package", PKG);
    expect(findings).toEqual([
      expect.objectContaining({
        key: "file:new:nothing-to-show",
        code: "nothing-to-show",
        message: expect.stringMatching(/^spec\.pdf: This file has never been released/),
      }),
    ]);
  });

  /** As the link leaves it out: the sender is not warned about what they cannot send. */
  it("leaves out an item the sender cannot open", async () => {
    state.closed = new Set(["folder-2"]);
    const findings = await check("package", PKG);
    expect(findings.some((f) => f.message.includes("secret"))).toBe(false);
  });

  it("warns that an empty package, or one the sender can share none of, shows nothing", async () => {
    state.fake.tables.share_package_items = [];
    expect((await check("package", PKG)).map((f) => f.message)).toEqual([
      "This package is empty. The recipient would see nothing.",
    ]);
    state.fake.tables.share_package_items = [
      { id: "i2", tenantId: T, packageId: PKG, itemType: "file", itemId: "closed", position: 0 },
    ];
    state.closed = new Set(["folder-2"]);
    expect((await check("package", PKG))[0].message).toMatch(
      /Nothing in this package can be shared by you/
    );
  });

  it("is not found for a deleted package", async () => {
    state.fake.tables.share_packages[0].deletedAt = "2026-12-01T00:00:00Z";
    await expect(check("package", PKG)).rejects.toMatchObject({ status: 404 });
  });
});
