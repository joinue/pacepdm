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
    fileId: `file-${i}`,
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
    // Each BOM's file is the drawing of its own assembly part.
    part_files: boms.map((b, i) => ({
      id: `link-${i}`,
      fileId: b.fileId,
      partId: `assy-part-${i}`,
      part: assemblyPart(i),
    })),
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
