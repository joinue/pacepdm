import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Where-used on a part lists the BOMs that use it now: this tenant's, not
 * deleted, and not retired. A superseded revision is the record of what was
 * built; listing it beside its successor showed every assembly once per
 * revision.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const T = "tenant-1";
const PART = "11111111-1111-4111-8111-111111111111";

const get = (partId = PART) =>
  GET(new NextRequest(`http://localhost/api/parts/${partId}`), {
    params: Promise.resolve({ partId }),
  });

const bom = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: id,
  revision: "A",
  status: "RELEASED",
  tenantId: T,
  deletedAt: null,
  supersededById: null,
  ...over,
});

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.view"] } };
  const line = (id: string, b: Record<string, unknown>) => ({
    id,
    partId: PART,
    bomId: b.id,
    itemNumber: "1",
    name: "Screw",
    quantity: 4,
    unit: "EA",
    bom: b,
  });
  state.fake = createFakeSupabase({
    parts: [{ id: PART, tenantId: T, partNumber: "SCR-1", deletedAt: null, thumbnailKey: null }],
    bom_items: [
      line("l-current", bom("frame-b", { revision: "B" })),
      line("l-retired", bom("frame-a", { supersededById: "frame-b" })),
      line("l-deleted", bom("gone", { deletedAt: "2026-12-01T00:00:00Z" })),
      line("l-theirs", bom("theirs", { tenantId: "tenant-OTHER" })),
    ],
    part_vendors: [],
    part_files: [],
    eco_items: [],
  });
});

describe("GET /api/parts/[partId] — where-used", () => {
  it("lists only this tenant's BOMs in effect", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.whereUsed.map((w: { bomId: string }) => w.bomId)).toEqual(["frame-b"]);
  });

  it("is a 404 for a part that is not the caller's", async () => {
    state.user = { id: "u2", tenantId: "tenant-OTHER", role: { permissions: ["file.view"] } };
    expect((await get()).status).toBe(404);
  });
});
