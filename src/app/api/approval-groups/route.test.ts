import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The approval group list and create. The list carries every group's roster,
 * so it is gated like the writes, and shows the caller's tenant only.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
const audit = vi.hoisted(() => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => audit);
vi.mock("@/lib/auth", async () => ({
  ...(await vi.importActual<typeof import("@/lib/permissions")>("@/lib/permissions")),
  getApiTenantUser: () => Promise.resolve(state.user),
}));

import { GET, POST } from "./route";

const T = "a0000000-0000-4000-8000-000000000001";
const T2 = "a0000000-0000-4000-8000-000000000002";
const G_QA = "b0000000-0000-4000-8000-000000000001";
const G_OLD = "b0000000-0000-4000-8000-000000000002";
const G_THEIRS = "b0000000-0000-4000-8000-000000000003";
const ADMIN = "c0000000-0000-4000-8000-000000000001";

const admin = { id: ADMIN, tenantId: T, role: { permissions: ["admin.settings"] } };

const get = (query = "") =>
  GET(new NextRequest(`http://localhost/api/approval-groups${query}`), {
    params: Promise.resolve({}),
  });
const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/approval-groups", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  vi.clearAllMocks();
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_groups: [
      { id: G_QA, tenantId: T, name: "QA", isActive: true },
      { id: G_OLD, tenantId: T, name: "Old", isActive: false },
      { id: G_THEIRS, tenantId: T2, name: "Theirs", isActive: true },
    ],
    approval_group_members: [
      { id: "d0000000-0000-4000-8000-000000000001", groupId: G_QA, userId: ADMIN },
      { id: "d0000000-0000-4000-8000-000000000002", groupId: G_THEIRS, userId: "someone" },
    ],
    approval_workflow_steps: [
      { id: "e0000000-0000-4000-8000-000000000001", groupId: G_QA },
      { id: "e0000000-0000-4000-8000-000000000002", groupId: G_QA },
      { id: "e0000000-0000-4000-8000-000000000003", groupId: G_THEIRS },
    ],
  });
});

describe("GET /api/approval-groups", () => {
  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("is a 403 without workspace settings, since it lists who approves what", async () => {
    state.user = { ...admin, role: { permissions: ["file.edit"] } };
    expect((await get()).status).toBe(403);
  });

  it("lists this tenant's groups with their members and usage", async () => {
    const body = await (await get()).json();

    expect(body.map((g: { id: string }) => g.id).sort()).toEqual([G_QA, G_OLD].sort());
    const qa = body.find((g: { id: string }) => g.id === G_QA);
    expect(qa.members).toHaveLength(1);
    expect(qa.usageCount).toBe(2);
    const old = body.find((g: { id: string }) => g.id === G_OLD);
    expect(old).toMatchObject({ members: [], usageCount: 0 });
  });

  it("leaves archived groups out for the picker", async () => {
    const body = await (await get("?activeOnly=true")).json();
    expect(body.map((g: { id: string }) => g.id)).toEqual([G_QA]);
  });
});

describe("POST /api/approval-groups", () => {
  it("is a 403 without workspace settings", async () => {
    state.user = { ...admin, role: { permissions: [] } };
    expect((await post({ name: "Design" })).status).toBe(403);
    expect(state.fake.rows("approval_groups")).toHaveLength(3);
  });

  it("is a 400 without a name", async () => {
    expect((await post({ name: "  " })).status).toBe(400);
  });

  it("creates the group in the caller's tenant and audits it", async () => {
    const res = await post({ name: "Design", description: "Drawings" });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      name: "Design",
      description: "Drawings",
      tenantId: T,
      members: [],
    });
    expect(audit.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "approval_group.create", entityId: body.id })
    );
  });

  it("is a 409 for a name already taken", async () => {
    state.fake.failNext.insert.approval_groups = {
      code: "23505",
      message: "duplicate key value violates unique constraint",
    };
    const res = await post({ name: "QA" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("A group with this name already exists");
    expect(audit.logAudit).not.toHaveBeenCalled();
  });
});
