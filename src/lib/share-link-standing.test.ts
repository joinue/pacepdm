import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * When each link's contents were last released. The cases a pure rule cannot
 * see: a part counts its change orders and its documents but not documents its
 * link's creator cannot open, a BOM link follows its BOM to the revision it
 * shows, and nothing from another workspace gets in.
 */

const state: { fake: FakeSupabase; closed: Set<string> } = {
  fake: createFakeSupabase(),
  closed: new Set(),
};
vi.mock("@/lib/share-scope", () => ({
  shareFolderFilter: async () => (folderId: string | null) => !state.closed.has(folderId ?? ""),
}));

import { loadLinkStandings } from "./share-link-standing";

const T = "t1";
const link = (id: string, resourceType: string, resourceId: string, over = {}) => ({
  id,
  tenantId: T,
  resourceType: resourceType as "file",
  resourceId,
  createdById: "u1",
  includeWip: false,
  ...over,
});
const file = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  folderId: "folder-1",
  lifecycleState: "Released",
  releasedAt: "2026-12-01T00:00:00",
  deletedAt: null,
  ...over,
});

const load = (rows: ReturnType<typeof link>[]) =>
  loadLinkStandings(state.fake.client as never, T, rows);

beforeEach(() => {
  state.closed = new Set();
  state.fake = createFakeSupabase({
    files: [],
    parts: [],
    part_files: [],
    eco_items: [],
    ecos: [],
    boms: [],
    bom_snapshots: [],
    share_packages: [],
    share_package_items: [],
  });
});

describe("loadLinkStandings", () => {
  it("dates a file link by the file's release, and knows an obsolete one", async () => {
    state.fake.tables.files = [file("f1"), file("f2", { lifecycleState: "Obsolete" })];
    const standings = await load([link("l1", "file", "f1"), link("l2", "file", "f2")]);
    expect(standings.get("l1")).toEqual({ revisedAt: "2026-12-01T00:00:00", obsolete: false });
    expect(standings.get("l2")).toMatchObject({ obsolete: true });
  });

  it("has nothing for a file that is gone or another workspace's", async () => {
    state.fake.tables.files = [
      file("f1", { deletedAt: "2026-12-02T00:00:00" }),
      file("f2", { tenantId: "t2" }),
    ];
    const standings = await load([link("l1", "file", "f1"), link("l2", "file", "f2")]);
    expect(standings.size).toBe(0);
  });

  it("dates a part link by the later of its change orders and its documents", async () => {
    state.fake.tables.parts = [
      { id: "p1", tenantId: T, lifecycleState: "Released", deletedAt: null },
    ];
    state.fake.tables.part_files = [{ id: "pf1", partId: "p1", fileId: "f1" }];
    state.fake.tables.files = [file("f1", { releasedAt: "2026-12-01T00:00:00" })];
    state.fake.tables.eco_items = [
      { id: "i1", ecoId: "e1", partId: "p1" },
      { id: "i2", ecoId: "e2", partId: "p1" },
      { id: "i3", ecoId: "e3", partId: "p1" },
    ];
    state.fake.tables.ecos = [
      { id: "e1", tenantId: T, implementedAt: "2026-12-05T00:00:00" },
      // Not implemented yet: nothing released.
      { id: "e2", tenantId: T, implementedAt: null },
      // Another workspace's: never counts.
      { id: "e3", tenantId: "t2", implementedAt: "2026-12-09T00:00:00" },
    ];
    const standings = await load([link("l1", "part", "p1")]);
    expect(standings.get("l1")).toEqual({ revisedAt: "2026-12-05T00:00:00", obsolete: false });
  });

  /** The link does not show it, so its release changes nothing the recipient sees. */
  it("leaves out a document in a folder the link's creator cannot open", async () => {
    state.fake.tables.parts = [
      { id: "p1", tenantId: T, lifecycleState: "Released", deletedAt: null },
    ];
    state.fake.tables.part_files = [
      { id: "pf1", partId: "p1", fileId: "open" },
      { id: "pf2", partId: "p1", fileId: "closed" },
    ];
    state.fake.tables.files = [
      file("open", { releasedAt: "2026-12-01T00:00:00" }),
      file("closed", { folderId: "secret", releasedAt: "2026-12-10T00:00:00" }),
    ];
    state.closed = new Set(["secret"]);
    const standings = await load([link("l1", "part", "p1")]);
    expect(standings.get("l1")?.revisedAt).toBe("2026-12-01T00:00:00");
  });

  it("knows an obsolete part", async () => {
    state.fake.tables.parts = [
      { id: "p1", tenantId: T, lifecycleState: "Obsolete", deletedAt: null },
    ];
    const standings = await load([link("l1", "part", "p1")]);
    expect(standings.get("l1")).toEqual({ revisedAt: null, obsolete: true });
  });

  /** A link made for Rev A shows Rev B once it is released. */
  it("dates a BOM link by the release of the revision it shows", async () => {
    const bom = (id: string, over: Record<string, unknown>) => ({
      id,
      tenantId: T,
      name: "Frame",
      revision: id,
      status: "RELEASED",
      previousRevisionId: null,
      supersededById: null,
      deletedAt: null,
      createdAt: "2026-01-01T00:00:00",
      ...over,
    });
    state.fake.tables.boms = [
      bom("A", { supersededById: "B" }),
      bom("B", { previousRevisionId: "A" }),
    ];
    state.fake.tables.bom_snapshots = [
      { id: "s1", tenantId: T, bomId: "A", trigger: "RELEASE", snapshotAt: "2026-11-01T00:00:00" },
      {
        id: "s2",
        tenantId: T,
        bomId: "B",
        trigger: "ECO_IMPLEMENT",
        snapshotAt: "2026-12-07T00:00:00",
      },
      // A manual baseline is not a release.
      { id: "s3", tenantId: T, bomId: "B", trigger: "MANUAL", snapshotAt: "2026-12-12T00:00:00" },
    ];
    const standings = await load([link("l1", "bom", "A")]);
    expect(standings.get("l1")).toEqual({ revisedAt: "2026-12-07T00:00:00", obsolete: false });
  });

  it("dates a package link by its latest item, and knows when any item is obsolete", async () => {
    state.fake.tables.share_packages = [{ id: "pk", tenantId: T, deletedAt: null }];
    state.fake.tables.share_package_items = [
      { id: "i1", tenantId: T, packageId: "pk", itemType: "file", itemId: "f1" },
      { id: "i2", tenantId: T, packageId: "pk", itemType: "file", itemId: "f2" },
    ];
    state.fake.tables.files = [
      file("f1", { releasedAt: "2026-12-01T00:00:00" }),
      file("f2", { releasedAt: "2026-12-09T00:00:00", lifecycleState: "Obsolete" }),
    ];
    const standings = await load([link("l1", "package", "pk")]);
    expect(standings.get("l1")).toEqual({ revisedAt: "2026-12-09T00:00:00", obsolete: true });
  });

  it("has nothing for a deleted package", async () => {
    state.fake.tables.share_packages = [
      { id: "pk", tenantId: T, deletedAt: "2026-12-01T00:00:00Z" },
    ];
    expect((await load([link("l1", "package", "pk")])).size).toBe(0);
  });

  it("never dates a release link", async () => {
    const standings = await load([link("l1", "release", "r1")]);
    expect(standings.get("l1")).toEqual({ revisedAt: null, obsolete: false });
  });
});
