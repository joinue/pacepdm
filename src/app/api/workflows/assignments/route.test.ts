import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Wiring a workflow to a trigger. Pinned: the workflow and the transition must
 * be the caller's tenant's, an assignment names exactly one trigger the engine
 * asks about, a trigger gets one workflow, and removing an assignment that is
 * not there is a 404, not a success.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { POST, DELETE } from "./route";

const T = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WF = "33333333-3333-4333-8333-333333333333";
const WF_THEIRS = "44444444-4444-4444-8444-444444444444";
const LC = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const LC_THEIRS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const TR = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const TR_TAKEN = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const TR_THEIRS = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3";
const ASSIGNMENT = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
const ASSIGNMENT_THEIRS = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";

const admin = { id: "u-admin", tenantId: T, role: { permissions: ["admin.settings"] } };
const engineer = { id: "u-eng", tenantId: T, role: { permissions: ["file.edit"] } };

const call = (handler: typeof POST, method: string, body: unknown) =>
  handler(
    new NextRequest("http://localhost/api/workflows/assignments", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({}) }
  );
const post = (body: unknown) => call(POST, "POST", body);
const del = (body: unknown) => call(DELETE, "DELETE", body);

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_workflows: [
      { id: WF, tenantId: T, name: "Release review", isActive: true },
      { id: WF_THEIRS, tenantId: OTHER, name: "Theirs", isActive: true },
    ],
    lifecycles: [
      { id: LC, tenantId: T, name: "Standard" },
      { id: LC_THEIRS, tenantId: OTHER, name: "Theirs" },
    ],
    lifecycle_transitions: [
      { id: TR, lifecycleId: LC, name: "Release" },
      { id: TR_TAKEN, lifecycleId: LC, name: "Submit" },
      { id: TR_THEIRS, lifecycleId: LC_THEIRS, name: "Their release" },
    ],
    approval_workflow_assignments: [
      { id: ASSIGNMENT, tenantId: T, workflowId: WF, transitionId: TR_TAKEN, ecoTrigger: null },
      {
        id: ASSIGNMENT_THEIRS,
        tenantId: OTHER,
        workflowId: WF_THEIRS,
        transitionId: null,
        ecoTrigger: "SUBMITTED",
      },
    ],
  });
});

describe("POST /api/workflows/assignments", () => {
  it("is a 401 without a session and a 403 without admin.settings", async () => {
    state.user = null;
    expect((await post({ workflowId: WF, transitionId: TR })).status).toBe(401);
    state.user = engineer;
    expect((await post({ workflowId: WF, transitionId: TR })).status).toBe(403);
  });

  it("is a 400 unless exactly one known trigger is named", async () => {
    expect((await post({ workflowId: WF })).status).toBe(400);
    expect((await post({ workflowId: WF, transitionId: TR, ecoTrigger: "SUBMITTED" })).status).toBe(
      400
    );
    expect((await post({ workflowId: WF, ecoTrigger: "APPROVED" })).status).toBe(400);
    expect((await post({ workflowId: "wf-1", transitionId: TR })).status).toBe(400);
  });

  it("is a 404 for another tenant's workflow, and links nothing", async () => {
    const res = await post({ workflowId: WF_THEIRS, transitionId: TR });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Workflow not found");
    expect(state.fake.rows("approval_workflow_assignments")).toHaveLength(2);
  });

  it("is a 404 for another tenant's transition, and links nothing", async () => {
    const res = await post({ workflowId: WF, transitionId: TR_THEIRS });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Transition not found");
    expect(state.fake.rows("approval_workflow_assignments")).toHaveLength(2);
  });

  it("refuses a second workflow on a transition that already has one", async () => {
    expect((await post({ workflowId: WF, transitionId: TR_TAKEN })).status).toBe(409);
  });

  it("does not count another tenant's assignment against the ECO trigger", async () => {
    const res = await post({ workflowId: WF, ecoTrigger: "SUBMITTED" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      tenantId: T,
      workflowId: WF,
      transitionId: null,
      ecoTrigger: "SUBMITTED",
    });
  });

  it("links the workflow to the transition and audits it", async () => {
    const res = await post({ workflowId: WF, transitionId: TR });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({ tenantId: T, workflowId: WF, transitionId: TR });
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({
      action: "workflow_assignment.create",
      entityId: created.id,
      details: { workflowId: WF, transitionId: TR, ecoTrigger: null },
    });
  });
});

describe("DELETE /api/workflows/assignments", () => {
  it("is a 403 without admin.settings", async () => {
    state.user = engineer;
    expect((await del({ assignmentId: ASSIGNMENT })).status).toBe(403);
  });

  it("is a 400 for a malformed id", async () => {
    expect((await del({ assignmentId: "a-1" })).status).toBe(400);
  });

  it("is a 404 for another tenant's assignment, removes nothing and audits nothing", async () => {
    expect((await del({ assignmentId: ASSIGNMENT_THEIRS })).status).toBe(404);
    expect(state.fake.rows("approval_workflow_assignments")).toHaveLength(2);
    expect(state.fake.rows("audit_logs")).toHaveLength(0);
  });

  it("removes the assignment and audits it", async () => {
    const res = await del({ assignmentId: ASSIGNMENT });
    expect(await res.json()).toEqual({ success: true });
    expect(state.fake.rows("approval_workflow_assignments").map((a) => a.id)).toEqual([
      ASSIGNMENT_THEIRS,
    ]);
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({
      action: "workflow_assignment.delete",
      entityId: ASSIGNMENT,
    });
  });
});
