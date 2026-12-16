import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Per-record badges. The database counts (migration 073); until that is
 * pasted, the route counts paged rows. The prefix matches literally on both
 * paths: `_` is not a wildcard.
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

const get = async (prefix?: string) => {
  const qs = prefix === undefined ? "" : `?prefix=${encodeURIComponent(prefix)}`;
  return (
    await GET(new NextRequest(`http://localhost/api/notifications/counts-by-ref${qs}`))
  ).json();
};

function row(id: string, refId: string | null, link: string, overrides = {}) {
  return {
    id,
    tenantId: TENANT,
    userId: USER,
    type: "approval",
    isRead: false,
    refId,
    link,
    ...overrides,
  };
}

beforeEach(() => {
  state.user = { id: USER, tenantId: TENANT, role: { permissions: [] } };
  state.fake = createFakeSupabase({ notifications: [] });
});

describe("GET /api/notifications/counts-by-ref", () => {
  it("reads every record's count from the database, past one response", async () => {
    // More records with unread activity than one PostgREST response carries.
    state.fake.rpcResults.notification_unread_counts_by_ref = {
      data: Array.from({ length: 1100 }, (_, i) => ({ refId: `bom-${i}`, count: 2 })),
      error: null,
    };
    const body = await get("/boms/");
    expect(Object.keys(body.counts)).toHaveLength(1100);
    expect(body.counts["bom-1099"]).toBe(2);
    expect(state.fake.rpcCalls[0]).toEqual({
      fn: "notification_unread_counts_by_ref",
      args: { p_tenant_id: TENANT, p_user_id: USER, p_link_prefix: "/boms/" },
    });
  });

  it("passes no prefix as null", async () => {
    state.fake.rpcResults.notification_unread_counts_by_ref = { data: [], error: null };
    await get();
    expect(state.fake.rpcCalls[0].args).toMatchObject({ p_link_prefix: null });
  });

  it("counts paged rows until migration 073 is pasted, matching the prefix literally", async () => {
    state.fake.rpcResults.notification_unread_counts_by_ref = MISSING;
    state.fake.tables.notifications = [
      ...Array.from({ length: 1200 }, (_, i) => row(`n${i}`, `bom-${i % 2}`, `/boms/bom-${i % 2}`)),
      row("odd", "x", "/b_ms/x"),
      row("loose", "y", "/bxms/y"), // would match "/b_ms/" if `_` were a wildcard
      row("read", "bom-0", "/boms/bom-0", { isRead: true }),
      row("noref", null, "/boms/bom-0"),
    ];
    expect((await get("/boms/")).counts).toEqual({ "bom-0": 600, "bom-1": 600 });
    expect((await get("/b_ms/")).counts).toEqual({ x: 1 });
  });
});
