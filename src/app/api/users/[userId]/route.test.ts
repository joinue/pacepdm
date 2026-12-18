import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Changing and removing a member: who may, to what role, and what must hold
 * first. Pinned here: the privilege ceiling both on the role handed out and on
 * the person changed, the last-admin guards, one active membership per account
 * on reactivation, that removal keeps the row its history points at, and that
 * another tenant's user or role reads as not there.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const audit = vi.hoisted(() => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => audit);
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));

import { PATCH, DELETE } from "./route";

const ACME = "a0000000-0000-4000-8000-000000000001";
const OTHER = "a0000000-0000-4000-8000-000000000002";

const ROLE_ADMIN = "b0000000-0000-4000-8000-000000000001";
const ROLE_MANAGER = "b0000000-0000-4000-8000-000000000002";
const ROLE_ENG = "b0000000-0000-4000-8000-000000000003";
const ROLE_THEIRS = "b0000000-0000-4000-8000-000000000004";

const ALICE = "c0000000-0000-4000-8000-000000000001"; // admin, the default caller
const MANAGER = "c0000000-0000-4000-8000-000000000002";
const BOB = "c0000000-0000-4000-8000-000000000003";
const CAROL = "c0000000-0000-4000-8000-000000000004"; // a second admin
const BOB_ELSEWHERE = "c0000000-0000-4000-8000-000000000005";
const STRANGER = "c0000000-0000-4000-8000-000000000006";

const FILE_1 = "d0000000-0000-4000-8000-000000000001";

const alice = { id: ALICE, tenantId: ACME, fullName: "Alice", role: { permissions: ["*"] } };
const manager = {
  id: MANAGER,
  tenantId: ACME,
  fullName: "Morgan",
  role: { permissions: ["admin.users", "file.edit"] },
};

const member = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  tenantId: ACME,
  authUserId: `auth-${id}`,
  fullName: id,
  email: null,
  roleId: ROLE_ENG,
  isActive: true,
  ...extra,
});

function patch(userId: string, body: unknown) {
  return PATCH(
    new NextRequest(`http://localhost/api/users/${userId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ userId }) }
  );
}

function remove(userId: string) {
  return DELETE(new NextRequest(`http://localhost/api/users/${userId}`, { method: "DELETE" }), {
    params: Promise.resolve({ userId }),
  });
}

const row = (table: string, id: string) => state.fake.rows(table).find((r) => r.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  state.user = alice;
  state.fake = createFakeSupabase({
    roles: [
      { id: ROLE_ADMIN, tenantId: ACME, name: "Admin", permissions: ["*"] },
      { id: ROLE_MANAGER, tenantId: ACME, name: "Manager", permissions: ["admin.users"] },
      { id: ROLE_ENG, tenantId: ACME, name: "Engineer", permissions: ["file.edit"] },
      { id: ROLE_THEIRS, tenantId: OTHER, name: "Theirs", permissions: [] },
    ],
    tenant_users: [
      member(ALICE, { fullName: "Alice", roleId: ROLE_ADMIN }),
      member(MANAGER, { roleId: ROLE_MANAGER }),
      member(BOB, { fullName: "Bob", authUserId: "auth-bob" }),
      member(STRANGER, { tenantId: OTHER }),
    ],
  });
});

describe("PATCH /api/users/[userId]", () => {
  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await patch(BOB, { isActive: false })).status).toBe(401);
  });

  it("is a 403 without Manage users", async () => {
    state.user = { ...alice, role: { permissions: ["file.edit"] } };
    expect((await patch(BOB, { isActive: false })).status).toBe(403);
    expect(row("tenant_users", BOB)?.isActive).toBe(true);
  });

  it("is a 400 for an id that is not a UUID, or a body that changes nothing", async () => {
    expect((await patch("bob", { isActive: false })).status).toBe(400);
    expect((await patch(BOB, {})).status).toBe(400);
  });

  it("is a 404 for a user in another workspace", async () => {
    const res = await patch(STRANGER, { isActive: false });
    expect(res.status).toBe(404);
    expect(row("tenant_users", STRANGER)?.isActive).toBe(true);
  });

  it("refuses to deactivate or re-role yourself", async () => {
    expect((await patch(ALICE, { isActive: false })).status).toBe(400);
    expect((await patch(ALICE, { roleId: ROLE_ENG })).status).toBe(400);
  });

  describe("deactivating", () => {
    it("releases their checkouts and audits each release", async () => {
      state.fake.tables.files = [
        {
          id: FILE_1,
          tenantId: ACME,
          name: "a.sldprt",
          checkedOutById: BOB,
          isCheckedOut: true,
          deletedAt: null,
        },
      ];

      const res = await patch(BOB, { isActive: false });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, isActive: false, releasedCheckouts: 1 });
      expect(row("tenant_users", BOB)?.isActive).toBe(false);
      expect(row("files", FILE_1)).toMatchObject({ isCheckedOut: false, checkedOutById: null });
      const actions = audit.logAudit.mock.calls.map(([a]) => a.action);
      expect(actions).toEqual(["file.undo_checkout", "user.deactivate"]);
    });

    it("refuses the last active admin before any checkout is released", async () => {
      state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
      // Alice is the caller and the other admin; without her, Carol is the last.
      row("tenant_users", ALICE)!.isActive = false;
      state.fake.tables.files = [
        {
          id: FILE_1,
          tenantId: ACME,
          name: "a.sldprt",
          checkedOutById: CAROL,
          isCheckedOut: true,
          deletedAt: null,
        },
      ];

      const res = await patch(CAROL, { isActive: false });

      expect(res.status).toBe(400);
      expect(row("files", FILE_1)?.isCheckedOut).toBe(true);
      expect(row("tenant_users", CAROL)?.isActive).toBe(true);
      expect(audit.logAudit).not.toHaveBeenCalled();
    });

    it("says nothing was changed when the release fails, and audits nothing", async () => {
      state.fake.tables.files = [
        {
          id: FILE_1,
          tenantId: ACME,
          name: "a.sldprt",
          checkedOutById: BOB,
          isCheckedOut: true,
          deletedAt: null,
        },
      ];
      state.fake.failNext.update.files = { code: "XX000", message: "relation files is locked" };

      const res = await patch(BOB, { isActive: false });

      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body.error).toContain("nothing was changed");
      expect(body.error).not.toContain("relation");
      expect(row("tenant_users", BOB)?.isActive).toBe(true);
      expect(audit.logAudit).not.toHaveBeenCalled();
    });
  });

  describe("reactivating", () => {
    beforeEach(() => {
      row("tenant_users", BOB)!.isActive = false;
    });

    it("refuses while they are active in another workspace", async () => {
      state.fake.tables.tenant_users.push(
        member(BOB_ELSEWHERE, { tenantId: OTHER, authUserId: "auth-bob", isActive: true })
      );

      const res = await patch(BOB, { isActive: true });

      expect(res.status).toBe(409);
      expect((await res.json()).error).toContain("active in another workspace");
      expect(row("tenant_users", BOB)?.isActive).toBe(false);
    });

    it("reactivates someone whose other memberships are inactive", async () => {
      state.fake.tables.tenant_users.push(
        member(BOB_ELSEWHERE, { tenantId: OTHER, authUserId: "auth-bob", isActive: false })
      );

      const res = await patch(BOB, { isActive: true });

      expect(res.status).toBe(200);
      expect(row("tenant_users", BOB)?.isActive).toBe(true);
      expect(audit.logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: "user.activate", entityId: BOB })
      );
    });

    it("does not count the row being reactivated as the other membership", async () => {
      row("tenant_users", BOB)!.isActive = true;
      expect((await patch(BOB, { isActive: true })).status).toBe(200);
    });
  });

  describe("changing a role", () => {
    it("moves them to a role in this workspace and audits it", async () => {
      const res = await patch(BOB, { roleId: ROLE_MANAGER });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        success: true,
        roleId: ROLE_MANAGER,
        releasedCheckouts: 0,
      });
      expect(row("tenant_users", BOB)?.roleId).toBe(ROLE_MANAGER);
      expect(audit.logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "user.role_change",
          details: expect.objectContaining({ fromRoleId: ROLE_ENG, toRoleId: ROLE_MANAGER }),
        })
      );
    });

    it("refuses another workspace's role as invalid", async () => {
      const res = await patch(BOB, { roleId: ROLE_THEIRS });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Invalid role");
      expect(row("tenant_users", BOB)?.roleId).toBe(ROLE_ENG);
    });

    it("refuses to hand out a role more powerful than the caller's own", async () => {
      state.user = manager;

      const res = await patch(BOB, { roleId: ROLE_ADMIN });

      expect(res.status).toBe(403);
      expect((await res.json()).error).toContain("permissions you don't hold");
      expect(row("tenant_users", BOB)?.roleId).toBe(ROLE_ENG);
      expect(audit.logAudit).not.toHaveBeenCalled();
    });

    it("refuses to demote the last active admin", async () => {
      state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
      row("tenant_users", ALICE)!.isActive = false;

      const res = await patch(CAROL, { roleId: ROLE_ENG });

      expect(res.status).toBe(400);
      expect(row("tenant_users", CAROL)?.roleId).toBe(ROLE_ADMIN);
    });

    it("lets an admin demote another admin while one remains", async () => {
      state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
      expect((await patch(CAROL, { roleId: ROLE_ENG })).status).toBe(200);
      expect(row("tenant_users", CAROL)?.roleId).toBe(ROLE_ENG);
    });
  });

  describe("the privilege ceiling on the person", () => {
    beforeEach(() => {
      state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
      state.user = manager;
    });

    it("refuses to deactivate someone who outranks the caller", async () => {
      expect((await patch(CAROL, { isActive: false })).status).toBe(403);
      expect(row("tenant_users", CAROL)?.isActive).toBe(true);
    });

    it("refuses to re-role someone who outranks the caller", async () => {
      expect((await patch(CAROL, { roleId: ROLE_MANAGER })).status).toBe(403);
      expect(row("tenant_users", CAROL)?.roleId).toBe(ROLE_ADMIN);
    });
  });
});

describe("DELETE /api/users/[userId]", () => {
  it("is a 403 without Manage users", async () => {
    state.user = { ...alice, role: { permissions: [] } };
    expect((await remove(BOB)).status).toBe(403);
    expect(row("tenant_users", BOB)).toBeDefined();
  });

  it("refuses to remove yourself", async () => {
    expect((await remove(ALICE)).status).toBe(400);
  });

  it("is a 404 for a user in another workspace, and removes nothing", async () => {
    expect((await remove(STRANGER)).status).toBe(404);
    expect(row("tenant_users", STRANGER)).toBeDefined();
  });

  it("keeps the member's row, so their history still names them", async () => {
    state.fake.tables.files = [
      {
        id: FILE_1,
        tenantId: ACME,
        name: "a.sldprt",
        checkedOutById: BOB,
        isCheckedOut: true,
        deletedAt: null,
      },
    ];
    state.fake.tables.approval_group_members = [
      { id: "g1", groupId: "group-1", userId: BOB },
      { id: "g2", groupId: "group-1", userId: MANAGER },
    ];

    const res = await remove(BOB);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, releasedCheckouts: 1 });
    expect(row("tenant_users", BOB)).toMatchObject({ isActive: false, removedById: ALICE });
    expect(row("tenant_users", BOB)?.removedAt).toEqual(expect.any(String));
    expect(row("files", FILE_1)?.isCheckedOut).toBe(false);
    expect(state.fake.rows("approval_group_members").map((m) => m.userId)).toEqual([MANAGER]);
    expect(audit.logAudit.mock.calls.map(([a]) => a.action)).toEqual([
      "file.undo_checkout",
      "user.remove",
    ]);
  });

  it("is a 404 for someone already removed, and cannot reactivate them", async () => {
    Object.assign(row("tenant_users", BOB)!, {
      isActive: false,
      removedAt: "2026-12-01T00:00:00Z",
    });
    expect((await remove(BOB)).status).toBe(404);
    expect((await patch(BOB, { isActive: true })).status).toBe(404);
    expect(row("tenant_users", BOB)?.isActive).toBe(false);
  });

  it("deletes a pending invitation outright: there is no history to keep", async () => {
    row("tenant_users", BOB)!.acceptedAt = null;

    expect((await remove(BOB)).status).toBe(200);
    expect(row("tenant_users", BOB)).toBeUndefined();
    expect(audit.logAudit.mock.calls.map(([a]) => a.action)).toEqual(["user.invite_revoke"]);
  });

  it("removes a pending invitation like a member when the database keeps it for its history", async () => {
    row("tenant_users", BOB)!.acceptedAt = null;
    state.fake.failNext.delete.tenant_users = {
      code: "23503",
      message: 'violates foreign key constraint "audit_logs_userId_fkey"',
    };

    expect((await remove(BOB)).status).toBe(200);
    expect(row("tenant_users", BOB)).toMatchObject({ isActive: false, removedById: ALICE });
    expect(audit.logAudit.mock.calls.map(([a]) => a.action)).toEqual(["user.remove"]);
  });

  it("refuses to remove someone who outranks the caller", async () => {
    state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
    state.user = manager;
    expect((await remove(CAROL)).status).toBe(403);
    expect(row("tenant_users", CAROL)).toBeDefined();
  });

  it("refuses to remove the last active admin", async () => {
    state.fake.tables.tenant_users.push(member(CAROL, { roleId: ROLE_ADMIN }));
    row("tenant_users", ALICE)!.isActive = false;
    expect((await remove(CAROL)).status).toBe(400);
    expect(row("tenant_users", CAROL)).toBeDefined();
  });

  it("removes someone on an SSO domain: the row stays, inactive, so signing in does not let them back", async () => {
    row("tenant_users", BOB)!.email = "bob@acme.com";
    state.fake.tables.tenant_sso_domains = [
      {
        id: "e0000000-0000-4000-8000-000000000001",
        tenantId: ACME,
        domain: "acme.com",
        status: "active",
      },
    ];

    expect((await remove(BOB)).status).toBe(200);
    expect(row("tenant_users", BOB)).toMatchObject({ isActive: false, email: "bob@acme.com" });
  });
});
