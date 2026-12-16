import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * What an approver reads before approving: which BOMs this ECO's parts land
 * on. The rules pinned here are the ones that make that list honest: only
 * the caller's BOMs, only BOMs in effect (a retired revision is the record of
 * what was built, not somewhere a change lands), and each line's cost
 * resolved the way the BOM itself shows it.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const T = "tenant-1";
const ECO = "11111111-1111-4111-8111-111111111111";
const THEIR_ECO = "22222222-2222-4222-8222-222222222222";

const get = (ecoId = ECO) =>
  GET(new NextRequest(`http://localhost/api/ecos/${ecoId}/bom-impact`), {
    params: Promise.resolve({ ecoId }),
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
const part = {
  id: "part-screw",
  partNumber: "SCR-1",
  name: "Screw",
  revision: "A",
  deletedAt: null,
};

beforeEach(() => {
  state.user = { id: "u1", tenantId: T, role: { permissions: ["file.view"] } };
  const frameB = bom("frame-b", { revision: "B" });
  const frameA = bom("frame-a", { supersededById: "frame-b" });
  const theirs = bom("their-bom", { tenantId: "tenant-OTHER" });
  const line = (id: string, b: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
    id,
    bomId: b.id,
    itemNumber: id,
    quantity: 2,
    unitCost: null,
    partId: part.id,
    part,
    bom: b,
    ...over,
  });
  state.fake = createFakeSupabase({
    ecos: [
      { id: ECO, tenantId: T, deletedAt: null },
      { id: THEIR_ECO, tenantId: "tenant-OTHER", deletedAt: null },
    ],
    eco_items: [{ id: "ei-1", ecoId: ECO, partId: part.id, fromRevision: "A", toRevision: "B" }],
    bom_items: [
      line("010", frameB),
      line("020", frameB, { partId: "part-other", part: { ...part, id: "part-other" } }),
      line("010-old", frameA),
      line("030", theirs),
    ],
    parts: [{ id: part.id, tenantId: T, unitCost: 0.25, estimatedCost: null }],
    part_vendors: [],
  });
});

describe("GET /api/ecos/[ecoId]/bom-impact", () => {
  it("lists only this tenant's BOMs in effect, with the planned revision change", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.summary).toEqual({ totalBoms: 1, totalItemsAffected: 1 });
    expect(body.affectedBoms[0]).toMatchObject({
      bomId: "frame-b",
      totalItems: 2,
      affectedItems: [{ itemNumber: "010", currentRevision: "A", toRevision: "B", quantity: 2 }],
    });
  });

  it("reports each line's cost the way the BOM shows it: the part's, when the line has none", async () => {
    const body = await (await get()).json();
    expect(body.affectedBoms[0].affectedItems[0].unitCost).toBe(0.25);
  });

  it("is a 404 for another tenant's ECO", async () => {
    expect((await get(THEIR_ECO)).status).toBe(404);
  });

  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });
});
