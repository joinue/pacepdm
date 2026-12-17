import { describe, it, expect, vi, beforeEach } from "vitest";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Telling an issue's owner when the work linked to it finishes or stops.
 *
 * What is pinned: the issue is never closed for them, only asked about; a
 * notice always reaches someone; an issue that still has other live work is
 * told so instead of being called done or abandoned; closed and withdrawn
 * issues, and a workspace with Issues switched off, hear nothing; and a
 * failure here never fails the work that triggered it.
 */

const state = vi.hoisted(() => ({ fake: null as unknown as FakeSupabase }));

vi.mock("@/lib/db", () => ({ getServiceClient: () => state.fake.client }));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/notifications", () => ({
  notify: vi.fn().mockResolvedValue(undefined),
  sideEffect: (p: Promise<unknown>) => p,
}));
vi.mock("@/lib/log", () => ({ log: { error: vi.fn(), warn: vi.fn() } }));

import {
  tellIssueOwners,
  tellIssueOwnersOfRejection,
  tellIssueOwnersOfStageMove,
} from "./issue-store";
import { notify } from "@/lib/notifications";
import { log } from "@/lib/log";

const TENANT = "tenant-1";
const ISSUE = "issue-1";
const ECO = "eco-1";
const OTHER_ECO = "eco-2";
const PROJECT = "project-1";

const told = () => vi.mocked(notify).mock.calls.map(([sent]) => sent);

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  state.fake = createFakeSupabase({
    tenants: [{ id: TENANT, settings: {} }],
    issues: [
      {
        id: ISSUE,
        tenantId: TENANT,
        number: 42,
        title: "Bracket cracks at the weld",
        status: "ACKNOWLEDGED",
        ownerId: "erin",
        reporterId: "sam",
        deletedAt: null,
      },
    ],
    issue_links: [{ id: "l-1", tenantId: TENANT, issueId: ISSUE, ecoId: ECO, projectId: null }],
    ecos: [
      {
        id: ECO,
        tenantId: TENANT,
        ecoNumber: "ECO-0012",
        title: "Longer screw",
        status: "IMPLEMENTED",
        deletedAt: null,
      },
      {
        id: OTHER_ECO,
        tenantId: TENANT,
        ecoNumber: "ECO-0013",
        title: "New weld spec",
        status: "DRAFT",
        deletedAt: null,
      },
    ],
    projects: [
      {
        id: PROJECT,
        tenantId: TENANT,
        name: "Bracket redesign",
        archivedAt: null,
        stageId: "s-design",
      },
    ],
    project_stages: [
      { id: "s-design", tenantId: TENANT, isDone: false },
      { id: "s-test", tenantId: TENANT, isDone: false },
      { id: "s-launched", tenantId: TENANT, isDone: true },
    ],
    tenant_users: [
      { id: "erin", tenantId: TENANT, fullName: "Erin", roleId: "role-eng", isActive: true },
      { id: "bo", tenantId: TENANT, fullName: "Bo", roleId: "role-eng", isActive: true },
      { id: "gone", tenantId: TENANT, fullName: "Gone", roleId: "role-eng", isActive: false },
      { id: "sam", tenantId: TENANT, fullName: "Sam", roleId: "role-sales", isActive: true },
    ],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["issue.manage"] },
      { id: "role-sales", tenantId: TENANT, permissions: ["file.view"] },
    ],
    ...extra,
  });
}

const implemented = () =>
  tellIssueOwners({
    tenantId: TENANT,
    actorId: "bo",
    target: { ecoId: ECO },
    outcome: "finished",
    what: "ECO-0012 is implemented",
  });
const rejected = () =>
  tellIssueOwners({
    tenantId: TENANT,
    actorId: "bo",
    target: { ecoId: ECO },
    outcome: "stopped",
    what: "ECO-0012 was rejected",
  });

beforeEach(() => {
  vi.clearAllMocks();
  seed();
});

describe("tellIssueOwners", () => {
  it("asks the owner whether the issue is solved when its work finishes, and closes nothing", async () => {
    await implemented();

    expect(told()).toEqual([
      expect.objectContaining({
        userIds: ["erin"],
        type: "issue",
        link: `/issues/${ISSUE}`,
        title: "ECO-0012 is implemented. Resolve ISS-0042?",
        actorId: "bo",
      }),
    ]);
    expect(told()[0].message).toMatch(
      /^Bracket cracks at the weld\. Resolve it if the problem is solved/
    );
    expect(state.fake.rows("issues")[0].status).toBe("ACKNOWLEDGED");
  });

  it("says the issue has no work behind it when its work stops", async () => {
    await rejected();
    expect(told()[0]).toMatchObject({
      userIds: ["erin"],
      title: "ECO-0012 was rejected. ISS-0042 has no work behind it",
    });
  });

  it("goes to everyone who can manage issues when there is no owner, or the owner has left", async () => {
    state.fake.rows("issues")[0].ownerId = null;
    await implemented();
    expect([...told()[0].userIds].sort()).toEqual(["bo", "erin"]);

    vi.clearAllMocks();
    state.fake.rows("issues")[0].ownerId = "gone";
    await implemented();
    expect([...told()[0].userIds].sort()).toEqual(["bo", "erin"]);
  });

  it("does not call an issue done, or abandoned, while other work on it is still going", async () => {
    state.fake.rows("issue_links").push({
      id: "l-2",
      tenantId: TENANT,
      issueId: ISSUE,
      ecoId: OTHER_ECO,
      projectId: null,
    });

    await implemented();
    expect(told()[0]).toMatchObject({
      title: "ECO-0012 is implemented: ISS-0042",
      message: "Bracket cracks at the weld. Other work linked to this issue is still going.",
    });

    vi.clearAllMocks();
    await rejected();
    expect(told()[0].title).toBe("ECO-0012 was rejected: ISS-0042");
  });

  it("tells nobody about a closed or withdrawn issue, or work no issue is linked to", async () => {
    state.fake.rows("issues")[0].status = "RESOLVED";
    await implemented();

    state.fake.rows("issues")[0].status = "ACKNOWLEDGED";
    state.fake.rows("issues")[0].deletedAt = "2026-12-02T00:00:00Z";
    await implemented();

    state.fake.rows("issues")[0].deletedAt = null;
    await tellIssueOwners({
      tenantId: TENANT,
      target: { ecoId: OTHER_ECO },
      outcome: "finished",
      what: "ECO-0013 is implemented",
    });

    expect(notify).not.toHaveBeenCalled();
  });

  it("tells nobody in a workspace that has switched Issues off", async () => {
    state.fake.rows("tenants")[0].settings = { sectionIssues: false };
    await implemented();
    expect(notify).not.toHaveBeenCalled();
  });

  it("never names a project, whatever it is handed about one", async () => {
    state.fake.rows("issue_links")[0] = {
      id: "l-1",
      tenantId: TENANT,
      issueId: ISSUE,
      ecoId: null,
      projectId: PROJECT,
    };
    await tellIssueOwners({
      tenantId: TENANT,
      target: { projectId: PROJECT },
      outcome: "stopped",
      what: "The linked project was archived",
    });

    expect(told()[0].title).toBe("The linked project was archived. ISS-0042 has no work behind it");
    expect(JSON.stringify(told()[0])).not.toContain("Bracket redesign");
  });

  it("does not fail the work that triggered it when it cannot be done", async () => {
    state.fake = null as unknown as FakeSupabase;
    await expect(implemented()).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});

describe("tellIssueOwnersOfStageMove", () => {
  beforeEach(() => {
    state.fake.rows("issue_links")[0] = {
      id: "l-1",
      tenantId: TENANT,
      issueId: ISSUE,
      ecoId: null,
      projectId: PROJECT,
    };
  });
  const move = (fromStageId: string, toStageId: string) =>
    tellIssueOwnersOfStageMove({
      tenantId: TENANT,
      actorId: "bo",
      projectId: PROJECT,
      fromStageId,
      toStageId,
    });

  it("asks when the project has just reached a finished stage", async () => {
    await move("s-test", "s-launched");
    expect(told()[0]).toMatchObject({
      userIds: ["erin"],
      title: "The linked project is finished. Resolve ISS-0042?",
    });
  });

  it("says nothing for a move between unfinished stages, or back out of a finished one", async () => {
    await move("s-design", "s-test");
    await move("s-launched", "s-test");
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("tellIssueOwnersOfRejection", () => {
  const withRequest = (entityType: string, ecoStatus: string) => {
    state.fake.tables.approval_decisions = [{ id: "d-1", requestId: "r-1" }];
    state.fake.tables.approval_requests = [
      { id: "r-1", tenantId: TENANT, entityType, entityId: ECO },
    ];
    state.fake.rows("ecos")[0].status = ecoStatus;
  };
  const decide = () =>
    tellIssueOwnersOfRejection({ tenantId: TENANT, actorId: "bo", decisionId: "d-1" });

  it("tells the owner when the rejection landed on an ECO an issue was waiting on", async () => {
    withRequest("eco", "REJECTED");
    await decide();
    expect(told()[0]).toMatchObject({
      userIds: ["erin"],
      title: "ECO-0012 was rejected. ISS-0042 has no work behind it",
    });
  });

  it("says nothing when the ECO had moved on, or the request was not an ECO's", async () => {
    withRequest("eco", "IMPLEMENTED");
    await decide();

    withRequest("file", "REJECTED");
    await decide();

    expect(notify).not.toHaveBeenCalled();
  });

  it("finds nothing from a decision in another workspace", async () => {
    withRequest("eco", "REJECTED");
    state.fake.tables.approval_requests[0].tenantId = "tenant-OTHER";
    await decide();
    expect(notify).not.toHaveBeenCalled();
  });
});
