import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * Renaming, re-defaulting and deleting a lifecycle. Pinned: another tenant's
 * lifecycle is not found, a lifecycle a live file uses cannot be deleted, and
 * a delete takes the lifecycle's states and transitions with it.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { PUT, DELETE } from "./route";

const T1 = "6a1c4b8e-0d3f-4e52-9a71-1b2c3d4e5f60";
const T2 = "7b2d5c9f-1e4a-4f63-8b82-2c3d4e5f6071";
const LC_STD = "0f6e2a51-6b1c-4d8e-9f20-3a4b5c6d7e81";
const LC_ALT = "1a7f3b62-7c2d-4e9f-8a31-4b5c6d7e8f92";
const LC_THEIRS = "2b804c73-8d3e-4fa0-9b42-5c6d7e8f9003";
const S_A = "3c915d84-9e4f-40b1-8c53-6d7e8f900114";
const S_B = "4da26e95-af50-41c2-9d64-7e8f90011225";
const S_THEIRS = "6fc480b7-c172-43e4-9f86-900112233447";

const admin = { id: "u-admin", tenantId: T1, role: { permissions: [PERMISSIONS.ADMIN_LIFECYCLE] } };
const viewer = { id: "u-viewer", tenantId: T1, role: { permissions: [] } };

const call = (
  handler: typeof PUT | typeof DELETE,
  method: string,
  lifecycleId: string,
  body?: unknown
) =>
  handler(
    new NextRequest(`http://localhost/api/lifecycle/${lifecycleId}`, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ lifecycleId }) }
  );
const put = (id: string, body: unknown) => call(PUT, "PUT", id, body);
const del = (id: string) => call(DELETE, "DELETE", id);

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    lifecycles: [
      { id: LC_STD, tenantId: T1, name: "Standard", isDefault: true },
      { id: LC_ALT, tenantId: T1, name: "Alternate", isDefault: false },
      { id: LC_THEIRS, tenantId: T2, name: "Theirs", isDefault: true },
    ],
    lifecycle_states: [
      { id: S_A, lifecycleId: LC_ALT, name: "Draft" },
      { id: S_B, lifecycleId: LC_ALT, name: "Done" },
      { id: S_THEIRS, lifecycleId: LC_THEIRS, name: "Theirs" },
    ],
    lifecycle_transitions: [
      {
        id: "8a000000-0000-4000-8000-000000000001",
        lifecycleId: LC_ALT,
        fromStateId: S_A,
        toStateId: S_B,
      },
    ],
    files: [
      { id: "f-live", tenantId: T1, lifecycleId: LC_STD, deletedAt: null },
      { id: "f-gone", tenantId: T1, lifecycleId: LC_ALT, deletedAt: "2026-12-01T00:00:00Z" },
    ],
  });
});

describe("PUT /api/lifecycle/[lifecycleId]", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await put(LC_ALT, { name: "X" })).status).toBe(403);
  });

  it("refuses a body with nothing to change, and a malformed id", async () => {
    expect((await put(LC_ALT, {})).status).toBe(400);
    expect((await put("not-a-uuid", { name: "X" })).status).toBe(400);
  });

  it("does not find another tenant's lifecycle", async () => {
    const res = await put(LC_THEIRS, { name: "Mine now" });
    expect(res.status).toBe(404);
    expect(state.fake.rows("lifecycles").find((l) => l.id === LC_THEIRS)?.name).toBe("Theirs");
  });

  it("renames, and records what changed", async () => {
    const res = await put(LC_ALT, { name: "Prototype" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: LC_ALT, name: "Prototype" });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({
        action: "lifecycle.update",
        entityId: LC_ALT,
        details: expect.objectContaining({
          changes: { name: { from: "Alternate", to: "Prototype" } },
        }),
      }),
    ]);
  });

  it("moves the default within this tenant only", async () => {
    expect((await put(LC_ALT, { isDefault: true })).status).toBe(200);
    const defaults = state.fake.rows("lifecycles").filter((l) => l.isDefault);
    expect(defaults.map((l) => l.id).sort()).toEqual([LC_ALT, LC_THEIRS].sort());
  });

  it("refuses a duplicate name", async () => {
    state.fake.failNext.update.lifecycles = { code: "23505", message: "duplicate key" };
    const res = await put(LC_ALT, { name: "Standard" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Lifecycle name already exists");
  });
});

describe("DELETE /api/lifecycle/[lifecycleId]", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await del(LC_ALT)).status).toBe(403);
    expect(state.fake.rows("lifecycles")).toHaveLength(3);
  });

  it("does not find another tenant's lifecycle, and leaves its states alone", async () => {
    expect((await del(LC_THEIRS)).status).toBe(404);
    expect(state.fake.rows("lifecycle_states").some((s) => s.id === S_THEIRS)).toBe(true);
  });

  it("refuses while a live file uses it", async () => {
    const res = await del(LC_STD);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("Cannot delete: 1 file(s) use this lifecycle");
  });

  it("asks the database to delete it in one call, for the caller's tenant, and records it", async () => {
    const res = await del(LC_ALT);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(state.fake.rpcCalls).toEqual([
      { fn: "delete_lifecycle", args: { p_tenant_id: T1, p_lifecycle_id: LC_ALT } },
    ]);
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "lifecycle.delete", entityId: LC_ALT }),
    ]);
  });

  it("never calls the function for a refused, foreign or in-use lifecycle", async () => {
    state.user = viewer;
    await del(LC_ALT);
    state.user = admin;
    await del(LC_THEIRS);
    await del(LC_STD);
    expect(state.fake.rpcCalls).toEqual([]);
  });

  it("is a 409 when files arrived between the count and the delete", async () => {
    state.fake.rpcResults.delete_lifecycle = {
      data: null,
      error: { code: "55006", message: "Cannot delete: 1 file(s) use this lifecycle" },
    };
    const res = await del(LC_ALT);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      "Files were added to this lifecycle while it was being deleted, so nothing was deleted."
    );
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });

  it("is a 404 when the function does not find it for this tenant", async () => {
    state.fake.rpcResults.delete_lifecycle = {
      data: null,
      error: { code: "P0002", message: "Lifecycle not found" },
    };
    expect((await del(LC_ALT)).status).toBe(404);
  });

  it("says nothing was deleted on any other failure, without the database's text", async () => {
    state.fake.rpcResults.delete_lifecycle = {
      data: null,
      error: { code: "57014", message: "canceling statement due to statement timeout" },
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await del(LC_ALT);
    spy.mockRestore();
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).toMatch(/Nothing was deleted/);
    expect(error).not.toMatch(/timeout/);
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });
});
