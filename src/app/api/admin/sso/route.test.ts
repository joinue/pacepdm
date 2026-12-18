import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Listing and registering SSO domains. What is pinned: an admin sees only
 * their own workspace's domains, with a count of the people each would move
 * to SSO; a new domain is normalised, starts pending, and can only provision
 * into a role of this workspace that holds nothing the admin does not.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET, POST } from "./route";

const T = "tenant-1";
const OTHER = "tenant-2";
const ROLE_ENGINEER = "6f1d8c2e-4a7b-4c1e-9d3f-2b5a8e7c1d01";
const ROLE_ADMIN = "6f1d8c2e-4a7b-4c1e-9d3f-2b5a8e7c1d02";
const ROLE_THEIRS = "6f1d8c2e-4a7b-4c1e-9d3f-2b5a8e7c1d03";
const DOMAIN_MINE = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a01";
const DOMAIN_THEIRS = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a02";

const admin = {
  id: "u-admin",
  tenantId: T,
  role: { permissions: [PERMISSIONS.ADMIN_SETTINGS, PERMISSIONS.FILE_VIEW] },
};

const get = () =>
  GET(new NextRequest("http://localhost/api/admin/sso"), { params: Promise.resolve({}) });
const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/admin/sso", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    roles: [
      { id: ROLE_ENGINEER, tenantId: T, name: "Engineer", permissions: [PERMISSIONS.FILE_VIEW] },
      { id: ROLE_ADMIN, tenantId: T, name: "Admin", permissions: ["*"] },
      { id: ROLE_THEIRS, tenantId: OTHER, name: "Engineer", permissions: [] },
    ],
    tenant_sso_domains: [
      {
        id: DOMAIN_MINE,
        tenantId: T,
        domain: "acme.com",
        jitRoleId: ROLE_ENGINEER,
        status: "pending_verification",
        verificationToken: "tok",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: DOMAIN_THEIRS,
        tenantId: OTHER,
        domain: "other.com",
        jitRoleId: ROLE_THEIRS,
        status: "active",
        verificationToken: "tok2",
        createdAt: "2026-12-02T00:00:00Z",
      },
    ],
    tenant_users: [
      { id: "tu-1", tenantId: T, email: "ann@acme.com" },
      { id: "tu-2", tenantId: T, email: "bob@ACME.com" },
      { id: "tu-3", tenantId: T, email: "cat@elsewhere.com" },
      { id: "tu-4", tenantId: OTHER, email: "dan@acme.com" },
    ],
  });
});

describe("GET /api/admin/sso", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("refuses a caller without admin settings", async () => {
    state.user = { ...admin, role: { permissions: [PERMISSIONS.FILE_VIEW] } };
    expect((await get()).status).toBe(403);
  });

  it("lists this workspace's domains with the people each would move", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const { domains } = await res.json();
    expect(domains).toHaveLength(1);
    expect(domains[0]).toMatchObject({
      id: DOMAIN_MINE,
      domain: "acme.com",
      verificationRecordName: "_pacepdm-verify.acme.com",
      // Ann and Bob, not Dan in the other workspace.
      existingUserCount: 2,
    });
  });
});

describe("POST /api/admin/sso", () => {
  it("refuses a caller without admin settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await post({ domain: "new.com", jitRoleId: ROLE_ENGINEER })).status).toBe(403);
  });

  it("refuses a body without a role", async () => {
    expect((await post({ domain: "new.com" })).status).toBe(400);
  });

  it("refuses something that is not a domain", async () => {
    const res = await post({ domain: "not a domain", jitRoleId: ROLE_ENGINEER });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/plain domain/);
  });

  it("refuses a role from another workspace", async () => {
    const res = await post({ domain: "new.com", jitRoleId: ROLE_THEIRS });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Invalid role for this workspace");
    expect(state.fake.rows("tenant_sso_domains")).toHaveLength(2);
  });

  it("refuses a role holding permissions the admin does not", async () => {
    const res = await post({ domain: "new.com", jitRoleId: ROLE_ADMIN });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/permissions you don't hold/);
  });

  it("registers a pasted URL as a pending domain of this workspace", async () => {
    const res = await post({ domain: " https://New.COM/login ", jitRoleId: ROLE_ENGINEER });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      domain: "new.com",
      jitRoleId: ROLE_ENGINEER,
      role: { id: ROLE_ENGINEER, name: "Engineer" },
      status: "pending_verification",
      verificationRecordName: "_pacepdm-verify.new.com",
    });
    expect(body.verificationToken).toEqual(expect.any(String));

    const row = state.fake.rows("tenant_sso_domains").find((r) => r.id === body.id);
    expect(row).toMatchObject({ tenantId: T, domain: "new.com", status: "pending_verification" });
    expect(state.fake.rows("audit_logs").some((a) => a.action === "sso.domain.register")).toBe(
      true
    );
  });

  it("answers a duplicate domain as a conflict", async () => {
    state.fake.failNext.insert.tenant_sso_domains = {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    };
    const res = await post({ domain: "acme.com", jitRoleId: ROLE_ENGINEER });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('Domain "acme.com" is already registered for SSO');
  });
});
