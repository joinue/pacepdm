import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * A workflow's steps. Steps have no tenantId, so what is pinned is the
 * parent check: another tenant's workflow or group is a 404 and nothing is
 * written, a step from another workflow cannot be removed through this one,
 * and removing a step renumbers the rest.
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { POST, DELETE } from "./route";

const T = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WF = "33333333-3333-4333-8333-333333333333";
const WF_THEIRS = "44444444-4444-4444-8444-444444444444";
const GROUP = "66666666-6666-4666-8666-666666666666";
const GROUP_ARCHIVED = "77777777-7777-4777-8777-777777777777";
const GROUP_THEIRS = "88888888-8888-4888-8888-888888888888";
const STEP_1 = "99999999-9999-4999-8999-999999999991";
const STEP_2 = "99999999-9999-4999-8999-999999999992";
const STEP_3 = "99999999-9999-4999-8999-999999999993";
const STEP_THEIRS = "99999999-9999-4999-8999-999999999994";

const admin = { id: "u-admin", tenantId: T, role: { permissions: ["admin.settings"] } };
const engineer = { id: "u-eng", tenantId: T, role: { permissions: ["file.edit"] } };

const call = (handler: typeof POST, method: string, workflowId: string, body: unknown) =>
  handler(
    new NextRequest(`http://localhost/api/workflows/${workflowId}/steps`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ workflowId }) }
  );
const post = (workflowId: string, body: unknown) => call(POST, "POST", workflowId, body);
const del = (workflowId: string, body: unknown) => call(DELETE, "DELETE", workflowId, body);

const stepsOf = (workflowId: string) =>
  state.fake
    .rows("approval_workflow_steps")
    .filter((s) => s.workflowId === workflowId)
    .sort((a, b) => (a.stepOrder as number) - (b.stepOrder as number));

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_workflows: [
      { id: WF, tenantId: T, name: "Release review" },
      { id: WF_THEIRS, tenantId: OTHER, name: "Theirs" },
    ],
    approval_groups: [
      { id: GROUP, tenantId: T, name: "Engineering", isActive: true },
      { id: GROUP_ARCHIVED, tenantId: T, name: "Old", isActive: false },
      { id: GROUP_THEIRS, tenantId: OTHER, name: "Their group", isActive: true },
    ],
    approval_workflow_steps: [
      { id: STEP_1, workflowId: WF, groupId: GROUP, stepOrder: 1 },
      { id: STEP_2, workflowId: WF, groupId: GROUP, stepOrder: 2 },
      { id: STEP_3, workflowId: WF, groupId: GROUP, stepOrder: 3 },
      { id: STEP_THEIRS, workflowId: WF_THEIRS, groupId: GROUP_THEIRS, stepOrder: 1 },
    ],
    // Decided requests: history, not in flight. They never block a change.
    approval_requests: [
      { id: "r-approved", tenantId: T, workflowId: WF, status: "APPROVED" },
      { id: "r-rejected", tenantId: T, workflowId: WF, status: "REJECTED" },
      { id: "r-recalled", tenantId: T, workflowId: WF, status: "RECALLED" },
    ],
  });
});

const putOnWorkflow = (status: string, workflowId = WF, tenantId = T) =>
  state.fake.tables.approval_requests.push({
    id: `r-${status}-${workflowId}`,
    tenantId,
    workflowId,
    status,
  });

describe("POST /api/workflows/[workflowId]/steps", () => {
  it("is a 401 without a session and a 403 without admin.settings", async () => {
    state.user = null;
    expect((await post(WF, { groupId: GROUP })).status).toBe(401);
    state.user = engineer;
    expect((await post(WF, { groupId: GROUP })).status).toBe(403);
  });

  it("is a 400 for a malformed group id or approval mode", async () => {
    expect((await post(WF, { groupId: "g-1" })).status).toBe(400);
    expect((await post(WF, { groupId: GROUP, approvalMode: "SOME" })).status).toBe(400);
  });

  it("is a 404 for another tenant's workflow, and adds nothing", async () => {
    expect((await post(WF_THEIRS, { groupId: GROUP })).status).toBe(404);
    expect(stepsOf(WF_THEIRS)).toHaveLength(1);
  });

  it("is a 404 for another tenant's group, and adds nothing", async () => {
    const res = await post(WF, { groupId: GROUP_THEIRS });
    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("Group not found");
    expect(stepsOf(WF)).toHaveLength(3);
  });

  it("refuses an archived group", async () => {
    expect((await post(WF, { groupId: GROUP_ARCHIVED })).status).toBe(400);
  });

  it("appends the step after the last one, with defaults, and audits it", async () => {
    // The fake does not sort, so hold the rows as `order(stepOrder desc)` reads them.
    state.fake.tables.approval_workflow_steps.reverse();
    const res = await post(WF, { groupId: GROUP, signatureLabel: "  " });
    expect(res.status).toBe(200);
    const step = await res.json();
    expect(step).toMatchObject({
      workflowId: WF,
      groupId: GROUP,
      stepOrder: 4,
      approvalMode: "ANY",
      signatureLabel: "Approved",
      deadlineHours: null,
    });
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({
      action: "workflow_step.create",
      entityId: step.id,
      tenantId: T,
    });
  });
});

describe("DELETE /api/workflows/[workflowId]/steps", () => {
  it("is a 403 without admin.settings", async () => {
    state.user = engineer;
    expect((await del(WF, { stepId: STEP_1 })).status).toBe(403);
  });

  it("is a 400 for a malformed step id", async () => {
    expect((await del(WF, { stepId: "s-1" })).status).toBe(400);
  });

  it("is a 404 for another tenant's workflow, and removes nothing", async () => {
    expect((await del(WF_THEIRS, { stepId: STEP_THEIRS })).status).toBe(404);
    expect(stepsOf(WF_THEIRS)).toHaveLength(1);
  });

  it("is a 404 for a step that is not this workflow's, and audits nothing", async () => {
    const res = await del(WF, { stepId: STEP_THEIRS });
    expect(res.status).toBe(404);
    expect(stepsOf(WF_THEIRS)).toHaveLength(1);
    expect(state.fake.rows("audit_logs")).toHaveLength(0);
  });

  it("removes the step and renumbers the rest", async () => {
    const res = await del(WF, { stepId: STEP_2 });
    expect(await res.json()).toEqual({ success: true });
    expect(stepsOf(WF).map((s) => [s.id, s.stepOrder])).toEqual([
      [STEP_1, 1],
      [STEP_3, 2],
    ]);
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({
      action: "workflow_step.delete",
      entityId: STEP_2,
    });
  });

  it("says so when the renumber fails, without the database's text", async () => {
    state.fake.failNext.update.approval_workflow_steps = { message: "deadlock detected" };
    const res = await del(WF, { stepId: STEP_1 });
    expect(res.status).toBe(500);
    const { error } = await res.json();
    expect(error).toMatch(/could not be renumbered/);
    expect(error).not.toMatch(/deadlock/);
  });
});

describe("while a request is on the workflow", () => {
  it("refuses to add a step while one is pending, and adds nothing", async () => {
    putOnWorkflow("PENDING");
    const res = await post(WF, { groupId: GROUP });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe(
      "1 approval request is in progress on this workflow, so its steps cannot change until it is decided or recalled. To use different steps now, create a new workflow."
    );
    expect(stepsOf(WF)).toHaveLength(3);
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });

  it("refuses to remove a step while one is back for rework, and keeps the order", async () => {
    putOnWorkflow("REWORK");
    putOnWorkflow("PENDING");
    const res = await del(WF, { stepId: STEP_2 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/^2 approval requests are in progress/);
    expect(stepsOf(WF).map((s) => [s.id, s.stepOrder])).toEqual([
      [STEP_1, 1],
      [STEP_2, 2],
      [STEP_3, 3],
    ]);
  });

  it("is not held up by requests on another workflow or another tenant", async () => {
    putOnWorkflow("PENDING", WF_THEIRS, OTHER);
    putOnWorkflow("PENDING", WF_THEIRS, T);
    expect((await post(WF, { groupId: GROUP })).status).toBe(200);
    expect((await del(WF, { stepId: STEP_1 })).status).toBe(200);
  });
});
