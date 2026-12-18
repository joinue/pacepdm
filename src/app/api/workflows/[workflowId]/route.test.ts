import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Editing and deleting one workflow. Pinned: another tenant's workflow is a
 * 404 (and untouched), a workflow with pending requests cannot be deleted,
 * one with history is archived and unassigned rather than deleted, and a
 * failed count is not read as "no requests".
 */

const state: { fake: FakeSupabase; user: unknown } = { fake: createFakeSupabase(), user: null };
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));

import { PUT, DELETE } from "./route";

const T = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const WF = "33333333-3333-4333-8333-333333333333";
const WF_THEIRS = "44444444-4444-4444-8444-444444444444";
const MISSING = "55555555-5555-4555-8555-555555555555";

const admin = { id: "u-admin", tenantId: T, role: { permissions: ["admin.settings"] } };
const engineer = { id: "u-eng", tenantId: T, role: { permissions: ["file.edit"] } };

const call = (
  handler: typeof PUT | typeof DELETE,
  method: string,
  workflowId: string,
  body?: unknown
) =>
  handler(
    new NextRequest(`http://localhost/api/workflows/${workflowId}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ workflowId }) }
  );
const put = (id: string, body: unknown) => call(PUT, "PUT", id, body);
const del = (id: string) => call(DELETE, "DELETE", id);

beforeEach(() => {
  state.user = admin;
  state.fake = createFakeSupabase({
    approval_workflows: [
      { id: WF, tenantId: T, name: "Release review", description: null, isActive: true },
      { id: WF_THEIRS, tenantId: OTHER, name: "Theirs", description: null, isActive: true },
    ],
    approval_workflow_assignments: [
      // An ECO trigger: archiving clears it, since an ECO with no workflow is
      // still decided by whoever holds the approve permission.
      { id: "a1", tenantId: T, workflowId: WF, transitionId: null, ecoTrigger: "SUBMITTED" },
    ],
  });
});

describe("PUT /api/workflows/[workflowId]", () => {
  it("is a 403 without admin.settings", async () => {
    state.user = engineer;
    expect((await put(WF, { name: "X" })).status).toBe(403);
  });

  it("is a 400 for a malformed id or an empty body", async () => {
    expect((await put("wf-1", { name: "X" })).status).toBe(400);
    expect((await put(WF, {})).status).toBe(400);
  });

  it("is a 404 for another tenant's workflow, and leaves it alone", async () => {
    const res = await put(WF_THEIRS, { isActive: false });
    expect(res.status).toBe(404);
    expect(state.fake.rows("approval_workflows").find((w) => w.id === WF_THEIRS)?.isActive).toBe(
      true
    );
  });

  it("is a 404, not a 500, for a workflow that does not exist", async () => {
    expect((await put(MISSING, { name: "X" })).status).toBe(404);
  });

  it("updates the workflow and audits what changed", async () => {
    const res = await put(WF, { isActive: false });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: WF, isActive: false });
    const [row] = state.fake.rows("audit_logs");
    expect(row).toMatchObject({ action: "workflow.update", entityId: WF });
    expect((row.details as { changes: unknown }).changes).toEqual({
      isActive: { from: true, to: false },
    });
  });
});

describe("DELETE /api/workflows/[workflowId]", () => {
  it("is a 403 without admin.settings", async () => {
    state.user = engineer;
    expect((await del(WF)).status).toBe(403);
  });

  it("is a 404 for another tenant's workflow, and deletes nothing", async () => {
    expect((await del(WF_THEIRS)).status).toBe(404);
    expect(state.fake.rows("approval_workflows")).toHaveLength(2);
  });

  it("refuses while a request is pending on the workflow", async () => {
    state.fake.tables.approval_requests = [
      { id: "r1", tenantId: T, workflowId: WF, status: "PENDING" },
    ];
    const res = await del(WF);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/1 pending approval request/);
    expect(state.fake.rows("approval_workflows")).toHaveLength(2);
  });

  it("archives and unassigns a workflow with history", async () => {
    state.fake.tables.approval_requests = [
      { id: "r1", tenantId: T, workflowId: WF, status: "APPROVED" },
    ];
    const res = await del(WF);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true, archived: true });
    expect(state.fake.rows("approval_workflows").find((w) => w.id === WF)?.isActive).toBe(false);
    expect(state.fake.rows("approval_workflow_assignments")).toHaveLength(0);
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({ action: "workflow.archive" });
  });

  /**
   * AUD-003 CHG-5: archiving cleared a transition's assignment and deleting
   * cascaded it, so a transition not marked Requires approval then ran with
   * no approval at all.
   */
  it("refuses to archive or delete a workflow that approves a transition", async () => {
    state.fake.tables.approval_workflow_assignments.push({
      id: "a2",
      tenantId: T,
      workflowId: WF,
      transitionId: "tr-1",
      ecoTrigger: null,
    });
    // With history (the archive path) and without (the delete path).
    for (const requests of [[{ id: "r1", tenantId: T, workflowId: WF, status: "APPROVED" }], []]) {
      state.fake.tables.approval_requests = requests;
      const res = await del(WF);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatch(
        /approves 1 lifecycle transition\. Remove it from that transition/
      );
    }
    expect(state.fake.rows("approval_workflows").find((w) => w.id === WF)?.isActive).not.toBe(
      false
    );
    expect(state.fake.rows("approval_workflow_assignments")).toHaveLength(2);
    expect(state.fake.rows("audit_logs")).toEqual([]);
  });

  it("does not count another tenant's transition assignments", async () => {
    state.fake.tables.approval_workflow_assignments.push({
      id: "a3",
      tenantId: OTHER,
      workflowId: WF,
      transitionId: "tr-9",
      ecoTrigger: null,
    });
    expect((await del(WF)).status).toBe(200);
  });

  it("does not count another tenant's requests as history", async () => {
    state.fake.tables.approval_requests = [
      { id: "r1", tenantId: OTHER, workflowId: WF, status: "APPROVED" },
    ];
    expect(await (await del(WF)).json()).toEqual({ success: true, archived: false });
  });

  it("deletes a never-used workflow outright", async () => {
    const res = await del(WF);
    expect(await res.json()).toEqual({ success: true, archived: false });
    expect(state.fake.rows("approval_workflows").map((w) => w.id)).toEqual([WF_THEIRS]);
    expect(state.fake.rows("audit_logs")[0]).toMatchObject({ action: "workflow.delete" });
  });

  it("does not read a failed count as no requests", async () => {
    state.fake.missingColumns.approval_requests = ["workflowId"];
    const res = await del(WF);
    expect(res.status).toBe(500);
    expect(state.fake.rows("approval_workflows")).toHaveLength(2);
  });
});
