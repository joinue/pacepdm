import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * A lifecycle's states. `lifecycle_states` has no tenantId, so what is pinned
 * is that every handler reaches a state only through a lifecycle of the
 * caller's tenant: a state id from another lifecycle, or another tenant, is
 * not found, and nothing of theirs is changed or deleted.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { POST, PUT, DELETE } from "./route";

const T1 = "6a1c4b8e-0d3f-4e52-9a71-1b2c3d4e5f60";
const T2 = "7b2d5c9f-1e4a-4f63-8b82-2c3d4e5f6071";
const LC = "0f6e2a51-6b1c-4d8e-9f20-3a4b5c6d7e81";
const LC_THEIRS = "2b804c73-8d3e-4fa0-9b42-5c6d7e8f9003";
const S_WIP = "3c915d84-9e4f-40b1-8c53-6d7e8f900114";
const S_REVIEW = "4da26e95-af50-41c2-9d64-7e8f90011225";
const S_SPARE = "5eb37fa6-b061-42d3-8e75-8f9001122336";
const S_THEIRS = "6fc480b7-c172-43e4-9f86-900112233447";

const admin = { id: "u-admin", tenantId: T1, role: { permissions: [PERMISSIONS.ADMIN_LIFECYCLE] } };
const viewer = { id: "u-viewer", tenantId: T1, role: { permissions: [] } };

const call = (handler: typeof POST, method: string, body: unknown, lifecycleId: string = LC) =>
  handler(
    new NextRequest(`http://localhost/api/lifecycle/${lifecycleId}/states`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ lifecycleId }) }
  );

const stateRow = (id: string) => state.fake.rows("lifecycle_states").find((s) => s.id === id);

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    lifecycles: [
      { id: LC, tenantId: T1, name: "Standard" },
      { id: LC_THEIRS, tenantId: T2, name: "Theirs" },
    ],
    lifecycle_states: [
      {
        id: S_WIP,
        lifecycleId: LC,
        name: "WIP",
        color: "slate",
        isInitial: true,
        isFinal: false,
        sortOrder: 1,
      },
      {
        id: S_REVIEW,
        lifecycleId: LC,
        name: "In Review",
        color: "amber",
        isInitial: false,
        isFinal: false,
        sortOrder: 2,
      },
      {
        id: S_SPARE,
        lifecycleId: LC,
        name: "Spare",
        color: "teal",
        isInitial: false,
        isFinal: false,
        sortOrder: 3,
      },
      {
        id: S_THEIRS,
        lifecycleId: LC_THEIRS,
        name: "Theirs",
        color: "navy",
        isInitial: true,
        isFinal: false,
        sortOrder: 1,
      },
    ],
    lifecycle_transitions: [
      {
        id: "8a000000-0000-4000-8000-000000000001",
        lifecycleId: LC,
        fromStateId: S_WIP,
        toStateId: S_REVIEW,
      },
    ],
    files: [],
    parts: [],
  });
});

describe("POST /api/lifecycle/[lifecycleId]/states", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await call(POST, "POST", { name: "Released" })).status).toBe(403);
  });

  it("refuses an empty name and a malformed lifecycle id", async () => {
    expect((await call(POST, "POST", { name: "" })).status).toBe(400);
    expect((await call(POST, "POST", { name: "X" }, "lc-1")).status).toBe(400);
  });

  it("does not add a state to another tenant's lifecycle", async () => {
    expect((await call(POST, "POST", { name: "Mine" }, LC_THEIRS)).status).toBe(404);
    expect(state.fake.rows("lifecycle_states")).toHaveLength(4);
  });

  it("adds a state after the last one, with the default colour", async () => {
    // The fake does not sort; hand it the rows in the order the query asks for.
    state.fake.tables.lifecycle_states.sort(
      (a, b) => (b.sortOrder as number) - (a.sortOrder as number)
    );
    const res = await call(POST, "POST", { name: "Released", isFinal: true });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({
      lifecycleId: LC,
      name: "Released",
      color: expect.stringMatching(/^#[0-9a-f]{6}$/), // the route's default
      isInitial: false,
      isFinal: true,
      sortOrder: 4,
    });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "lifecycle_state.create", entityId: created.id }),
    ]);
  });

  it("takes the initial flag from this lifecycle's other state only", async () => {
    expect((await call(POST, "POST", { name: "Draft", isInitial: true })).status).toBe(200);
    expect(stateRow(S_WIP)?.isInitial).toBe(false);
    expect(stateRow(S_THEIRS)?.isInitial).toBe(true);
  });

  it("refuses a duplicate name in the lifecycle", async () => {
    state.fake.failNext.insert.lifecycle_states = { code: "23505", message: "duplicate key" };
    const res = await call(POST, "POST", { name: "WIP" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already exists in this lifecycle/);
  });
});

describe("PUT /api/lifecycle/[lifecycleId]/states", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await call(PUT, "PUT", { stateId: S_REVIEW, name: "X" })).status).toBe(403);
  });

  it("refuses a missing state id", async () => {
    expect((await call(PUT, "PUT", { name: "X" })).status).toBe(400);
  });

  it("does not find another tenant's state through the caller's own lifecycle", async () => {
    const res = await call(PUT, "PUT", { stateId: S_THEIRS, name: "Mine", isInitial: true });
    expect(res.status).toBe(404);
    expect(stateRow(S_THEIRS)?.name).toBe("Theirs");
    // And nothing was written before the refusal.
    expect(stateRow(S_WIP)?.isInitial).toBe(true);
  });

  it("updates the state and records what changed", async () => {
    const res = await call(PUT, "PUT", { stateId: S_REVIEW, color: "plum", isInitial: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: S_REVIEW, color: "plum", isInitial: true });
    expect(stateRow(S_WIP)?.isInitial).toBe(false);
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({
        action: "lifecycle_state.update",
        details: expect.objectContaining({
          changes: { color: { from: "amber", to: "plum" }, isInitial: { from: false, to: true } },
        }),
      }),
    ]);
  });

  describe("renaming", () => {
    it("refuses to rename a state the app matches on by name, and writes nothing", async () => {
      const res = await call(PUT, "PUT", { stateId: S_WIP, name: "Draft", isInitial: false });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/^"WIP" cannot be renamed: PACE PDM relies on/);
      expect(stateRow(S_WIP)).toMatchObject({ name: "WIP", isInitial: true });
      expect(state.fake.rows("audit_logs")).toEqual([]);
    });

    it("still lets a system state's colour change, and a no-op rename through", async () => {
      const res = await call(PUT, "PUT", { stateId: S_WIP, name: "WIP", color: "plum" });
      expect(res.status).toBe(200);
      expect(stateRow(S_WIP)).toMatchObject({ name: "WIP", color: "plum" });
    });

    it("refuses while files of this lifecycle are in the state, the trash included", async () => {
      state.fake.tables.files.push(
        { id: "f-1", tenantId: T1, lifecycleId: LC, lifecycleState: "Spare", deletedAt: null },
        {
          id: "f-2",
          tenantId: T1,
          lifecycleId: LC,
          lifecycleState: "Spare",
          deletedAt: "2026-12-01T00:00:00Z",
        }
      );
      const res = await call(PUT, "PUT", { stateId: S_SPARE, name: "Parked" });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe(
        '"Spare" cannot be renamed while 2 files are in it. Move them to another state first, or add a new state instead.'
      );
      expect(stateRow(S_SPARE)?.name).toBe("Spare");
    });

    it("refuses while a part of the workspace carries the name", async () => {
      state.fake.tables.parts.push({ id: "p-1", tenantId: T1, lifecycleState: "Spare" });
      const res = await call(PUT, "PUT", { stateId: S_SPARE, name: "Parked" });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(/while 1 part is in it/);
    });

    it("ignores files of another lifecycle and parts of another tenant", async () => {
      state.fake.tables.files.push({
        id: "f-3",
        tenantId: T1,
        lifecycleId: LC_THEIRS,
        lifecycleState: "Spare",
        deletedAt: null,
      });
      state.fake.tables.parts.push({ id: "p-2", tenantId: T2, lifecycleState: "Spare" });
      const res = await call(PUT, "PUT", { stateId: S_SPARE, name: "Parked" });
      expect(res.status).toBe(200);
      expect(stateRow(S_SPARE)?.name).toBe("Parked");
    });
  });
});

describe("DELETE /api/lifecycle/[lifecycleId]/states", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await call(DELETE, "DELETE", { stateId: S_SPARE })).status).toBe(403);
    expect(stateRow(S_SPARE)).toBeDefined();
  });

  it("does not delete another tenant's state named through the caller's own lifecycle", async () => {
    const res = await call(DELETE, "DELETE", { stateId: S_THEIRS });
    expect(res.status).toBe(404);
    expect(stateRow(S_THEIRS)).toBeDefined();
  });

  it("refuses while a transition names the state", async () => {
    const res = await call(DELETE, "DELETE", { stateId: S_REVIEW });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/referenced by transitions/);
  });

  it("refuses while a live file of this lifecycle is in the state, by its name", async () => {
    state.fake.tables.files.push({
      id: "f-1",
      tenantId: T1,
      lifecycleId: LC,
      lifecycleState: "Spare",
      deletedAt: null,
    });
    const res = await call(DELETE, "DELETE", { stateId: S_SPARE });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Cannot delete: 1 file(s) are in this state");
    expect(stateRow(S_SPARE)).toBeDefined();
  });

  it("deletes an unused state and records it", async () => {
    state.fake.tables.files.push({
      id: "f-gone",
      tenantId: T1,
      lifecycleId: LC,
      lifecycleState: "Spare",
      deletedAt: "2026-12-01T00:00:00Z",
    });
    const res = await call(DELETE, "DELETE", { stateId: S_SPARE });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(stateRow(S_SPARE)).toBeUndefined();
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "lifecycle_state.delete", entityId: S_SPARE }),
    ]);
  });
});
