import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Adding and removing approval group members. The membership table has no
 * tenantId, so the group and the user must both be the caller's tenant's
 * before they are linked, and another tenant's group cannot be emptied.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const audit = vi.hoisted(() => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => audit);
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));

import { DELETE, POST } from "./route";

const T = "a0000000-0000-4000-8000-000000000001";
const T2 = "a0000000-0000-4000-8000-000000000002";
const G = "b0000000-0000-4000-8000-000000000001";
const G_THEIRS = "b0000000-0000-4000-8000-000000000002";
const ADMIN = "c0000000-0000-4000-8000-000000000001";
const BOB = "c0000000-0000-4000-8000-000000000002";
const STRANGER = "c0000000-0000-4000-8000-000000000003";

const admin = { id: ADMIN, tenantId: T, role: { permissions: ["admin.settings"] } };

const call = (handler: typeof POST, method: string, groupId: string, body: unknown) =>
  handler(
    new NextRequest(`http://localhost/api/approval-groups/${groupId}/members`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ groupId }) }
  );
const add = (groupId: string, userId: unknown) => call(POST, "POST", groupId, { userId });
const remove = (groupId: string, userId: unknown) => call(DELETE, "DELETE", groupId, { userId });

const members = () =>
  state.fake.rows("approval_group_members").map((m) => `${m.groupId}:${m.userId}`);

beforeEach(() => {
  vi.clearAllMocks();
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_groups: [
      { id: G, tenantId: T, name: "QA" },
      { id: G_THEIRS, tenantId: T2, name: "Theirs" },
    ],
    tenant_users: [
      { id: ADMIN, tenantId: T },
      { id: BOB, tenantId: T },
      { id: STRANGER, tenantId: T2 },
    ],
    approval_group_members: [
      { id: "d0000000-0000-4000-8000-000000000001", groupId: G_THEIRS, userId: STRANGER },
    ],
  });
});

describe("POST /api/approval-groups/[groupId]/members", () => {
  it("is a 403 without workspace settings", async () => {
    state.user = { ...admin, role: { permissions: ["file.edit"] } };
    expect((await add(G, BOB)).status).toBe(403);
    expect(members()).toHaveLength(1);
  });

  it("is a 400 for a user id that is not a UUID", async () => {
    expect((await add(G, "bob")).status).toBe(400);
  });

  it("adds a member of this tenant and audits it", async () => {
    const res = await add(G, BOB);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(members()).toContain(`${G}:${BOB}`);
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.member_add", details: { memberId: BOB } })
    );
  });

  it("refuses another tenant's user", async () => {
    const res = await add(G, STRANGER);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("User not found");
    expect(members()).not.toContain(`${G}:${STRANGER}`);
  });

  it("refuses another tenant's group", async () => {
    const res = await add(G_THEIRS, BOB);
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Group not found");
    expect(members()).not.toContain(`${G_THEIRS}:${BOB}`);
  });

  it("is a 409 for someone already in the group", async () => {
    state.fake.failNext.insert.approval_group_members = {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    };
    const res = await add(G, BOB);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("User already in group");
    expect(audit.logAudit).not.toHaveBeenCalled();
  });
});

describe("DELETE /api/approval-groups/[groupId]/members", () => {
  beforeEach(() => {
    state.fake.tables.approval_group_members.push({
      id: "d0000000-0000-4000-8000-000000000002",
      groupId: G,
      userId: BOB,
    });
  });

  it("is a 403 without workspace settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await remove(G, BOB)).status).toBe(403);
    expect(members()).toContain(`${G}:${BOB}`);
  });

  it("removes the member and audits it", async () => {
    const res = await remove(G, BOB);
    expect(res.status).toBe(200);
    expect(members()).not.toContain(`${G}:${BOB}`);
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.member_remove" })
    );
  });

  it("cannot empty another tenant's group", async () => {
    const res = await remove(G_THEIRS, STRANGER);
    expect(res.status).toBe(404);
    expect(members()).toContain(`${G_THEIRS}:${STRANGER}`);
  });
});
