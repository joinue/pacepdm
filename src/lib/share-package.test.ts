import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * What a package link hands over. Each item follows its own link's rule; the
 * cases worth pinning are the ones a recipient must never see wrongly: a file
 * in a folder the link's creator cannot open, another workspace's file, an
 * unreleased file on a released-only link, and a withdrawn one.
 */

const state: { fake: FakeSupabase } = { fake: createFakeSupabase() };
const buildPartPackage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/part-package", () => ({ buildPartPackage }));

import {
  loadSharePackage,
  packageContentsText,
  packageDocuments,
  packageSnapshot,
  packageZipFilename,
  resolveSharePackageItems,
  type ResolvedPackageItem,
} from "./share-package";

const T = "t1";
const file = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: T,
  name: `${id}.pdf`,
  fileType: "pdf",
  folderId: "open",
  currentVersion: 2,
  releasedVersion: 2,
  releasedAt: "2026-12-01T00:00:00",
  revision: "B",
  lifecycleState: "Released",
  deletedAt: null,
  ...over,
});
const version = (fileId: string, v: number, revision = "B") => ({
  id: `${fileId}-${v}`,
  fileId,
  version: v,
  storageKey: `vault/${fileId}-v${v}`,
  revision,
});
const canView = (folderId: string | null | undefined) => folderId !== "closed";
const resolve = (
  items: { itemType: "part" | "file" | "bom"; itemId: string }[],
  includeWip = false
) => resolveSharePackageItems(state.fake.client as never, T, items, { includeWip, canView });

beforeEach(() => {
  vi.clearAllMocks();
  state.fake = createFakeSupabase({
    share_packages: [],
    share_package_items: [],
    files: [],
    file_versions: [],
    boms: [],
  });
});

describe("loadSharePackage", () => {
  it("loads a package with its items in order, and not a deleted or foreign one", async () => {
    state.fake.tables.share_packages = [
      { id: "p1", tenantId: T, name: "RFQ", note: null, deletedAt: null },
      { id: "gone", tenantId: T, name: "Old", note: null, deletedAt: "2026-12-01T00:00:00Z" },
      { id: "theirs", tenantId: "t2", name: "Theirs", note: null, deletedAt: null },
    ];
    state.fake.tables.share_package_items = [
      { id: "i2", tenantId: T, packageId: "p1", itemType: "file", itemId: "f2", position: 1 },
      { id: "i1", tenantId: T, packageId: "p1", itemType: "part", itemId: "x", position: 0 },
    ];
    const loaded = await loadSharePackage(state.fake.client as never, T, "p1");
    expect(loaded?.pkg.name).toBe("RFQ");
    expect(loaded?.items.map((i) => i.id)).toEqual(["i1", "i2"]);
    expect(await loadSharePackage(state.fake.client as never, T, "gone")).toBeNull();
    expect(await loadSharePackage(state.fake.client as never, T, "theirs")).toBeNull();
  });
});

describe("resolveSharePackageItems", () => {
  it("hands over each file's released version", async () => {
    state.fake.tables.files = [
      file("f1", { currentVersion: 3, releasedVersion: 2, lifecycleState: "WIP" }),
    ];
    state.fake.tables.file_versions = [version("f1", 2, "B"), version("f1", 3, "C")];
    const [item] = await resolve([{ itemType: "file", itemId: "f1" }]);
    expect(item).toMatchObject({
      itemType: "file",
      file: { version: 2, revision: "B", isPreliminary: false, storageKey: "vault/f1-v2" },
    });
    // With work in progress, the newest, labelled.
    const [wip] = await resolve([{ itemType: "file", itemId: "f1" }], true);
    expect(wip).toMatchObject({ file: { version: 3, isPreliminary: true, releasedAt: null } });
  });

  it("keeps an unreleased or withdrawn file in the list, with nothing to hand over", async () => {
    state.fake.tables.files = [
      file("new", { releasedVersion: null, lifecycleState: "WIP" }),
      file("old", { lifecycleState: "Obsolete" }),
    ];
    const items = await resolve([
      { itemType: "file", itemId: "new" },
      { itemType: "file", itemId: "old" },
    ]);
    expect(
      items.map(
        (i) => i.itemType === "file" && [i.file.notReleased, i.file.withdrawn, i.file.storageKey]
      )
    ).toEqual([
      [true, undefined, undefined],
      [undefined, true, undefined],
    ]);
    expect(packageDocuments(items)).toEqual([]);
  });

  /** The recipient is not told that such a file exists. */
  it("leaves out a file the link's creator cannot open, another workspace's, and a deleted one", async () => {
    state.fake.tables.files = [
      file("hidden", { folderId: "closed" }),
      file("foreign", { tenantId: "t2" }),
      file("deleted", { deletedAt: "2026-12-01T00:00:00" }),
    ];
    state.fake.tables.file_versions = [
      version("hidden", 2),
      version("foreign", 2),
      version("deleted", 2),
    ];
    expect(
      await resolve([
        { itemType: "file", itemId: "hidden" },
        { itemType: "file", itemId: "foreign" },
        { itemType: "file", itemId: "deleted" },
      ])
    ).toEqual([]);
  });

  it("resolves a part by its own rule, with the link's options, and skips one that is gone", async () => {
    buildPartPackage.mockImplementation(async (_db, _t, partId) =>
      partId === "p1" ? { partId: "p1", partNumber: "RVW-1001", revision: "C", files: [] } : null
    );
    const items = await resolve(
      [
        { itemType: "part", itemId: "p1" },
        { itemType: "part", itemId: "gone" },
      ],
      true
    );
    expect(items).toHaveLength(1);
    expect(buildPartPackage).toHaveBeenCalledWith(expect.anything(), T, "p1", {
      includeWip: true,
      canView,
    });
  });

  it("shows a BOM's released revision, and says when there is none", async () => {
    const bom = (id: string, status: string) => ({
      id,
      tenantId: T,
      name: "Frame",
      revision: "A",
      status,
      previousRevisionId: null,
      supersededById: null,
      deletedAt: null,
      createdAt: "2026-01-01T00:00:00",
    });
    state.fake.tables.boms = [bom("b1", "RELEASED"), bom("b2", "DRAFT")];
    state.fake.tables.bom_items = [];
    const items = await resolve([
      { itemType: "bom", itemId: "b1" },
      { itemType: "bom", itemId: "b2" },
    ]);
    expect(
      items.map((i) => i.itemType === "bom" && [i.bom.revision?.id ?? null, !!i.bom.notReleased])
    ).toEqual([
      ["b1", false],
      [null, true],
    ]);
  });
});

describe("what the package hands over, and says it handed over", () => {
  const items: ResolvedPackageItem[] = [
    {
      itemType: "part",
      itemId: "p1",
      part: {
        partId: "p1",
        partNumber: "RVW-1001",
        name: "Bracket",
        revision: "C",
        files: [
          {
            fileId: "d1",
            fileName: "bracket.pdf",
            fileType: "pdf",
            role: "DRAWING",
            isPrimary: true,
            version: 4,
            revision: "C",
            storageKey: "vault/d1",
            isPreliminary: false,
            lifecycleState: "Released",
            releasedAt: null,
          },
        ],
      } as never,
    },
    {
      itemType: "file",
      itemId: "f1",
      file: {
        fileId: "f1",
        fileName: "spec.pdf",
        fileType: "pdf",
        storageKey: "vault/f1",
        version: 2,
        revision: "B",
        isPreliminary: true,
        releasedAt: null,
      },
    },
    {
      itemType: "file",
      itemId: "f2",
      file: {
        fileId: "f2",
        fileName: "draft.pdf",
        fileType: "pdf",
        isPreliminary: false,
        releasedAt: null,
        notReleased: true,
      },
    },
  ];

  it("serves every part document and every file with a version, and nothing else", () => {
    expect(packageDocuments(items).map((d) => d.fileId)).toEqual(["d1", "f1"]);
  });

  it("lists every item in the contents sheet, preliminary and unavailable ones said so", () => {
    const text = packageContentsText("Bracket RFQ", items, new Date("2026-12-18T00:00:00Z"));
    expect(text).toContain("RVW-1001 rev C: Bracket");
    expect(text).toContain("bracket.pdf, rev C, version 4");
    expect(text).toContain("PRELIMINARY spec.pdf, rev B, version 2");
    expect(text).toContain("draft.pdf: not released yet, not included");
    expect(text).toContain("Generated 2026-12-18T00:00:00.000Z");
  });

  it("records what each item showed, for the audit row", () => {
    expect(packageSnapshot(items)).toEqual([
      {
        type: "part",
        partNumber: "RVW-1001",
        revision: "C",
        documents: [{ name: "bracket.pdf", revision: "C", version: 4, preliminary: false }],
      },
      { type: "file", name: "spec.pdf", revision: "B", version: 2, preliminary: true },
      {
        type: "file",
        name: "draft.pdf",
        revision: null,
        version: null,
        preliminary: false,
        notReleased: true,
      },
    ]);
  });

  it("names the archive safely", () => {
    expect(packageZipFilename("Bracket RFQ / Acme")).toBe("Bracket_RFQ_Acme.zip");
    expect(packageZipFilename("///")).toBe("package.zip");
  });
});
