import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Editing, archiving and deleting one approval group. A group anything still
 * references is archived rather than deleted, a failed write is never audited,
 * and another tenant's group is a 404.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const audit = vi.hoisted(() => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => audit);
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));

import { DELETE, PATCH } from "./route";

const T = "a0000000-0000-4000-8000-000000000001";
const T2 = "a0000000-0000-4000-8000-000000000002";
const G_USED = "b0000000-0000-4000-8000-000000000001";
const G_FRESH = "b0000000-0000-4000-8000-000000000002";
const G_THEIRS = "b0000000-0000-4000-8000-000000000003";
const G_MISSING = "b0000000-0000-4000-8000-000000000009";
const ADMIN = "c0000000-0000-4000-8000-000000000001";

const admin = { id: ADMIN, tenantId: T, role: { permissions: ["admin.settings"] } };

const ctx = (groupId: string) => ({ params: Promise.resolve({ groupId }) });
const del = (groupId: string) =>
  DELETE(
    new NextRequest(`http://localhost/api/approval-groups/${groupId}`, { method: "DELETE" }),
    ctx(groupId)
  );
const patch = (groupId: string, body: unknown) =>
  PATCH(
    new NextRequest(`http://localhost/api/approval-groups/${groupId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    ctx(groupId)
  );

const group = (id: string) => state.fake.rows("approval_groups").find((g) => g.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_groups: [
      { id: G_USED, tenantId: T, name: "QA", description: null, isActive: true },
      { id: G_FRESH, tenantId: T, name: "Fresh", description: null, isActive: true },
      { id: G_THEIRS, tenantId: T2, name: "Theirs", description: null, isActive: true },
    ],
    approval_group_members: [
      { id: "d0000000-0000-4000-8000-000000000001", groupId: G_FRESH, userId: ADMIN },
      { id: "d0000000-0000-4000-8000-000000000002", groupId: G_THEIRS, userId: ADMIN },
    ],
    approval_workflow_steps: [{ id: "e0000000-0000-4000-8000-000000000001", groupId: G_USED }],
    approval_decisions: [],
  });
});

describe("DELETE /api/approval-groups/[groupId]", () => {
  it("is a 403 without workspace settings", async () => {
    state.user = { ...admin, role: { permissions: ["file.edit"] } };
    expect((await del(G_FRESH)).status).toBe(403);
    expect(group(G_FRESH)).toBeDefined();
  });

  it("is a 400 for an id that is not a UUID", async () => {
    expect((await del("group-1")).status).toBe(400);
  });

  it("is a 404 for another tenant's group, and touches nothing", async () => {
    expect((await del(G_THEIRS)).status).toBe(404);
    expect(group(G_THEIRS)).toBeDefined();
    expect(state.fake.rows("approval_group_members")).toHaveLength(2);
  });

  it("archives a group a workflow step still uses", async () => {
    const res = await del(G_USED);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, archived: true });
    expect(group(G_USED)?.isActive).toBe(false);
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.archive", entityId: G_USED })
    );
  });

  it("deletes a pristine group and its memberships", async () => {
    const res = await del(G_FRESH);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, archived: false });
    expect(group(G_FRESH)).toBeUndefined();
    expect(state.fake.rows("approval_group_members").map((m) => m.groupId)).toEqual([G_THEIRS]);
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.delete" })
    );
  });

  it("does not audit an archive that failed, or show the database's text", async () => {
    state.fake.failNext.update.approval_groups = { code: "XX000", message: "relation is locked" };

    const res = await del(G_USED);

    expect(res.status).toBe(500);
    expect((await res.json()).error).not.toContain("relation");
    expect(group(G_USED)?.isActive).toBe(true);
    expect(audit.logAudit).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/approval-groups/[groupId]", () => {
  it("is a 403 without workspace settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await patch(G_USED, { name: "X" })).status).toBe(403);
  });

  it("is a 400 for a body that changes nothing", async () => {
    expect((await patch(G_USED, {})).status).toBe(400);
  });

  it("is a 404 for another tenant's group, or none", async () => {
    expect((await patch(G_THEIRS, { name: "Mine now" })).status).toBe(404);
    expect(group(G_THEIRS)?.name).toBe("Theirs");
    expect((await patch(G_MISSING, { name: "Nope" })).status).toBe(404);
  });

  it("renames the group and audits the change", async () => {
    const res = await patch(G_USED, { name: "Quality" });

    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Quality");
    expect(group(G_USED)?.name).toBe("Quality");
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.update", entityId: G_USED })
    );
  });

  it("audits restoring an archived group as a restore", async () => {
    group(G_USED)!.isActive = false;
    expect((await patch(G_USED, { isActive: true })).status).toBe(200);
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.restore" })
    );
  });

  it("is a 409 for a name another group has", async () => {
    state.fake.failNext.update.approval_groups = {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    };
    const res = await patch(G_USED, { name: "Fresh" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("A group with this name already exists");
  });
});
