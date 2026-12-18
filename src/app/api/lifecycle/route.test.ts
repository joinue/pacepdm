import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * The lifecycle list (every signed-in user reads it) and lifecycle creation
 * (admins only). Pinned: the list is the caller's tenant's, each lifecycle
 * carries its own states and transitions, and only one lifecycle is the
 * default.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { GET, POST } from "./route";

const T1 = "6a1c4b8e-0d3f-4e52-9a71-1b2c3d4e5f60";
const T2 = "7b2d5c9f-1e4a-4f63-8b82-2c3d4e5f6071";
const LC_STD = "0f6e2a51-6b1c-4d8e-9f20-3a4b5c6d7e81";
const LC_ALT = "1a7f3b62-7c2d-4e9f-8a31-4b5c6d7e8f92";
const LC_THEIRS = "2b804c73-8d3e-4fa0-9b42-5c6d7e8f9003";
const S_WIP = "3c915d84-9e4f-40b1-8c53-6d7e8f900114";
const S_REL = "4da26e95-af50-41c2-9d64-7e8f90011225";
const S_ALT = "5eb37fa6-b061-42d3-8e75-8f9001122336";
const S_THEIRS = "6fc480b7-c172-43e4-9f86-900112233447";

const admin = { id: "u-admin", tenantId: T1, role: { permissions: [PERMISSIONS.ADMIN_LIFECYCLE] } };
const viewer = { id: "u-viewer", tenantId: T1, role: { permissions: [] } };

const get = () =>
  GET(new NextRequest("http://localhost/api/lifecycle"), { params: Promise.resolve({}) });
const post = (body: unknown) =>
  POST(
    new NextRequest("http://localhost/api/lifecycle", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    lifecycles: [
      { id: LC_STD, tenantId: T1, name: "Standard", isDefault: true },
      { id: LC_ALT, tenantId: T1, name: "Alternate", isDefault: false },
      { id: LC_THEIRS, tenantId: T2, name: "Theirs", isDefault: true },
    ],
    lifecycle_states: [
      { id: S_WIP, lifecycleId: LC_STD, name: "WIP", sortOrder: 1 },
      { id: S_REL, lifecycleId: LC_STD, name: "Released", sortOrder: 2 },
      { id: S_ALT, lifecycleId: LC_ALT, name: "Draft", sortOrder: 1 },
      { id: S_THEIRS, lifecycleId: LC_THEIRS, name: "Their state", sortOrder: 1 },
    ],
    lifecycle_transitions: [
      {
        id: "8a000000-0000-4000-8000-000000000001",
        lifecycleId: LC_STD,
        fromStateId: S_WIP,
        toStateId: S_REL,
        name: "Release",
      },
      {
        id: "8a000000-0000-4000-8000-000000000002",
        lifecycleId: LC_THEIRS,
        fromStateId: S_THEIRS,
        toStateId: S_THEIRS,
        name: "Theirs",
      },
    ],
  });
});

describe("GET /api/lifecycle", () => {
  it("refuses without a session", async () => {
    state.user = null;
    expect((await get()).status).toBe(401);
  });

  it("lists this tenant's lifecycles with their own states and transitions, for any signed-in user", async () => {
    state.user = viewer;
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as Array<{
      id: string;
      states: { id: string }[];
      transitions: { id: string }[];
    }>;
    expect(body.map((lc) => lc.id).sort()).toEqual([LC_ALT, LC_STD].sort());
    const std = body.find((lc) => lc.id === LC_STD)!;
    expect(std.states.map((s) => s.id)).toEqual([S_WIP, S_REL]);
    expect(std.transitions.map((t) => t.id)).toEqual(["8a000000-0000-4000-8000-000000000001"]);
    const alt = body.find((lc) => lc.id === LC_ALT)!;
    expect(alt.states.map((s) => s.id)).toEqual([S_ALT]);
    expect(alt.transitions).toEqual([]);
  });

  it("is empty for a tenant with no lifecycles", async () => {
    state.user = { ...viewer, tenantId: "9f000000-0000-4000-8000-000000000000" };
    expect(await (await get()).json()).toEqual([]);
  });
});

describe("POST /api/lifecycle", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    const res = await post({ name: "New" });
    expect(res.status).toBe(403);
    expect(state.fake.rows("lifecycles")).toHaveLength(3);
  });

  it("refuses an empty name", async () => {
    expect((await post({ name: "  " })).status).toBe(400);
  });

  it("creates a lifecycle in the caller's tenant and records it", async () => {
    const res = await post({ name: "Prototype" });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({ name: "Prototype", tenantId: T1, isDefault: false });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "lifecycle.create", entityId: created.id, tenantId: T1 }),
    ]);
  });

  it("takes the default from this tenant's other lifecycle, and not from another tenant's", async () => {
    const res = await post({ name: "Prototype", isDefault: true });
    expect(res.status).toBe(200);
    const defaults = state.fake.rows("lifecycles").filter((l) => l.isDefault);
    expect(defaults.map((l) => l.name).sort()).toEqual(["Prototype", "Theirs"]);
  });

  it("says why when the old default cannot be cleared, without the database's text", async () => {
    state.fake.failNext.update.lifecycles = { message: "relation lifecycles is locked" };
    const res = await post({ name: "Prototype", isDefault: true });
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).toMatch(/Could not clear the existing default lifecycle/);
    expect(error).not.toMatch(/locked/);
    expect(state.fake.rows("lifecycles")).toHaveLength(3);
  });

  it("refuses a duplicate name", async () => {
    state.fake.failNext.insert.lifecycles = { code: "23505", message: "duplicate key" };
    const res = await post({ name: "Standard" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Lifecycle name already exists");
  });
});
