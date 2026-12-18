import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Building a release that failed to build at implement time (AUD-003 AUD-5).
 * Before this an implemented ECO with no release stayed that way for good:
 * implement cannot run twice, and nothing else made one.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | { id: string; tenantId: string; role: { permissions: string[] } },
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { POST } from "./route";

const TENANT = "tenant-a";
const ECO_ID = "e0e0e0e0-1111-4111-8111-000000000001";

const rebuild = () =>
  POST(new NextRequest(`http://localhost/api/ecos/${ECO_ID}/release`, { method: "POST" }), {
    params: Promise.resolve({ ecoId: ECO_ID }),
  });

const eco = (status: string) => ({
  id: ECO_ID,
  tenantId: TENANT,
  ecoNumber: "ECO-0042",
  title: "Bracket change",
  status,
  deletedAt: null,
});

beforeEach(() => {
  state.user = { id: "user-1", tenantId: TENANT, role: { permissions: ["eco.edit"] } };
  state.fake = createFakeSupabase({
    ecos: [eco("IMPLEMENTED")],
    eco_items: [],
    releases: [],
  });
});

describe("POST /api/ecos/[ecoId]/release", () => {
  it("builds the missing release, marked rebuilt, and records it on the ECO", async () => {
    const res = await rebuild();

    expect(res.status).toBe(200);
    expect(state.fake.rows("releases")).toHaveLength(1);
    expect(state.fake.rows("releases")[0].manifest).toMatchObject({
      rebuiltAt: expect.any(String),
    });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({
        action: "release.create",
        entityType: "eco",
        entityId: ECO_ID,
        details: expect.objectContaining({ rebuilt: true }),
      }),
    ]);
  });

  it("refuses an ECO that already has its release", async () => {
    state.fake.tables.releases = [{ id: "rel-1", tenantId: TENANT, ecoId: ECO_ID, manifest: {} }];
    expect((await rebuild()).status).toBe(409);
    expect(state.fake.rows("releases")).toHaveLength(1);
  });

  it("refuses an ECO that has not been implemented", async () => {
    state.fake.tables.ecos = [eco("APPROVED")];
    expect((await rebuild()).status).toBe(409);
    expect(state.fake.rows("releases")).toHaveLength(0);
  });

  it("is a 404 for another workspace's ECO", async () => {
    state.fake.tables.ecos = [{ ...eco("IMPLEMENTED"), tenantId: "tenant-b" }];
    expect((await rebuild()).status).toBe(404);
  });

  it("is a 403 without the permission to implement", async () => {
    state.user = { ...state.user!, role: { permissions: ["eco.view"] } };
    expect((await rebuild()).status).toBe(403);
  });
});
