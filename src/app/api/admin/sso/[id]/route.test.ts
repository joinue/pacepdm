import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Removing an SSO domain: only this workspace's, its upstream provider first,
 * and a provider that will not go is logged rather than keeping the row.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const sso = vi.hoisted(() => ({ deleteSupabaseSamlProvider: vi.fn() }));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/sso-admin", () => sso);

import { DELETE } from "./route";

const T = "tenant-1";
const MINE = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a01";
const THEIRS = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a02";
const admin = { id: "u-admin", tenantId: T, role: { permissions: [PERMISSIONS.ADMIN_SETTINGS] } };

const del = (id: string) =>
  DELETE(new NextRequest(`http://localhost/api/admin/sso/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  sso.deleteSupabaseSamlProvider.mockResolvedValue(undefined);
  state.user = admin;
  state.fake = createFakeSupabase({
    tenant_sso_domains: [
      { id: MINE, tenantId: T, domain: "acme.com", providerId: "prov-1", status: "active" },
      { id: THEIRS, tenantId: "tenant-2", domain: "other.com", providerId: null },
    ],
  });
});

describe("DELETE /api/admin/sso/[id]", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await del(MINE)).status).toBe(401);
  });

  it("refuses a caller without admin settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await del(MINE)).status).toBe(403);
    expect(state.fake.rows("tenant_sso_domains")).toHaveLength(2);
  });

  it("refuses an id that is not a UUID", async () => {
    expect((await del("not-a-uuid")).status).toBe(400);
  });

  it("answers another workspace's domain as not found, and keeps it", async () => {
    expect((await del(THEIRS)).status).toBe(404);
    expect(state.fake.rows("tenant_sso_domains").map((r) => r.id)).toContain(THEIRS);
  });

  it("removes the provider upstream, then the row, and records it", async () => {
    const res = await del(MINE);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(sso.deleteSupabaseSamlProvider).toHaveBeenCalledWith("prov-1");
    expect(state.fake.rows("tenant_sso_domains").map((r) => r.id)).toEqual([THEIRS]);
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "sso.domain.remove", tenantId: T }),
    ]);
  });

  it("still removes the row when the provider cleanup fails", async () => {
    sso.deleteSupabaseSamlProvider.mockRejectedValue(new Error("Supabase unreachable"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await del(MINE)).status).toBe(200);
    expect(state.fake.rows("tenant_sso_domains").map((r) => r.id)).toEqual([THEIRS]);
    spy.mockRestore();
  });
});
