import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Changing your own name: your row and nobody else's, the name tidied to one
 * line, and an audit row that says what it was and what it became.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

import { PATCH } from "./route";
import { logAudit } from "@/lib/audit";

const TENANT = "tenant-1";

const pat = {
  id: "u-pat",
  tenantId: TENANT,
  fullName: "Pat Smiht",
  roleId: "role-viewer",
  role: { permissions: [] },
};

const rename = (body: unknown) =>
  PATCH(
    new NextRequest("http://localhost/api/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );

const row = (id: string) => state.fake.rows("tenant_users").find((r) => r.id === id)!;

beforeEach(() => {
  vi.mocked(logAudit).mockClear();
  state.user = pat;
  state.fake = createFakeSupabase({
    tenant_users: [
      { id: "u-pat", tenantId: TENANT, fullName: "Pat Smiht" },
      { id: "u-sam", tenantId: TENANT, fullName: "Sam Field" },
      { id: "u-pat", tenantId: "tenant-2", fullName: "Someone Else" },
    ],
  });
});

describe("PATCH /api/profile", () => {
  it("changes the caller's name and records what it was", async () => {
    const res = await rename({ fullName: "Pat Smith" });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fullName: "Pat Smith" });
    expect(state.fake.rows("tenant_users")[0].fullName).toBe("Pat Smith");
    expect(logAudit).toHaveBeenCalledWith({
      tenantId: TENANT,
      userId: "u-pat",
      action: "user.name_change",
      entityType: "user",
      entityId: "u-pat",
      details: { changes: { fullName: { from: "Pat Smiht", to: "Pat Smith" } } },
    });
  });

  it("touches nobody else, in this workspace or another", async () => {
    await rename({ fullName: "Pat Smith" });

    expect(row("u-sam").fullName).toBe("Sam Field");
    expect(state.fake.rows("tenant_users")[2].fullName).toBe("Someone Else");
  });

  it("ignores an id or a role sent along with the name", async () => {
    await rename({ fullName: "Pat Smith", id: "u-sam", roleId: "role-admin" });

    expect(row("u-sam").fullName).toBe("Sam Field");
    expect(state.fake.rows("tenant_users")[0].roleId).toBeUndefined();
  });

  it("tidies the name to one line with single spaces", async () => {
    const res = await rename({ fullName: "  Pat \n  Smith\t" });

    expect(await res.json()).toEqual({ fullName: "Pat Smith" });
  });

  it("refuses a name that is only spaces", async () => {
    const res = await rename({ fullName: "   " });

    expect(res.status).toBe(400);
    expect(state.fake.rows("tenant_users")[0].fullName).toBe("Pat Smiht");
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("refuses a name that is too long", async () => {
    const res = await rename({ fullName: "x".repeat(121) });

    expect(res.status).toBe(400);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("writes and records nothing when the name is unchanged", async () => {
    const res = await rename({ fullName: " Pat Smiht " });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ fullName: "Pat Smiht" });
    expect(logAudit).not.toHaveBeenCalled();
  });

  it("is refused without a session", async () => {
    state.user = null;

    expect((await rename({ fullName: "Pat Smith" })).status).toBe(401);
  });
});
