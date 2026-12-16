import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createFakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { getFileWhereUsed, getPartWhereUsed } from "@/lib/where-used";

/**
 * Where-used is the question asked before every revision, so a list that
 * quietly ends is a wrong answer, not a short one. The fake caps a response
 * at 1,000 rows and refuses an `.in()` list too long for a URL, as PostgREST
 * and the gateway do. It ignores column lists, so the embedded `bom`, `file`
 * and `part` objects are seeded onto the rows directly.
 */

const TENANT = "tenant-1";
const PART = "part-fastener";

function bom(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `bom-${i}`,
    name: `ASSY-${i}`,
    revision: "A",
    status: "DRAFT",
    tenantId: TENANT,
    deletedAt: null,
    // The part this BOM builds: the assembly itself.
    partId: `assy-part-${i}`,
    supersededById: null,
    ...overrides,
  };
}

function assemblyPart(i: number) {
  return {
    id: `assy-part-${i}`,
    partNumber: `ASSY-${i}`,
    name: `Assembly ${i}`,
    revision: "A",
    lifecycleState: "WIP",
    category: "ASSEMBLY",
    tenantId: TENANT,
    deletedAt: null,
  };
}

/** A fastener on one line of each of `n` assembly BOMs. */
function fastenerOnAssemblies(n: number) {
  const boms = Array.from({ length: n }, (_, i) => bom(i));
  return createFakeSupabase({
    boms,
    bom_items: boms.map((b, i) => ({
      id: `line-${i}`,
      bomId: b.id,
      partId: PART,
      quantity: 4,
      unit: "EA",
      bom: b,
    })),
    // Each BOM builds its own assembly part (`boms.partId`).
    parts: boms.map((_, i) => assemblyPart(i)),
    part_files: [],
    eco_items: [],
  });
}

const client = (fake: ReturnType<typeof createFakeSupabase>) =>
  fake.client as unknown as SupabaseClient;

describe("getPartWhereUsed", () => {
  it("lists every BOM a part is on, past one PostgREST response", async () => {
    const fake = fastenerOnAssemblies(1500);
    const result = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(result.boms).toHaveLength(1500);
  });

  it("walks up to every parent assembly, past the row cap and the URL limit", async () => {
    // 1,200 BOMs means 1,200 ids in each `.in()` of the walk: more than one
    // response and more than one URL can carry.
    const fake = fastenerOnAssemblies(1200);
    const result = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(result.parentParts).toHaveLength(1200);
    expect(result.parentParts.every((p) => p.depth === 1)).toBe(true);
  });

  it("leaves out BOMs from another tenant and deleted BOMs", async () => {
    const fake = fastenerOnAssemblies(3);
    const lines = fake.rows("bom_items");
    lines[1].bom = { ...(lines[1].bom as object), tenantId: "tenant-2" };
    lines[2].bom = { ...(lines[2].bom as object), deletedAt: "2026-12-01T00:00:00Z" };
    const result = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(result.boms.map((b) => b.bomId)).toEqual(["bom-0"]);
  });

  it("fails rather than reporting a part as used nowhere when a read fails", async () => {
    const fake = fastenerOnAssemblies(2);
    const failing = {
      from(table: string) {
        if (table !== "bom_items") return fake.client.from(table);
        const builder = {
          select: () => builder,
          eq: () => builder,
          order: () => builder,
          range: () => Promise.resolve({ data: null, error: { message: "statement timeout" } }),
        };
        return builder;
      },
    };
    await expect(
      getPartWhereUsed(failing as unknown as SupabaseClient, TENANT, PART)
    ).rejects.toThrow("statement timeout");
  });
});

describe("getFileWhereUsed", () => {
  it("lists every BOM line that references a file, past one PostgREST response", async () => {
    const boms = Array.from({ length: 1100 }, (_, i) => bom(i));
    const fake = createFakeSupabase({
      boms: [],
      bom_items: boms.map((b, i) => ({
        id: `line-${i}`,
        bomId: b.id,
        fileId: "file-shared",
        quantity: 1,
        unit: "EA",
        bom: b,
      })),
      part_files: [],
      eco_items: [],
    });
    const result = await getFileWhereUsed(client(fake), TENANT, "file-shared");
    expect(result.boms).toHaveLength(1100);
  });
});

/**
 * The walk used to follow `boms.fileId`, a link nothing sets, so where-used
 * never reached a parent assembly. It follows the part each BOM builds and
 * the sub-assembly lines between BOMs.
 */
describe("getPartWhereUsed — parent assemblies", () => {
  const part = (id: string, partNumber: string) => ({ ...assemblyPart(0), id, partNumber });
  const line = (id: string, bomId: string, extra: Record<string, unknown>) => ({
    id,
    bomId,
    partId: null,
    linkedBomId: null,
    quantity: 1,
    unit: "EA",
    ...extra,
  });

  it("climbs through a sub-assembly to the assembly above it", async () => {
    // fastener → BRACKET (bom-sub builds it) → FRAME (bom-top carries bom-sub as a line)
    const sub = bom(1, { id: "bom-sub", partId: "p-bracket" });
    const top = bom(2, { id: "bom-top", partId: "p-frame" });
    const fake = createFakeSupabase({
      boms: [sub, top],
      parts: [part("p-bracket", "BRACKET"), part("p-frame", "FRAME")],
      bom_items: [
        line("l1", "bom-sub", { partId: PART, bom: sub }),
        line("l2", "bom-top", { linkedBomId: "bom-sub", bom: top }),
      ],
      part_files: [],
      eco_items: [],
    });

    const { parentParts } = await getPartWhereUsed(client(fake), TENANT, PART);

    expect(parentParts.map((p) => [p.partNumber, p.depth])).toEqual([
      ["BRACKET", 1],
      ["FRAME", 2],
    ]);
  });

  it("also climbs when the assembly is listed above as an ordinary part line", async () => {
    const sub = bom(1, { id: "bom-sub", partId: "p-bracket" });
    const top = bom(2, { id: "bom-top", partId: "p-frame" });
    const fake = createFakeSupabase({
      boms: [sub, top],
      parts: [part("p-bracket", "BRACKET"), part("p-frame", "FRAME")],
      bom_items: [
        line("l1", "bom-sub", { partId: PART, bom: sub }),
        line("l2", "bom-top", { partId: "p-bracket", bom: top }),
      ],
      part_files: [],
      eco_items: [],
    });

    const { parentParts } = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(parentParts.map((p) => p.partNumber)).toEqual(["BRACKET", "FRAME"]);
  });

  it("ends a loop instead of following it round", async () => {
    // bom-a carries bom-b and bom-b carries bom-a: bad data, not a hang.
    const a = bom(1, { id: "bom-a", partId: "p-a" });
    const b = bom(2, { id: "bom-b", partId: "p-b" });
    const fake = createFakeSupabase({
      boms: [a, b],
      parts: [part("p-a", "A-ASSY"), part("p-b", "B-ASSY")],
      bom_items: [
        line("l1", "bom-a", { partId: PART, bom: a }),
        line("l2", "bom-b", { linkedBomId: "bom-a", bom: b }),
        line("l3", "bom-a", { linkedBomId: "bom-b", bom: a }),
      ],
      part_files: [],
      eco_items: [],
    });

    const { parentParts } = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(parentParts.map((p) => p.partNumber).sort()).toEqual(["A-ASSY", "B-ASSY"]);
  });

  it("marks the revisions nobody builds from, so the list can lead with the rest", async () => {
    const old = bom(1, { id: "bom-old", revision: "R2", supersededById: "bom-new" });
    const current = bom(2, { id: "bom-new", revision: "R3" });
    const dead = bom(3, { id: "bom-dead", status: "OBSOLETE" });
    const fake = createFakeSupabase({
      boms: [old, current, dead],
      parts: [],
      bom_items: [old, current, dead].map((b, i) => line(`l${i}`, b.id, { partId: PART, bom: b })),
      part_files: [],
      eco_items: [],
    });

    const { boms } = await getPartWhereUsed(client(fake), TENANT, PART);
    expect(Object.fromEntries(boms.map((b) => [b.bomId, b.superseded]))).toEqual({
      "bom-old": true,
      "bom-new": false,
      "bom-dead": true,
    });
  });
});

/** A drawing is rarely a BOM line itself: it is used wherever its part is. */
describe("getFileWhereUsed — through the file's parts", () => {
  it("lists the BOMs that carry a part the file is linked to, naming the part", async () => {
    const frame = bom(1, { id: "bom-frame", name: "Frame assembly", revision: "R2" });
    const fake = createFakeSupabase({
      boms: [frame],
      bom_items: [
        {
          id: "l1",
          bomId: "bom-frame",
          partId: "p-bracket",
          fileId: null,
          quantity: 2,
          unit: "EA",
          bom: frame,
        },
      ],
      part_files: [
        {
          id: "pf1",
          fileId: "file-drawing",
          partId: "p-bracket",
          part: { ...assemblyPart(0), id: "p-bracket", partNumber: "RVW-1001" },
        },
      ],
      eco_items: [],
    });

    const result = await getFileWhereUsed(client(fake), TENANT, "file-drawing");

    expect(result.boms).toEqual([]);
    expect(result.partBoms).toEqual([
      expect.objectContaining({
        bomId: "bom-frame",
        bomName: "Frame assembly",
        bomRevision: "R2",
        viaPartNumber: "RVW-1001",
        superseded: false,
      }),
    ]);
  });
});
