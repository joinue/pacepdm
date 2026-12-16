import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The rollup is a cost total, and the failure that matters is a total that is
 * short with nothing to say so. The fake caps each response at 1,000 rows and
 * refuses an `.in()` list too long for a URL, as PostgREST and the gateway do.
 */

const state: { fake: FakeSupabase; user: unknown } = {
  fake: createFakeSupabase(),
  user: null,
};

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const TENANT = "tenant-1";
const ROOT = "11111111-1111-4111-8111-111111111111";

function get(bomId = ROOT) {
  return GET(new NextRequest(`http://localhost/api/boms/${bomId}/rollup`), {
    params: Promise.resolve({ bomId }),
  });
}

function bom(id: string, overrides: Record<string, unknown> = {}) {
  return { id, name: id, revision: "A", tenantId: TENANT, deletedAt: null, ...overrides };
}

/** A BOM of `n` lines, each one of a distinct part priced at 2.00 in the library. */
function wideBom(n: number) {
  return createFakeSupabase({
    boms: [bom(ROOT)],
    bom_items: Array.from({ length: n }, (_, i) => ({
      id: `line-${i}`,
      bomId: ROOT,
      linkedBomId: null,
      partId: `part-${i}`,
      itemNumber: String(i + 1),
      partNumber: `P-${i}`,
      name: `Part ${i}`,
      quantity: 1,
      unit: "EA",
      unitCost: null,
      optionGroup: null,
      sortOrder: i,
    })),
    parts: Array.from({ length: n }, (_, i) => ({
      id: `part-${i}`,
      tenantId: TENANT,
      deletedAt: null,
      unitCost: 2,
      estimatedCost: null,
    })),
  });
}

beforeEach(() => {
  state.user = { id: "tu-1", tenantId: TENANT, role: { permissions: ["file.view"] } };
});

describe("GET /api/boms/[bomId]/rollup", () => {
  it("totals every line of a BOM longer than one PostgREST response", async () => {
    // 1,200 lines and 1,200 part ids: past the row cap and past what one
    // `.in()` URL can carry. An unpaged read stops at 1,000 lines.
    state.fake = wideBom(1200);
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.totalLineCount).toBe(1200);
    expect(body.itemsMissingCost).toBe(0);
    expect(body.totalCost).toBe(2400);
  });

  it("walks into a linked sub-assembly", async () => {
    state.fake = createFakeSupabase({
      boms: [bom(ROOT), bom("bom-sub")],
      bom_items: [
        {
          id: "line-sub",
          bomId: ROOT,
          linkedBomId: "bom-sub",
          partId: null,
          itemNumber: "1",
          partNumber: "SUB",
          name: "Sub-assembly",
          quantity: 2,
          unit: "EA",
          unitCost: null,
          optionGroup: null,
          sortOrder: 0,
        },
        {
          id: "line-leaf",
          bomId: "bom-sub",
          linkedBomId: null,
          partId: null,
          itemNumber: "1",
          partNumber: "LEAF",
          name: "Leaf",
          quantity: 3,
          unit: "EA",
          unitCost: 5,
          optionGroup: null,
          sortOrder: 0,
        },
      ],
      parts: [],
    });
    const body = await (await get()).json();
    // 2 sub-assemblies × 3 leaves × 5.00
    expect(body.totalCost).toBe(30);
  });

  it("does not roll up a BOM from another tenant", async () => {
    state.fake = createFakeSupabase({
      boms: [bom(ROOT, { tenantId: "tenant-2" })],
      bom_items: [],
      parts: [],
    });
    expect((await get()).status).toBe(404);
  });
});
