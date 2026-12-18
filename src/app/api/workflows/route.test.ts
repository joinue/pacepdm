import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * The workflow list and create. Pinned: both need admin.settings (the list
 * shows who signs what), the list is the caller's tenant's only with steps in
 * step order, and a duplicate name is a 409 in words.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET, POST } from "./route";

const T = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WF = "33333333-3333-4333-8333-333333333333";
const WF_THEIRS = "44444444-4444-4444-8444-444444444444";

const admin = { id: "u-admin", tenantId: T, role: { permissions: ["admin.settings"] } };
const engineer = { id: "u-eng", tenantId: T, role: { permissions: ["file.edit"] } };

const url = "http://localhost/api/workflows";
const ctx = { params: Promise.resolve({}) };
const get = () => GET(new NextRequest(url), ctx);
const post = (body: unknown) =>
  POST(
    new NextRequest(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    ctx
  );

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_workflows: [
      {
        id: WF,
        tenantId: T,
        name: "Release review",
        isActive: true,
        steps: [
          { id: "s2", stepOrder: 2 },
          { id: "s1", stepOrder: 1 },
        ],
        assignments: [],
      },
      { id: WF_THEIRS, tenantId: OTHER, name: "Theirs", isActive: true, steps: [] },
    ],
  });
});

describe("GET /api/workflows", () => {
  it("is a 401 without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("is a 403 without admin.settings", async () => {
    state.user = engineer;
    expect((await get()).status).toBe(403);
  });

  it("lists this tenant's workflows with steps in step order", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.map((w: { id: string }) => w.id)).toEqual([WF]);
    expect(body[0].steps.map((s: { id: string }) => s.id)).toEqual(["s1", "s2"]);
  });
});

describe("POST /api/workflows", () => {
  it("is a 403 without admin.settings, and creates nothing", async () => {
    state.user = engineer;
    expect((await post({ name: "New" })).status).toBe(403);
    expect(state.fake.rows("approval_workflows")).toHaveLength(2);
  });

  it("is a 400 without a name", async () => {
    expect((await post({ name: "  " })).status).toBe(400);
  });

  it("creates an active workflow in the caller's tenant and audits it", async () => {
    const res = await post({ name: "ECO review", description: "" });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({
      name: "ECO review",
      description: null,
      isActive: true,
      tenantId: T,
    });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "workflow.create", entityId: created.id, tenantId: T }),
    ]);
  });

  it("answers a duplicate name with a 409 that says so", async () => {
    state.fake.failNext.insert.approval_workflows = { code: "23505", message: "duplicate key" };
    const res = await post({ name: "Release review" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("A workflow with this name already exists");
    expect(state.fake.rows("audit_logs")).toHaveLength(0);
  });
});
