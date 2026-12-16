import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Starting an ECO from an issue, and asking an ECO or a project which issues
 * it answers.
 *
 * What is pinned: whether the issue may be linked is settled BEFORE the ECO
 * is created, so a refusal leaves nothing behind; a failure after it is
 * created says the ECO exists; a retry does not link twice; and the reverse
 * view is served from `/api/issues`, with a project's issues only for
 * someone who can see the board.
 */

const state = vi.hoisted(() => ({
  fake: null as unknown as FakeSupabase,
  user: null as null | Record<string, unknown>,
}));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/auth", () => ({ getApiTenantUser: () => Promise.resolve(state.user) }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));

import { POST as CREATE_ECO } from "../ecos/route";
import { GET as LIST } from "./route";
import { GET as LINK_COUNTS } from "./link-counts/route";

const TENANT = "tenant-1";
const ISSUE_ID = "11111111-1111-4111-8111-111111111111";
const WITHDRAWN_ID = "12121212-1212-4212-8212-121212121212";
const ECO_ID = "22222222-2222-4222-8222-222222222222";
const PROJECT_ID = "44444444-4444-4444-8444-444444444444";
const noParams = { params: Promise.resolve({}) };

const erin = {
  id: "erin",
  tenantId: TENANT,
  fullName: "Erin",
  roleId: "role-eng",
  role: { permissions: ["eco.create", "issue.manage"] },
};
const withoutIssues = { ...erin, role: { permissions: ["eco.create"] } };
const onTheBoard = {
  ...erin,
  role: { permissions: ["eco.create", "issue.manage", "project.view"] },
};

function post(body: unknown, headers: Record<string, string> = {}) {
  return CREATE_ECO(
    new NextRequest("http://localhost/api/ecos", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    noParams
  );
}
const get = (search: string) =>
  new NextRequest(`http://localhost/api/issues${search}`, { method: "GET" });

const ecos = () => state.fake.rows("ecos");
const links = () => state.fake.rows("issue_links");
const issue = () => state.fake.rows("issues")[0];

function anIssue(overrides: Record<string, unknown> = {}) {
  return {
    id: ISSUE_ID,
    tenantId: TENANT,
    number: 42,
    title: "Bracket cracks at the weld",
    body: "Third unit this month.",
    status: "OPEN",
    reporterId: "sam",
    ownerId: null,
    deletedAt: null,
    ...overrides,
  };
}

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  state.fake = createFakeSupabase({
    issues: [anIssue()],
    issue_links: [],
    ecos: [],
    projects: [],
    project_stages: [],
    tenant_users: [
      { id: "erin", tenantId: TENANT, fullName: "Erin", roleId: "role-eng", isActive: true },
    ],
    roles: [{ id: "role-eng", tenantId: TENANT, permissions: ["eco.create", "issue.manage"] }],
    ...extra,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user = erin;
  seed();
});

describe("POST /api/ecos with an issueId", () => {
  it("creates the ECO and links it as the work that answers the issue", async () => {
    const res = await post({ title: "Change the weld spec", issueId: ISSUE_ID });
    const eco = await res.json();

    expect(res.status).toBe(200);
    expect(links()).toEqual([
      expect.objectContaining({ issueId: ISSUE_ID, ecoId: eco.id, linkedById: "erin" }),
    ]);
    // Nobody owned it, so whoever started the work has it; and it stays open.
    expect(issue()).toMatchObject({ status: "ACKNOWLEDGED", ownerId: "erin" });
  });

  it("creates nothing when the issue may not be linked", async () => {
    state.user = withoutIssues;
    expect((await post({ title: "x", issueId: ISSUE_ID })).status).toBe(403);

    state.user = { ...erin, tenant: { settings: { sectionIssues: false } } };
    expect((await post({ title: "x", issueId: ISSUE_ID })).status).toBe(404);

    state.user = erin;
    issue().status = "RESOLVED";
    expect((await post({ title: "x", issueId: ISSUE_ID })).status).toBe(409);

    issue().status = "OPEN";
    issue().tenantId = "tenant-OTHER";
    expect((await post({ title: "x", issueId: ISSUE_ID })).status).toBe(404);

    expect(ecos()).toHaveLength(0);
    expect(links()).toHaveLength(0);
  });

  it("says the ECO exists when only the link could not be written", async () => {
    state.fake.failNext.insert.issue_links = { code: "XX000", message: "boom" };
    const res = await post({ title: "Change the weld spec", issueId: ISSUE_ID });
    const body = await res.json();

    expect(res.status).toBe(500);
    expect(body.error).toBe(
      "ECO-0001 was created, but could not be linked to ISS-0042. Link it from the issue."
    );
    expect(ecos()).toHaveLength(1);
  });

  it("does not link twice when the same request is sent again", async () => {
    const send = () =>
      post({ title: "Change the weld spec", issueId: ISSUE_ID }, { "idempotency-key": "k-1" });
    const first = await (await send()).json();
    const second = await send();

    expect(second.status).toBe(200);
    expect((await second.json()).id).toBe(first.id);
    expect(ecos()).toHaveLength(1);
    expect(links()).toHaveLength(1);
  });

  it("still creates an ECO the ordinary way, with no issue", async () => {
    state.user = withoutIssues;
    expect((await post({ title: "Unrelated change" })).status).toBe(200);
    expect(links()).toHaveLength(0);
  });
});

describe("the issues an ECO or a project answers", () => {
  beforeEach(() => {
    seed({
      issues: [
        anIssue({ status: "ACKNOWLEDGED", ownerId: "erin" }),
        anIssue({ id: WITHDRAWN_ID, number: 43, deletedAt: "2026-12-02T00:00:00Z" }),
      ],
      ecos: [
        {
          id: ECO_ID,
          tenantId: TENANT,
          ecoNumber: "ECO-0012",
          title: "Longer screw",
          status: "DRAFT",
          deletedAt: null,
        },
      ],
      projects: [
        {
          id: PROJECT_ID,
          tenantId: TENANT,
          name: "Bracket redesign",
          archivedAt: null,
          stageId: "s-1",
        },
      ],
      project_stages: [{ id: "s-1", tenantId: TENANT, isDone: false }],
      issue_links: [
        { id: "l-1", tenantId: TENANT, issueId: ISSUE_ID, ecoId: ECO_ID, projectId: null },
        { id: "l-2", tenantId: TENANT, issueId: WITHDRAWN_ID, ecoId: ECO_ID, projectId: null },
        { id: "l-3", tenantId: TENANT, issueId: ISSUE_ID, ecoId: null, projectId: PROJECT_ID },
        { id: "l-4", tenantId: TENANT, issueId: WITHDRAWN_ID, ecoId: null, projectId: PROJECT_ID },
      ],
    });
  });

  it("lists an ECO's issues for anyone, leaving out a withdrawn one", async () => {
    state.user = { ...erin, role: { permissions: ["file.view"] } };
    const body = await (await LIST(get(`?eco=${ECO_ID}`), noParams)).json();

    expect(body.issues).toHaveLength(1);
    expect(body.issues[0]).toMatchObject({ id: ISSUE_ID, number: 42, display: "IN_PROGRESS" });
  });

  it("lists a project's issues only for someone who can see the board", async () => {
    expect((await LIST(get(`?project=${PROJECT_ID}`), noParams)).status).toBe(403);

    state.user = onTheBoard;
    const body = await (await LIST(get(`?project=${PROJECT_ID}`), noParams)).json();
    expect(body.issues.map((i: { id: string }) => i.id)).toEqual([ISSUE_ID]);
  });

  it("counts each project's issues for the board in one call", async () => {
    expect((await LINK_COUNTS(get("/link-counts"), noParams)).status).toBe(403);

    state.user = onTheBoard;
    const body = await (await LINK_COUNTS(get("/link-counts"), noParams)).json();
    // One, not two: the withdrawn issue does not count.
    expect(body).toEqual({ projects: { [PROJECT_ID]: 1 } });
  });
});
