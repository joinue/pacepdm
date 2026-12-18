import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Activating SSO on a verified domain. What is pinned: only a verified (or
 * previously failed) domain of this workspace, never twice; a refused IdP
 * metadata parks the row in `error` and says why; a provider created upstream
 * but not recorded here says so without the database's text.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const sso = vi.hoisted(() => ({ createSupabaseSamlProvider: vi.fn() }));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/sso-admin", () => sso);

import { POST } from "./route";

const T = "tenant-1";
const VERIFIED = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a01";
const PENDING = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a02";
const ACTIVE = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a03";
const THEIRS = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a04";
const admin = { id: "u-admin", tenantId: T, role: { permissions: [PERMISSIONS.ADMIN_SETTINGS] } };
const metadata = { metadataUrl: "https://idp.acme.com/metadata" };

const activate = (id: string, body: unknown = metadata) =>
  POST(
    new NextRequest(`http://localhost/api/admin/sso/${id}/activate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );

const READ_AT = "2026-12-17T09:00:00.123456+00:00";

const row = (id: string) => state.fake.rows("tenant_sso_domains").find((r) => r.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  sso.createSupabaseSamlProvider.mockResolvedValue({ id: "prov-new" });
  state.user = admin;
  state.fake = createFakeSupabase({
    tenant_sso_domains: [
      {
        id: VERIFIED,
        tenantId: T,
        domain: "acme.com",
        status: "verified",
        providerId: null,
        updatedAt: READ_AT,
      },
      {
        id: PENDING,
        tenantId: T,
        domain: "pending.com",
        status: "pending_verification",
        providerId: null,
        updatedAt: READ_AT,
      },
      { id: ACTIVE, tenantId: T, domain: "live.com", status: "error", providerId: "prov-old" },
      {
        id: THEIRS,
        tenantId: "tenant-2",
        domain: "other.com",
        status: "verified",
        providerId: null,
        updatedAt: READ_AT,
      },
    ],
  });
});

describe("POST /api/admin/sso/[id]/activate", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await activate(VERIFIED)).status).toBe(401);
  });

  it("refuses a caller without admin settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await activate(VERIFIED)).status).toBe(403);
  });

  it("refuses a body with no metadata", async () => {
    expect((await activate(VERIFIED, {})).status).toBe(400);
    expect(sso.createSupabaseSamlProvider).not.toHaveBeenCalled();
  });

  it("answers another workspace's domain as not found", async () => {
    expect((await activate(THEIRS)).status).toBe(404);
    expect(sso.createSupabaseSamlProvider).not.toHaveBeenCalled();
  });

  it("refuses a domain not yet verified", async () => {
    const res = await activate(PENDING);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/must be verified first/);
  });

  it("refuses a domain that already has a provider", async () => {
    expect((await activate(ACTIVE)).status).toBe(409);
    expect(sso.createSupabaseSamlProvider).not.toHaveBeenCalled();
  });

  it("creates the provider for the domain and marks it active", async () => {
    const res = await activate(VERIFIED);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "active", providerId: "prov-new" });
    expect(sso.createSupabaseSamlProvider).toHaveBeenCalledWith({
      metadataUrl: metadata.metadataUrl,
      metadataXml: undefined,
      domains: ["acme.com"],
    });
    expect(row(VERIFIED)).toMatchObject({
      status: "active",
      providerId: "prov-new",
      metadataUrl: metadata.metadataUrl,
    });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "sso.domain.activated", tenantId: T }),
    ]);
  });

  it("parks the row in error and says why when the IdP metadata is refused", async () => {
    sso.createSupabaseSamlProvider.mockRejectedValue(
      new Error("Supabase SSO provider create failed (400): invalid metadata")
    );
    const res = await activate(VERIFIED);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/invalid metadata/);
    expect(row(VERIFIED)?.status).toBe("error");
    expect(row(THEIRS)?.status).toBe("verified");
  });

  it("says the provider exists when the row cannot be marked active", async () => {
    // Fail the update that records the provider: armed once the provider
    // exists, so the claim before it goes through.
    sso.createSupabaseSamlProvider.mockImplementationOnce(async () => {
      state.fake.failNext.update.tenant_sso_domains = {
        code: "XX000",
        message: "relation tenant_sso_domains is broken",
      };
      return { id: "prov-new" };
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await activate(VERIFIED);
    spy.mockRestore();
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).toMatch(/prov-new/);
    expect(error).toMatch(/Do not retry/);
    expect(error).not.toMatch(/relation/);
  });

  it("lets only one of two simultaneous activations reach Supabase", async () => {
    const [a, b] = await Promise.all([activate(VERIFIED), activate(VERIFIED)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const refused = a.status === 409 ? a : b;
    expect((await refused.json()).error).toMatch(/already being activated/);
    expect(sso.createSupabaseSamlProvider).toHaveBeenCalledTimes(1);
    expect(row(VERIFIED)).toMatchObject({ status: "active", providerId: "prov-new" });
  });
});
