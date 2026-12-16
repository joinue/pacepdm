import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * GET /api/parts: the library's list. It returns a page and the total, so
 * the view can say "Showing 200 of 3,412" and load more, rather than ending
 * at 200 with nothing on screen to say so. The fake caps each response at
 * 1,000 rows, as PostgREST does.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({
  getApiTenantUser: () => Promise.resolve(state.user),
  hasPermission: () => true,
  PERMISSIONS: { FILE_EDIT: "file.edit" },
}));

import { GET } from "./route";

const TENANT = "tenant-1";

function part(i: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `part-${String(i).padStart(5, "0")}`,
    tenantId: TENANT,
    partNumber: `P-${String(i).padStart(5, "0")}`,
    name: `Part ${i}`,
    category: "PURCHASED",
    lifecycleState: "WIP",
    deletedAt: null,
    thumbnailKey: null,
    ...overrides,
  };
}

async function list(query = "") {
  const res = await GET(new NextRequest(`http://localhost/api/parts${query}`));
  return (await res.json()) as { parts: Array<{ id: string }>; total: number };
}

beforeEach(() => {
  state.user = { id: "user-1", tenantId: TENANT, role: { permissions: [] } };
  state.fake = createFakeSupabase({
    parts: Array.from({ length: 2500 }, (_, i) => part(i)),
  });
});

describe("GET /api/parts", () => {
  it("returns the first page and how many parts there are in all", async () => {
    const body = await list();
    expect(body.parts).toHaveLength(200);
    expect(body.total).toBe(2500);
  });

  it("returns as many as the limit asks for, past the 1,000-row cap", async () => {
    const body = await list("?limit=1400");
    expect(body.parts).toHaveLength(1400);
    expect(new Set(body.parts.map((p) => p.id)).size).toBe(1400);
    expect(body.total).toBe(2500);
  });

  it("stops at the total when the limit is larger", async () => {
    const body = await list("?limit=5000");
    expect(body.parts).toHaveLength(2500);
  });

  it("counts only what the filters match, and leaves out deleted parts", async () => {
    state.fake.tables.parts.push(
      part(9001, { category: "MACHINED" }),
      part(9002, { category: "MACHINED", deletedAt: "2026-12-01T00:00:00Z" })
    );
    const body = await list("?category=MACHINED");
    expect(body.total).toBe(1);
    expect(body.parts.map((p) => p.id)).toEqual(["part-09001"]);
  });

  it("falls back to one page for a limit that is not a number", async () => {
    expect((await list("?limit=lots")).parts).toHaveLength(200);
  });
});

describe("GET /api/parts sorting", () => {
  it("accepts a column it knows", async () => {
    const res = await GET(new NextRequest("http://localhost/api/parts?sort=unitCost&dir=desc"));
    expect(res.status).toBe(200);
  });

  it("refuses a column it does not, rather than passing it to the database", async () => {
    const res = await GET(new NextRequest("http://localhost/api/parts?sort=tenantId"));
    expect(res.status).toBe(400);
  });
});
