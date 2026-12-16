import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * GET /api/parts/counts: the number beside each state filter in the parts
 * library. Counted under the same search and category as the list, never by
 * fetching rows, and never across tenants.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(state.user),
  hasPermission: () => true,
  PERMISSIONS: {},
}));

import { GET } from "./route";

const TENANT = "tenant-1";
let seq = 0;

function part(overrides: Record<string, unknown>) {
  seq += 1;
  return {
    id: `part-${seq}`,
    tenantId: TENANT,
    partNumber: `P-${seq}`,
    name: `Part ${seq}`,
    description: null,
    category: "PURCHASED",
    lifecycleState: "WIP",
    deletedAt: null,
    ...overrides,
  };
}

async function counts(query = "") {
  const res = await GET(new NextRequest(`http://localhost/api/parts/counts${query}`));
  return { status: res.status, body: await res.json() };
}

beforeEach(() => {
  seq = 0;
  state.user = { id: "user-1", tenantId: TENANT, role: { permissions: [] } };
  state.fake = createFakeSupabase({
    parts: [
      part({ lifecycleState: "WIP" }),
      part({ lifecycleState: "WIP", category: "MANUFACTURED" }),
      part({ lifecycleState: "Released", name: "M6 bolt" }),
      part({ lifecycleState: "Released", category: "MANUFACTURED" }),
      part({ lifecycleState: "Obsolete" }),
      part({ lifecycleState: "Released", deletedAt: "2026-12-01T00:00:00Z" }),
      part({ lifecycleState: "Released", tenantId: "tenant-2" }),
    ],
  });
});

describe("GET /api/parts/counts", () => {
  it("counts each state in the caller's library, leaving out deleted parts", async () => {
    const { status, body } = await counts();
    expect(status).toBe(200);
    expect(body).toEqual({
      all: 5,
      states: { WIP: 2, "In Review": 0, Released: 2, Obsolete: 1 },
    });
  });

  it("counts under the category filter", async () => {
    const { body } = await counts("?category=MANUFACTURED");
    expect(body.all).toBe(2);
    expect(body.states).toMatchObject({ WIP: 1, Released: 1, Obsolete: 0 });
  });

  it("refuses a caller without a session", async () => {
    state.user = null;
    const { status } = await counts();
    expect(status).toBe(401);
  });
});
