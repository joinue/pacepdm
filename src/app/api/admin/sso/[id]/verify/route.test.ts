import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Proving a domain with DNS. What is pinned: only this workspace's domain; a
 * failed lookup tells the admin what DNS showed; the first workspace to prove
 * a domain holds it, whether it got there earlier or in a race.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const sso = vi.hoisted(() => ({ verifyDomainOwnership: vi.fn() }));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/sso-admin", () => sso);

import { POST } from "./route";

const T = "tenant-1";
const MINE = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a01";
const NO_TOKEN = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a02";
const THEIRS = "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a03";
const admin = { id: "u-admin", tenantId: T, role: { permissions: [PERMISSIONS.ADMIN_SETTINGS] } };

const verify = (id: string) =>
  POST(new NextRequest(`http://localhost/api/admin/sso/${id}/verify`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  });

const row = (id: string) => state.fake.rows("tenant_sso_domains").find((r) => r.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  sso.verifyDomainOwnership.mockResolvedValue({ ok: true, found: ["tok"] });
  state.user = admin;
  state.fake = createFakeSupabase({
    tenant_sso_domains: [
      {
        id: MINE,
        tenantId: T,
        domain: "acme.com",
        verificationToken: "tok",
        status: "pending_verification",
      },
      {
        id: NO_TOKEN,
        tenantId: T,
        domain: "old.com",
        verificationToken: null,
        status: "pending_verification",
      },
      {
        id: THEIRS,
        tenantId: "tenant-2",
        domain: "other.com",
        verificationToken: "tok2",
        status: "pending_verification",
      },
    ],
  });
});

describe("POST /api/admin/sso/[id]/verify", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await verify(MINE)).status).toBe(401);
  });

  it("refuses a caller without admin settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await verify(MINE)).status).toBe(403);
  });

  it("refuses an id that is not a UUID", async () => {
    expect((await verify("abc")).status).toBe(400);
  });

  it("answers another workspace's domain as not found", async () => {
    expect((await verify(THEIRS)).status).toBe(404);
    expect(sso.verifyDomainOwnership).not.toHaveBeenCalled();
  });

  it("refuses a domain with no token", async () => {
    expect((await verify(NO_TOKEN)).status).toBe(400);
  });

  it("tells the admin what DNS showed when the record is wrong", async () => {
    sso.verifyDomainOwnership.mockResolvedValue({
      ok: false,
      found: ["something-else"],
      reason: "TXT record at _pacepdm-verify.acme.com does not contain the expected token",
    });
    const res = await verify(MINE);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "TXT record at _pacepdm-verify.acme.com does not contain the expected token",
      ok: false,
      reason: "TXT record at _pacepdm-verify.acme.com does not contain the expected token",
      found: ["something-else"],
    });
    expect(row(MINE)?.status).toBe("pending_verification");
  });

  it("marks the domain verified and records it", async () => {
    const res = await verify(MINE);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, status: "verified" });
    expect(sso.verifyDomainOwnership).toHaveBeenCalledWith("acme.com", "tok");
    expect(row(MINE)).toMatchObject({ status: "verified", verifiedAt: expect.any(String) });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "sso.domain.verified", tenantId: T }),
    ]);
  });

  it("refuses a domain another workspace has already proved", async () => {
    state.fake.tables.tenant_sso_domains.push({
      id: "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a09",
      tenantId: "tenant-2",
      domain: "acme.com",
      status: "active",
    });
    const res = await verify(MINE);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('"acme.com" is already verified by another workspace.');
    expect(row(MINE)?.status).toBe("pending_verification");
  });

  it("is not held up by another workspace's unproved claim", async () => {
    state.fake.tables.tenant_sso_domains.push({
      id: "0b7e3f6a-1c2d-4e5f-8a9b-0c1d2e3f4a09",
      tenantId: "tenant-2",
      domain: "acme.com",
      status: "pending_verification",
    });
    expect((await verify(MINE)).status).toBe(200);
  });

  it("answers losing the race to another workspace as a conflict", async () => {
    state.fake.failNext.update.tenant_sso_domains = {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    };
    expect((await verify(MINE)).status).toBe(409);
  });

  it("does not show the database's text when the row cannot be updated", async () => {
    state.fake.failNext.update.tenant_sso_domains = {
      code: "XX000",
      message: "relation tenant_sso_domains is broken",
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await verify(MINE);
    spy.mockRestore();
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).toMatch(/checked out/);
    expect(error).not.toMatch(/relation/);
  });
});
