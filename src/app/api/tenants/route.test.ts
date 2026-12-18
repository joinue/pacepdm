import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * What a new workspace is given for approvals.
 *
 * It was seeded with one workflow, assigned to the file transition "Approve &
 * Release". Nothing was assigned to ECOs, so an ECO moved by status buttons:
 * one person could click it from Draft to Implemented and nothing recorded an
 * approval. A new workspace now routes ECOs through Approvals from day one.
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));
vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    auth: {
      getClaims: async () => ({ data: { claims: { sub: "auth-1", email: "ana@example.com" } } }),
    },
  }),
}));

import { POST } from "./route";
import { enabledSections } from "@/lib/workspace-sections";

const create = (cookie?: string) =>
  POST(
    new NextRequest("http://localhost/api/tenants", {
      method: "POST",
      body: JSON.stringify({ companyName: "Bracket Works", fullName: "Ana Ruiz" }),
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    })
  );

beforeEach(() => {
  state.fake = createFakeSupabase();
});

/**
 * Projects, Updates and Lead Times are not part of the core job, so a new
 * workspace starts without them and turns on what it wants. Existing
 * workspaces are untouched: they have no such settings, which reads as on.
 */
describe("POST /api/tenants — the clock a new workspace starts with", () => {
  it("takes its creator's browser zone, from the cookie the sign-up page wrote", async () => {
    await create("pace-tz=America%2FPhoenix");
    expect(state.fake.rows("tenants")[0].settings).toMatchObject({ timezone: "America/Phoenix" });
  });

  it("starts with none when the cookie is missing or not a real zone", async () => {
    await create("pace-tz=Mars%2FOlympus");
    expect(state.fake.rows("tenants")[0].settings).not.toHaveProperty("timezone");
  });
});

describe("POST /api/tenants — the sections a new workspace starts with", () => {
  it("starts the workspace with the optional sections switched off", async () => {
    await create();
    const [tenant] = state.fake.rows("tenants");

    expect(tenant.settings).toEqual({
      sectionProjects: false,
      sectionChangeLog: false,
      sectionLeadTimes: false,
      sectionIssues: false,
    });
    expect(enabledSections(tenant.settings)).toEqual({
      projects: false,
      changeLog: false,
      leadTimes: false,
      issues: false,
    });
    // A workspace from before the switches existed still has every section.
    expect(enabledSections({})).toEqual({
      projects: true,
      changeLog: true,
      leadTimes: true,
      issues: true,
    });
  });
});

describe("POST /api/tenants — approval workflows a new workspace starts with", () => {
  it("creates the workspace", async () => {
    const res = await create();
    expect(res.status).toBe(200);
    expect(state.fake.rows("tenants")).toHaveLength(1);
  });

  it("seeds an ECO approval workflow of its own, assigned to ECO submission", async () => {
    await create();
    const workflows = state.fake.rows("approval_workflows");
    const eco = workflows.find((w) => w.name === "Standard ECO Approval")!;
    expect(eco).toMatchObject({ isActive: true });

    // Routed when the ECO is submitted, and not tied to a file transition.
    expect(state.fake.rows("approval_workflow_assignments")).toContainEqual(
      expect.objectContaining({ workflowId: eco.id, ecoTrigger: "SUBMITTED", transitionId: null })
    );
  });

  it("makes it one step: any one member of Approvers, signing as Approved", async () => {
    await create();
    const eco = state.fake
      .rows("approval_workflows")
      .find((w) => w.name === "Standard ECO Approval")!;
    const approvers = state.fake.rows("approval_groups").find((g) => g.name === "Approvers")!;

    expect(
      state.fake.rows("approval_workflow_steps").filter((s) => s.workflowId === eco.id)
    ).toEqual([
      expect.objectContaining({
        groupId: approvers.id,
        stepOrder: 1,
        approvalMode: "ANY",
        // Not the release workflow's label: that one would make an ECO
        // sign-off read `Sign off as "Released"`.
        signatureLabel: "Approved",
      }),
    ]);
  });

  it("keeps the file release workflow separate, still assigned to its transition", async () => {
    await create();
    const release = state.fake
      .rows("approval_workflows")
      .find((w) => w.name === "Standard Release Approval")!;
    const assignment = state.fake
      .rows("approval_workflow_assignments")
      .find((a) => a.workflowId === release.id)!;
    expect(assignment.ecoTrigger).toBeNull();
    expect(assignment.transitionId).toEqual(expect.any(String));
  });

  it("puts the person who created the workspace in Approvers, so an ECO has someone to decide it", async () => {
    await create();
    const creator = state.fake.rows("tenant_users")[0];
    expect(state.fake.rows("approval_group_members")).toContainEqual(
      expect.objectContaining({ userId: creator.id })
    );
  });
});

describe("POST /api/tenants — the founding record", () => {
  it("writes the workspace's first audit row, naming its founder", async () => {
    await create();
    const [tenant] = state.fake.rows("tenants");
    const [founder] = state.fake.rows("tenant_users");
    const audit = state.fake.rows("audit_logs");
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tenantId: tenant.id,
      userId: founder.id,
      action: "tenant.create",
      entityType: "tenant",
      entityId: tenant.id,
    });
  });

  it("sends someone who already has a workspace there instead of making a second", async () => {
    await create();
    const res = await create();
    expect(res.status).toBe(409);
    expect(state.fake.rows("tenants")).toHaveLength(1);
  });
});
