import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The BOM list derives `usedIn` (which BOMs use this one) from every current
 * BOM. A list cut short does not just end early: a sub-assembly whose parent
 * was cut off has no parents and is shown as a top-level product. The fake
 * caps each response at 1,000 rows, as PostgREST does, and ignores column
 * lists, so the embedded `part` is seeded onto each row.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { GET } from "./route";

const TENANT = "tenant-1";

function bom(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `bom-${String(i).padStart(4, "0")}`,
    tenantId: TENANT,
    name: `ASSY-${i}`,
    revision: "A",
    status: "DRAFT",
    deletedAt: null,
    supersededById: null,
    previousRevisionId: null,
    thumbnailKey: null,
    createdAt: new Date(Date.UTC(2026, 0, 1) - i * 60_000).toISOString(),
    part: null,
    ...overrides,
  };
}

const list = async () =>
  (await (await GET(new NextRequest("http://localhost/api/boms"))).json()) as Array<{
    id: string;
    usedIn: Array<{ id: string }>;
  }>;

beforeEach(() => {
  state.user = { id: "user-1", tenantId: TENANT, role: { permissions: [] } };
});

describe("GET /api/boms", () => {
  it("lists every current BOM, past the old cap of 500 and the row cap of 1,000", async () => {
    state.fake = createFakeSupabase({
      boms: Array.from({ length: 1200 }, (_, i) => bom(i)),
      bom_items: [],
    });
    expect(await list()).toHaveLength(1200);
  });

  it("keeps a sub-assembly under a parent that sorts past the 500th BOM", async () => {
    // The parent is the oldest BOM, so newest-first it is the 600th.
    const boms = Array.from({ length: 600 }, (_, i) => bom(i));
    const parent = boms[599];
    const child = boms[0];
    state.fake = createFakeSupabase({
      boms,
      bom_items: [
        { id: "line-1", bomId: parent.id, linkedBomId: child.id, partNumber: child.name },
      ],
    });
    const rows = await list();
    const childRow = rows.find((r) => r.id === child.id)!;
    expect(childRow.usedIn.map((p) => p.id)).toEqual([parent.id]);
  });

  it("leaves out deleted and superseded BOMs", async () => {
    state.fake = createFakeSupabase({
      boms: [
        bom(1),
        bom(2, { deletedAt: "2026-12-01T00:00:00Z" }),
        bom(3, { supersededById: "bom-0001" }),
      ],
      bom_items: [],
    });
    expect((await list()).map((r) => r.id)).toEqual(["bom-0001"]);
  });
});
