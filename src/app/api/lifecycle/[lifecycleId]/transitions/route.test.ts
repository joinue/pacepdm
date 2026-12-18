import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";
import { PERMISSIONS } from "@/lib/permissions";

/**
 * A lifecycle's transitions. `lifecycle_transitions` has no tenantId, so
 * what is pinned is that both handlers reach it only through a lifecycle of
 * the caller's tenant, and a new transition joins two of that lifecycle's
 * own states.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { POST, DELETE } from "./route";

const T1 = "6a1c4b8e-0d3f-4e52-9a71-1b2c3d4e5f60";
const T2 = "7b2d5c9f-1e4a-4f63-8b82-2c3d4e5f6071";
const LC = "0f6e2a51-6b1c-4d8e-9f20-3a4b5c6d7e81";
const LC_THEIRS = "2b804c73-8d3e-4fa0-9b42-5c6d7e8f9003";
const S_WIP = "3c915d84-9e4f-40b1-8c53-6d7e8f900114";
const S_REL = "4da26e95-af50-41c2-9d64-7e8f90011225";
const S_THEIRS = "6fc480b7-c172-43e4-9f86-900112233447";
const TR_MINE = "8a000000-0000-4000-8000-000000000001";
const TR_THEIRS = "8a000000-0000-4000-8000-000000000002";

const admin = { id: "u-admin", tenantId: T1, role: { permissions: [PERMISSIONS.ADMIN_LIFECYCLE] } };
const viewer = { id: "u-viewer", tenantId: T1, role: { permissions: [] } };

const call = (handler: typeof POST, method: string, body: unknown, lifecycleId: string = LC) =>
  handler(
    new NextRequest(`http://localhost/api/lifecycle/${lifecycleId}/transitions`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ lifecycleId }) }
  );
const post = (body: unknown, lifecycleId?: string) => call(POST, "POST", body, lifecycleId);
const del = (body: unknown, lifecycleId?: string) => call(DELETE, "DELETE", body, lifecycleId);

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    lifecycles: [
      { id: LC, tenantId: T1, name: "Standard" },
      { id: LC_THEIRS, tenantId: T2, name: "Theirs" },
    ],
    lifecycle_states: [
      { id: S_WIP, lifecycleId: LC, name: "WIP" },
      { id: S_REL, lifecycleId: LC, name: "Released" },
      { id: S_THEIRS, lifecycleId: LC_THEIRS, name: "Theirs" },
    ],
    lifecycle_transitions: [
      {
        id: TR_MINE,
        lifecycleId: LC,
        fromStateId: S_WIP,
        toStateId: S_REL,
        name: "Release",
        requiresApproval: true,
        // What the route's embedded selects return; the fake keeps rows whole.
        fromState: { name: "WIP" },
        toState: { name: "Released" },
      },
      {
        id: TR_THEIRS,
        lifecycleId: LC_THEIRS,
        fromStateId: S_THEIRS,
        toStateId: S_THEIRS,
        name: "Theirs",
      },
    ],
  });
});

describe("POST /api/lifecycle/[lifecycleId]/transitions", () => {
  const valid = { fromStateId: S_REL, toStateId: S_WIP, name: "Reopen" };

  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await post(valid)).status).toBe(403);
  });

  it("refuses a body without valid state ids", async () => {
    expect((await post({ ...valid, fromStateId: "wip" })).status).toBe(400);
    expect((await post({ ...valid, name: "" })).status).toBe(400);
  });

  it("does not add a transition to another tenant's lifecycle", async () => {
    const res = await post({ fromStateId: S_THEIRS, toStateId: S_THEIRS, name: "X" }, LC_THEIRS);
    expect(res.status).toBe(404);
    expect(state.fake.rows("lifecycle_transitions")).toHaveLength(2);
  });

  it("refuses a state from outside this lifecycle", async () => {
    const res = await post({ fromStateId: S_WIP, toStateId: S_THEIRS, name: "Leak" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("One or both states not found in this lifecycle");
    expect(state.fake.rows("lifecycle_transitions")).toHaveLength(2);
  });

  it("creates the transition and records it", async () => {
    const res = await post({ ...valid, requiresApproval: true });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({
      lifecycleId: LC,
      fromStateId: S_REL,
      toStateId: S_WIP,
      name: "Reopen",
      requiresApproval: true,
      approvalRoles: [],
    });
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({ action: "lifecycle_transition.create", entityId: created.id }),
    ]);
  });
});

describe("DELETE /api/lifecycle/[lifecycleId]/transitions", () => {
  it("refuses without the lifecycle permission", async () => {
    state.user = viewer;
    expect((await del({ transitionId: TR_MINE })).status).toBe(403);
  });

  it("refuses a malformed transition id", async () => {
    expect((await del({ transitionId: "tr-1" })).status).toBe(400);
  });

  it("does not find another tenant's lifecycle", async () => {
    expect((await del({ transitionId: TR_THEIRS }, LC_THEIRS)).status).toBe(404);
    expect(state.fake.rows("lifecycle_transitions")).toHaveLength(2);
  });

  it("does not find a transition of another lifecycle, and records nothing", async () => {
    const res = await del({ transitionId: TR_THEIRS });
    expect(res.status).toBe(404);
    expect(state.fake.rows("lifecycle_transitions")).toHaveLength(2);
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });

  it("deletes the transition and records what it was", async () => {
    const res = await del({ transitionId: TR_MINE });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(state.fake.rows("lifecycle_transitions").map((t) => t.id)).toEqual([TR_THEIRS]);
    expect(state.fake.rows("audit_logs")).toEqual([
      expect.objectContaining({
        action: "lifecycle_transition.delete",
        entityId: TR_MINE,
        details: {
          lifecycleId: LC,
          name: "Release",
          from: "WIP",
          to: "Released",
          requiresApproval: true,
        },
      }),
    ]);
  });

  /**
   * AUD-003 CHG-5: the delete took the workflow assignment with it, and the
   * transition added back in its place had no approval. Taking a gate away
   * is now its own step.
   */
  it("refuses while an approval workflow is assigned to it, and deletes nothing", async () => {
    state.fake.tables.approval_workflow_assignments = [
      {
        id: "as-1",
        tenantId: T1,
        transitionId: TR_MINE,
        workflowId: "wf-1",
        workflow: { name: "Release sign-off" },
      },
    ];
    const res = await del({ transitionId: TR_MINE });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      '"Release" is approved through "Release sign-off". Remove that workflow from it under ' +
        "Admin, Workflows first: taking away a transition's approval is its own step."
    );
    expect(state.fake.rows("lifecycle_transitions").map((t) => t.id)).toContain(TR_MINE);
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });

  it("is not held up by another tenant's assignment naming the same id", async () => {
    state.fake.tables.approval_workflow_assignments = [
      { id: "as-2", tenantId: T2, transitionId: TR_MINE, workflowId: "wf-2" },
    ];
    expect((await del({ transitionId: TR_MINE })).status).toBe(200);
  });
});
