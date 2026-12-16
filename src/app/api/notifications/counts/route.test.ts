import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The badges are counts, so the failure that matters is a count that stops
 * at PostgREST's 1,000-row cap. The database counts (migration 073); until
 * that is pasted, the route counts paged rows. Both paths are covered.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET } from "./route";

const TENANT = "tenant-1";
const USER = "user-1";
const MISSING = {
  data: null,
  error: { code: "PGRST202", message: "Could not find the function in the schema cache" },
};

const get = async () =>
  (await GET(new NextRequest("http://localhost/api/notifications/counts"))).json();

function unread(n: number, overrides: Record<string, unknown> = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `n-${overrides.type ?? "approval"}-${i}`,
    tenantId: TENANT,
    userId: USER,
    type: "approval",
    link: `/boms/b${i}`,
    isRead: false,
    ...overrides,
  }));
}

beforeEach(() => {
  state.user = { id: USER, tenantId: TENANT, role: { permissions: [] } };
  state.fake = createFakeSupabase({ notifications: [] });
});

describe("GET /api/notifications/counts", () => {
  it("counts in the database, mapping each link section to its category", async () => {
    state.fake.rpcResults.notification_unread_counts = {
      data: [
        { type: "approval", section: "/boms", count: 1500 },
        { type: "transition", section: "/vault", count: 2 },
        { type: "system", section: null, count: 3 },
      ],
      error: null,
    };
    const body = await get();
    expect(body.total).toBe(1505);
    expect(body.byType).toMatchObject({ approval: 1500, transition: 2, system: 3 });
    expect(body.byCategory).toMatchObject({ boms: 1500, vault: 2 });
    expect(state.fake.rpcCalls[0]).toEqual({
      fn: "notification_unread_counts",
      args: { p_tenant_id: TENANT, p_user_id: USER },
    });
  });

  it("counts paged rows past the 1,000-row cap until migration 073 is pasted", async () => {
    state.fake.rpcResults.notification_unread_counts = MISSING;
    state.fake.tables.notifications = [
      ...unread(1200),
      ...unread(5, { type: "transition", link: "/vault?fileId=f1" }),
      ...unread(4, { type: "approval", isRead: true }).map((r) => ({ ...r, id: `${r.id}-read` })),
      ...unread(3, { userId: "someone-else" }).map((r) => ({ ...r, id: `${r.id}-other` })),
    ];
    const body = await get();
    expect(body.total).toBe(1205);
    expect(body.byType).toMatchObject({ approval: 1200, transition: 5 });
    expect(body.byCategory).toMatchObject({ boms: 1200, vault: 5 });
  });

  it("fails on any other database error rather than showing zero", async () => {
    state.fake.rpcResults.notification_unread_counts = {
      data: null,
      error: { code: "57014", message: "statement timeout" },
    };
    const res = await GET(new NextRequest("http://localhost/api/notifications/counts"));
    expect(res.status).toBe(500);
  });
});
