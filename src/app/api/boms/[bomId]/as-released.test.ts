import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { parseCsv } from "@/lib/csv";

/**
 * A released BOM shows what it was released with.
 *
 * A part line stores no revision, so a released BOM's table and export showed
 * each part's revision as it is today. Release a child part at a new revision
 * and its parent, released earlier, changed under the reader. The baseline
 * captured at release holds the answer; the table and the export read it.
 */

const state: { fake: FakeSupabase } = { fake: createFakeSupabase() };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () =>
    Promise.resolve({ id: "u1", tenantId: "t1", role: { permissions: ["file.view"] } }),
}));
vi.mock("@/lib/thumbnails", () => ({
  signThumbnailUrls: async () => new Map(),
  withThumbnailUrl: <T>(row: T) => ({ ...row, thumbnailUrl: null }),
}));
vi.mock("@/lib/bom-line-cost", () => ({
  loadPartCostFacts: async () => new Map(),
  resolveLineCost: () => ({ unitCost: null, costBasis: null }),
  resolveLineVendor: () => ({ vendor: null, vendorIsOverride: false }),
}));
vi.mock("@/lib/bom-revision-links", () => ({
  currentRevisionsOf: async () => new Map(),
  assemblyBomsForParts: async () => new Map(),
}));

import { GET as getItems } from "./items/route";
import { GET as exportBom } from "./export/route";

const BOM = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ bomId: BOM }) };

/** The child part was released at Z after the parent BOM was released with R2. */
function seed(status: string) {
  state.fake = createFakeSupabase({
    boms: [
      { id: BOM, tenantId: "t1", name: "Frame assembly", revision: "A", status, deletedAt: null },
    ],
    bom_items: [
      {
        id: "line-1",
        bomId: BOM,
        itemNumber: "001",
        partId: "p1",
        partNumber: "RVW-1001",
        name: "Bracket",
        quantity: 2,
        unit: "EA",
        linkedBomId: null,
        file: null,
        linkedBom: null,
        part: {
          id: "p1",
          partNumber: "RVW-1001",
          name: "Bracket",
          category: "PART",
          revision: "Z",
          lifecycleState: "Released",
          unit: "EA",
        },
      },
    ],
    bom_snapshots: [
      {
        id: "s-manual",
        tenantId: "t1",
        bomId: BOM,
        trigger: "MANUAL",
        snapshotAt: "2026-12-20T00:00:00.000Z",
        items: [{ id: "line-1", part: { revision: "Z" } }],
      },
      {
        id: "s-release",
        tenantId: "t1",
        bomId: BOM,
        trigger: "RELEASE",
        snapshotAt: "2026-12-16T09:39:19.000Z",
        items: [{ id: "line-1", part: { revision: "R2" } }],
      },
    ],
  });
}

const items = async () =>
  (await (
    await getItems(new NextRequest(`http://localhost/api/boms/${BOM}/items`), params)
  ).json()) as Array<Record<string, unknown>>;
const exported = async () => {
  const res = await exportBom(new NextRequest(`http://localhost/api/boms/${BOM}/export`), params);
  const [header, ...rows] = parseCsv(await res.text());
  return {
    disposition: res.headers.get("Content-Disposition") ?? "",
    row: Object.fromEntries(header.map((h, i) => [h, rows[0][i]])),
  };
};

beforeEach(() => seed("RELEASED"));

describe("the items of a released BOM", () => {
  it("carry the revision each part was released with, beside what it is now", async () => {
    const [line] = await items();

    expect(line.asReleased).toEqual({
      partRevision: "R2",
      snapshotAt: "2026-12-16T09:39:19.000Z",
    });
    expect((line.part as { revision: string }).revision).toBe("Z");
  });

  it("answer from the baseline captured at release, not a later manual one", async () => {
    const [line] = await items();
    expect((line.asReleased as { partRevision: string }).partRevision).toBe("R2");
  });

  it("say the same on an obsolete BOM", async () => {
    seed("OBSOLETE");
    expect((await items())[0].asReleased).toMatchObject({ partRevision: "R2" });
  });

  it("show live values, as before, on a BOM that is not released", async () => {
    seed("DRAFT");
    expect((await items())[0]).not.toHaveProperty("asReleased");
  });

  it("show live values when no baseline was captured at release", async () => {
    state.fake.tables.bom_snapshots = [];
    expect((await items())[0]).not.toHaveProperty("asReleased");
  });
});

describe("the export of a released BOM", () => {
  it("writes the as-released revision, with the current one in its own column", async () => {
    const { row } = await exported();

    expect(row["Part Rev"]).toBe("R2");
    expect(row["Current Rev"]).toBe("Z");
  });

  it("states the BOM's status and release date, in the file and in its name", async () => {
    const { row, disposition } = await exported();

    expect(row["BOM Status"]).toBe("Released");
    expect(row["BOM Released"]).toBe("2026-12-16");
    expect(disposition).toContain('filename="Frame assembly Rev A (Released 2026-12-16).csv"');
  });

  it("is unchanged for a BOM still being worked on", async () => {
    seed("DRAFT");
    const { row, disposition } = await exported();

    expect(row["Part Rev"]).toBe("Z");
    expect(row).not.toHaveProperty("Current Rev");
    expect(disposition).toContain('filename="Frame assembly Rev A.csv"');
  });
});
