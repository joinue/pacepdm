import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Issues: a problem reported to engineering, followed through to the fix.
 *
 * The rules worth pinning:
 *
 *   - Anyone with a session reports, reads and replies. Sales holds a
 *     read-only role, and they are who this is for.
 *   - Acting on an issue needs `issue.manage`, and a new issue tells everyone
 *     who holds it.
 *   - "In progress" is worked out from the linked work, so it stops being
 *     true when the work stops.
 *   - A project's name reaches only someone who can see the board.
 *   - Closing needs a sentence, and the reporter is sent it. A closed issue
 *     can come back.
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

import { GET as LIST, POST as REPORT } from "./route";
import { GET as COUNT } from "./count/route";
import { GET as OWNERS } from "./owners/route";
import { GET as READ, PATCH as EDIT, DELETE as WITHDRAW } from "./[issueId]/route";
import { POST as STATUS } from "./[issueId]/status/route";
import { PATCH as TRIAGE } from "./[issueId]/triage/route";
import { POST as REOPEN } from "./[issueId]/reopen/route";
import { POST as LINK, DELETE as UNLINK } from "./[issueId]/links/route";
import { GET as HISTORY } from "./[issueId]/history/route";
import { notify } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

const TENANT = "tenant-1";
const ISSUE_ID = "11111111-1111-4111-8111-111111111111";
const ECO_ID = "22222222-2222-4222-8222-222222222222";
const THEIR_ECO_ID = "33333333-3333-4333-8333-333333333333";
const PROJECT_ID = "44444444-4444-4444-8444-444444444444";
const LINK_ID = "55555555-5555-4555-8555-555555555555";
const ERIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BO = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SAM = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const SAL = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const GONE = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

const issueParams = { params: Promise.resolve({ issueId: ISSUE_ID }) };
const noParams = { params: Promise.resolve({}) };

/** An engineer: holds `issue.manage`, cannot see the project board. */
const erin = {
  id: ERIN,
  tenantId: TENANT,
  fullName: "Erin",
  roleId: "role-eng",
  role: { permissions: ["file.edit", "issue.manage"] },
};
/** The same engineer in a workspace that lets engineers see the board. */
const erinOnTheBoard = {
  ...erin,
  role: { permissions: ["file.edit", "issue.manage", "project.view"] },
};
/** Sales: a read-only role the workspace made itself. */
const sam = {
  id: SAM,
  tenantId: TENANT,
  fullName: "Sam",
  roleId: "role-sales",
  role: { permissions: ["file.view", "leadtime.flag"] },
};
const sal = { ...sam, id: SAL, fullName: "Sal" };

function req(method: string, body?: unknown, search = "", headers: Record<string, string> = {}) {
  return new NextRequest(`http://localhost/api/issues${search}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const issues = () => state.fake.rows("issues");
const links = () => state.fake.rows("issue_links");
const told = () => vi.mocked(notify).mock.calls.map(([sent]) => sent);

function anIssue(overrides: Record<string, unknown> = {}) {
  return {
    id: ISSUE_ID,
    tenantId: TENANT,
    number: 42,
    title: "Bracket cracks at the weld",
    body: "Third unit this month.",
    status: "OPEN",
    resolution: null,
    severity: null,
    customer: "Acme",
    reporterId: SAM,
    ownerId: null,
    createdAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-01T10:00:00Z",
    editedAt: null,
    closedAt: null,
    deletedAt: null,
    ...overrides,
  };
}

function seed(extra: Record<string, Record<string, unknown>[]> = {}) {
  state.fake = createFakeSupabase({
    issues: [],
    issue_links: [],
    issue_comments: [],
    issue_files: [],
    audit_logs: [],
    ecos: [
      {
        id: ECO_ID,
        tenantId: TENANT,
        ecoNumber: "ECO-0012",
        title: "Longer screw",
        status: "DRAFT",
        deletedAt: null,
      },
      {
        id: THEIR_ECO_ID,
        tenantId: "tenant-OTHER",
        ecoNumber: "ECO-0001",
        title: "Theirs",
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
        stageId: "stage-design",
      },
    ],
    project_stages: [
      { id: "stage-design", tenantId: TENANT, isDone: false },
      { id: "stage-launched", tenantId: TENANT, isDone: true },
    ],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["file.edit", "issue.manage"] },
      { id: "role-sales", tenantId: TENANT, permissions: ["file.view", "leadtime.flag"] },
    ],
    tenant_users: [
      { id: ERIN, tenantId: TENANT, fullName: "Erin", roleId: "role-eng", isActive: true },
      { id: BO, tenantId: TENANT, fullName: "Bo", roleId: "role-eng", isActive: true },
      { id: GONE, tenantId: TENANT, fullName: "Gone", roleId: "role-eng", isActive: false },
      { id: SAM, tenantId: TENANT, fullName: "Sam", roleId: "role-sales", isActive: true },
      { id: SAL, tenantId: TENANT, fullName: "Sal", roleId: "role-sales", isActive: true },
    ],
    ...extra,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  state.user = erin;
  seed();
});

describe("POST /api/issues", () => {
  it("lets sales report, numbers it, and tells everyone who can manage issues", async () => {
    state.user = sam;
    const res = await REPORT(
      req("POST", { title: "Bracket cracks at the weld", body: "Third unit.", customer: "Acme" }),
      noParams
    );

    expect(res.status).toBe(200);
    expect(issues()[0]).toMatchObject({
      number: 1,
      status: "OPEN",
      reporterId: SAM,
      customer: "Acme",
    });
    // Nobody owns a new issue until someone picks it up.
    expect(issues()[0].ownerId ?? null).toBeNull();

    // Found by permission, and only the active ones.
    const [sent] = told();
    expect([...sent.userIds].sort()).toEqual([ERIN, BO].sort());
    expect(sent).toMatchObject({ type: "issue", link: `/issues/${issues()[0].id}` });
    expect(sent.title).toMatch(/^New issue ISS-0001: Bracket cracks/);
  });

  it("numbers on from the highest ever issued, a withdrawn one included", async () => {
    seed({
      issues: [
        anIssue({ number: 3 }),
        anIssue({ id: "withdrawn", number: 7, deletedAt: "2026-12-02T00:00:00Z" }),
      ],
    });
    const body = await (await REPORT(req("POST", { title: "x", body: "y" }), noParams)).json();
    expect(body.number).toBe(8);
  });

  it("takes the next number when another report got there first", async () => {
    seed({ issues: [anIssue({ number: 1 })] });
    // The index that makes ISS-0002 unique refuses the first attempt.
    state.fake.failNext.insert.issues = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "issues_tenant_number_key"',
      details: 'Key ("tenantId", number)=(tenant-1, 2) already exists.',
    } as never;

    const res = await REPORT(req("POST", { title: "x", body: "y" }), noParams);
    expect(res.status).toBe(200);
    expect(issues()).toHaveLength(2);
    expect((await res.json()).number).toBe(3);
  });

  it("returns the first issue when the same request is sent again", async () => {
    const send = () =>
      REPORT(req("POST", { title: "x", body: "y" }, "", { "idempotency-key": "k-1" }), noParams);
    const first = await (await send()).json();
    const second = await (await send()).json();

    expect(second.id).toBe(first.id);
    expect(issues()).toHaveLength(1);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("refuses a report with no title or nothing to say", async () => {
    expect((await REPORT(req("POST", { title: "  ", body: "y" }), noParams)).status).toBe(400);
    expect((await REPORT(req("POST", { title: "x", body: "" }), noParams)).status).toBe(400);
    expect(issues()).toHaveLength(0);
  });

  it("takes a severity only from the workspace's own list", async () => {
    const report = (severity: string) =>
      REPORT(req("POST", { title: "x", body: "y", severity }), noParams);

    // No list: the workspace does not rank its issues.
    expect((await report("High")).status).toBe(400);

    state.user = { ...sam, tenant: { settings: { issueSeverities: ["High", "Low"] } } };
    expect((await report("Urgent")).status).toBe(400);
    expect((await report("High")).status).toBe(200);
    expect(issues()[0].severity).toBe("High");
  });

  it("keeps what is typed in the workspace's own fields, trimmed, and refuses one too long", async () => {
    state.user = { ...sam, tenant: { settings: { issueField1: "Serial number" } } };
    const report = (customField1: string) =>
      REPORT(req("POST", { title: "x", body: "y", customField1 }), noParams);

    expect((await report("x".repeat(121))).status).toBe(400);
    expect((await report(" SN-0042 ")).status).toBe(200);
    expect(issues()[0]).toMatchObject({ customField1: "SN-0042" });
  });

  it("is not there when the workspace has switched Issues off", async () => {
    state.user = { ...sam, tenant: { settings: { sectionIssues: false } } };
    const res = await REPORT(req("POST", { title: "x", body: "y" }), noParams);
    expect(res.status).toBe(404);
    expect(issues()).toHaveLength(0);
  });
});

describe("GET /api/issues", () => {
  beforeEach(() => {
    seed({
      issues: [
        anIssue({ id: "open", number: 1 }),
        anIssue({ id: "handled", number: 2, status: "ACKNOWLEDGED", ownerId: ERIN }),
        anIssue({ id: "resolved", number: 3, status: "RESOLVED", ownerId: ERIN, reporterId: SAL }),
        anIssue({ id: "withdrawn", number: 4, deletedAt: "2026-12-02T00:00:00Z" }),
        anIssue({ id: "theirs", number: 1, tenantId: "tenant-OTHER" }),
      ],
    });
  });

  const idsOn = async (tab: string) => {
    const body = await (await LIST(req("GET", undefined, `?tab=${tab}`), noParams)).json();
    return (body.issues as { id: string }[]).map((issue) => issue.id).sort();
  };

  it("searches every tab by number, title, customer and the named issue fields", async () => {
    seed({
      issues: [
        anIssue({ id: "open", number: 1, title: "Door seal leaks", customField1: "SN-0042" }),
        anIssue({ id: "closed", number: 42, status: "RESOLVED", customField1: "SN-0042" }),
        anIssue({ id: "unnamed", number: 3, customField2: "SN-0042" }),
        anIssue({
          id: "withdrawn",
          number: 4,
          customField1: "SN-0042",
          deletedAt: "2026-12-02T00:00:00Z",
        }),
        anIssue({ id: "theirs", number: 5, tenantId: "tenant-OTHER", customField1: "SN-0042" }),
      ],
    });
    state.user = { ...sam, tenant: { settings: { issueField1: "Serial number" } } };
    const search = async (q: string) => {
      const res = await LIST(
        req("GET", undefined, `?tab=new&q=${encodeURIComponent(q)}`),
        noParams
      );
      expect(res.status).toBe(200);
      return ((await res.json()).issues as { id: string }[]).map((issue) => issue.id).sort();
    };

    // Open and closed alike; a value in a field with no name does not match.
    expect(await search("sn-0042")).toEqual(["closed", "open"]);
    expect(await search("ISS-0042")).toEqual(["closed"]);
    expect(await search("42")).toEqual(["closed", "open"]);
    expect(await search("seal")).toEqual(["open"]);
    expect(await search("acme")).toEqual(["closed", "open", "unnamed"]);
    // A comma is searched for, not read as PostgREST syntax.
    expect(await search("seal, leaks")).toEqual([]);
  });

  it("gives each tab its own issues, and never another workspace's or a withdrawn one", async () => {
    state.user = sam;
    expect(await idsOn("new")).toEqual(["open"]);
    expect(await idsOn("handled")).toEqual(["handled"]);
    expect(await idsOn("closed")).toEqual(["resolved"]);
    expect(await idsOn("reported")).toEqual(["handled", "open"]);
    expect(await idsOn("assigned")).toEqual([]);

    state.user = erin;
    // Assigned is what is still theirs to do: the resolved one has dropped off.
    expect(await idsOn("assigned")).toEqual(["handled"]);
  });

  it("opens on the New tab", async () => {
    const body = await (await LIST(req("GET"), noParams)).json();
    expect(body.issues.map((issue: { id: string }) => issue.id)).toEqual(["open"]);
  });

  it("reads In progress only while the linked work is live", async () => {
    const link = { id: LINK_ID, tenantId: TENANT, issueId: "handled", ecoId: ECO_ID };
    seed({ issues: [anIssue({ id: "handled", status: "ACKNOWLEDGED" })], issue_links: [link] });
    const display = async () =>
      (await (await LIST(req("GET", undefined, "?tab=handled"), noParams)).json()).issues[0]
        .display;

    expect(await display()).toBe("IN_PROGRESS");

    // The ECO is rejected: the issue has no work behind it, and says so.
    state.fake.rows("ecos")[0].status = "REJECTED";
    expect(await display()).toBe("ACKNOWLEDGED");

    state.fake.rows("ecos")[0].status = "IMPLEMENTED";
    expect(await display()).toBe("ACKNOWLEDGED");
  });

  it("pages fifty at a time and says whether there are more", async () => {
    seed({
      issues: Array.from({ length: 51 }, (_, i) => anIssue({ id: `issue-${i}`, number: i + 1 })),
    });
    const first = await (await LIST(req("GET", undefined, "?tab=new"), noParams)).json();
    expect(first.issues).toHaveLength(50);
    expect(first.hasMore).toBe(true);

    const rest = await (await LIST(req("GET", undefined, "?tab=new&offset=50"), noParams)).json();
    expect(rest.issues).toHaveLength(1);
    expect(rest.hasMore).toBe(false);
  });

  it("counts each tab without reading a row", async () => {
    state.user = sam;
    expect(await (await COUNT(req("GET"), noParams)).json()).toEqual({
      new: 1,
      handled: 1,
      closed: 1,
      reported: 2,
      assigned: 0,
    });
  });
});

describe("GET /api/issues/[issueId]", () => {
  beforeEach(() => {
    seed({
      issues: [anIssue({ status: "ACKNOWLEDGED", ownerId: ERIN })],
      issue_links: [
        { id: LINK_ID, tenantId: TENANT, issueId: ISSUE_ID, ecoId: ECO_ID, projectId: null },
        {
          id: "link-project",
          tenantId: TENANT,
          issueId: ISSUE_ID,
          ecoId: null,
          projectId: PROJECT_ID,
        },
      ],
      issue_comments: [
        {
          id: "c-1",
          tenantId: TENANT,
          issueId: ISSUE_ID,
          authorId: SAM,
          body: "Any news?",
          deletedAt: null,
        },
        {
          id: "c-2",
          tenantId: TENANT,
          issueId: ISSUE_ID,
          authorId: SAM,
          body: "Oops",
          deletedAt: "2026-12-02T00:00:00Z",
        },
      ],
      issue_files: [{ id: "f-1", tenantId: TENANT, issueId: ISSUE_ID, fileName: "crack.jpg" }],
    });
  });

  it("gives sales the issue, its thread, its files and the ECO, and keeps the project's name", async () => {
    state.user = sam;
    const body = await (await READ(req("GET"), issueParams)).json();

    expect(body).toMatchObject({ number: 42, display: "IN_PROGRESS" });
    expect(body.comments.map((c: { id: string }) => c.id)).toEqual(["c-1"]);
    expect(body.attachments).toHaveLength(1);

    const [eco, project] = body.links;
    expect(eco).toMatchObject({
      kind: "eco",
      state: "live",
      label: "ECO-0012: Longer screw",
      href: `/ecos/${ECO_ID}`,
    });
    // The work counts, unnamed: sales cannot see the board.
    expect(project).toMatchObject({ kind: "project", state: "live", label: null, href: null });
  });

  it("names the issue fields it holds, for the work started from it to carry", async () => {
    seed({ issues: [anIssue({ customField1: "SN-0042", customField2: "PO-7" })] });
    state.user = { ...sam, tenant: { settings: { issueField1: "Serial number" } } };
    const body = await (await READ(req("GET"), issueParams)).json();
    // The second slot has no name, so its value is not offered.
    expect(body.fields).toEqual([{ label: "Serial number", value: "SN-0042" }]);
  });

  it("names the project for someone who can see the board", async () => {
    state.user = erinOnTheBoard;
    const body = await (await READ(req("GET"), issueParams)).json();
    expect(body.links[1]).toMatchObject({
      label: "Bracket redesign",
      href: `/projects?project=${PROJECT_ID}`,
    });
  });

  it("reads a project's state from its stage and whether it is archived", async () => {
    const stateOfProject = async () =>
      (await (await READ(req("GET"), issueParams)).json()).links[1].state;

    state.fake.rows("projects")[0].stageId = "stage-launched";
    expect(await stateOfProject()).toBe("finished");

    state.fake.rows("projects")[0].archivedAt = "2026-12-03T00:00:00Z";
    expect(await stateOfProject()).toBe("stopped");
  });

  it("is a 404 for another workspace's issue and for a withdrawn one", async () => {
    state.fake.rows("issues")[0].tenantId = "tenant-OTHER";
    expect((await READ(req("GET"), issueParams)).status).toBe(404);

    state.fake.rows("issues")[0].tenantId = TENANT;
    state.fake.rows("issues")[0].deletedAt = "2026-12-02T00:00:00Z";
    expect((await READ(req("GET"), issueParams)).status).toBe(404);
  });
});

describe("the reporter's own changes", () => {
  beforeEach(() => seed({ issues: [anIssue()] }));

  it("lets the reporter correct an issue nobody has picked up, and marks it edited", async () => {
    state.user = sam;
    const res = await EDIT(
      req("PATCH", { title: "Bracket cracks at the lower weld" }),
      issueParams
    );
    expect(res.status).toBe(200);
    expect(issues()[0].title).toBe("Bracket cracks at the lower weld");
    expect(issues()[0].editedAt).toBeTruthy();
  });

  it("lets nobody else rewrite it, not even someone who manages issues", async () => {
    state.user = erin;
    expect((await EDIT(req("PATCH", { title: "Rewritten" }), issueParams)).status).toBe(403);
    expect((await WITHDRAW(req("DELETE"), issueParams)).status).toBe(403);
    expect(issues()[0]).toMatchObject({ title: "Bracket cracks at the weld", deletedAt: null });
  });

  it("lets the words stand once the issue has been picked up", async () => {
    state.user = sam;
    issues()[0].status = "ACKNOWLEDGED";
    expect((await EDIT(req("PATCH", { title: "Changed my mind" }), issueParams)).status).toBe(409);
    expect((await WITHDRAW(req("DELETE"), issueParams)).status).toBe(409);
  });

  it("withdraws an issue without deleting it", async () => {
    state.user = sam;
    expect((await WITHDRAW(req("DELETE"), issueParams)).status).toBe(200);
    expect(issues()).toHaveLength(1);
    expect(issues()[0].deletedAt).toBeTruthy();
    expect((await READ(req("GET"), issueParams)).status).toBe(404);
  });
});

describe("POST /api/issues/[issueId]/status", () => {
  beforeEach(() => seed({ issues: [anIssue()] }));

  it("refuses someone who can only report", async () => {
    state.user = sam;
    const res = await STATUS(req("POST", { to: "ACKNOWLEDGED" }), issueParams);
    expect(res.status).toBe(403);
    expect(issues()[0].status).toBe("OPEN");
  });

  it("acknowledges: the caller owns it and the reporter is told", async () => {
    const res = await STATUS(req("POST", { to: "ACKNOWLEDGED" }), issueParams);
    expect(res.status).toBe(200);
    expect(issues()[0]).toMatchObject({ status: "ACKNOWLEDGED", ownerId: ERIN });

    expect(told()).toHaveLength(1);
    expect(told()[0]).toMatchObject({ userIds: [SAM], title: "ISS-0042 has been picked up" });
    expect(vi.mocked(logAudit).mock.calls[0][0]).toMatchObject({ action: "issue.acknowledge" });
  });

  it("can hand it to a colleague, who is told it is theirs", async () => {
    await STATUS(req("POST", { to: "ACKNOWLEDGED", ownerId: BO }), issueParams);
    expect(issues()[0].ownerId).toBe(BO);
    expect(told().map((sent) => sent.userIds)).toEqual([[SAM], [BO]]);
  });

  it("refuses an owner who cannot manage issues, or who has left", async () => {
    for (const ownerId of [SAM, GONE]) {
      const res = await STATUS(req("POST", { to: "ACKNOWLEDGED", ownerId }), issueParams);
      expect(res.status).toBe(400);
    }
    expect(issues()[0]).toMatchObject({ status: "OPEN", ownerId: null });
  });

  it("will not close an issue without saying what happened", async () => {
    for (const to of ["RESOLVED", "WONT_FIX"]) {
      expect((await STATUS(req("POST", { to }), issueParams)).status).toBe(400);
      expect((await STATUS(req("POST", { to, resolution: "  " }), issueParams)).status).toBe(400);
    }
    expect(issues()[0].status).toBe("OPEN");
  });

  it("resolves, and sends the reporter the resolution", async () => {
    const res = await STATUS(
      req("POST", { to: "RESOLVED", resolution: "Weld spec changed in ECO-0012." }),
      issueParams
    );
    expect(res.status).toBe(200);
    expect(issues()[0]).toMatchObject({
      status: "RESOLVED",
      resolution: "Weld spec changed in ECO-0012.",
      // Nobody owned it, so whoever closed it is the one to ask.
      ownerId: ERIN,
    });
    expect(issues()[0].closedAt).toBeTruthy();
    expect(told()[0]).toMatchObject({
      userIds: [SAM],
      title: "ISS-0042 is resolved",
      message: "Weld spec changed in ECO-0012.",
    });
  });

  it("refuses to act on a closed issue until it is reopened", async () => {
    issues()[0].status = "WONT_FIX";
    const res = await STATUS(req("POST", { to: "ACKNOWLEDGED" }), issueParams);
    expect(res.status).toBe(409);
  });
});

describe("PATCH /api/issues/[issueId]/triage", () => {
  beforeEach(() => seed({ issues: [anIssue()] }));

  it("sets the fields beside the report, and needs the permission", async () => {
    state.user = sam;
    expect((await TRIAGE(req("PATCH", { customer: "Acme Ltd" }), issueParams)).status).toBe(403);

    state.user = erin;
    expect((await TRIAGE(req("PATCH", { customer: "Acme Ltd" }), issueParams)).status).toBe(200);
    expect(issues()[0]).toMatchObject({ customer: "Acme Ltd", status: "OPEN" });
  });

  it("sets and clears a workspace field, and the history names it", async () => {
    state.user = { ...erin, tenant: { settings: { issueField2: "Serial number" } } };
    expect((await TRIAGE(req("PATCH", { customField2: "SN-7" }), issueParams)).status).toBe(200);
    expect(issues()[0].customField2).toBe("SN-7");
    expect(vi.mocked(logAudit)).toHaveBeenLastCalledWith(
      expect.objectContaining({ details: expect.objectContaining({ changed: ["serial number"] }) })
    );

    await TRIAGE(req("PATCH", { customField2: "" }), issueParams);
    expect(issues()[0].customField2).toBeNull();
  });

  it("acknowledges an issue when it names its first owner", async () => {
    await TRIAGE(req("PATCH", { ownerId: BO }), issueParams);
    expect(issues()[0]).toMatchObject({ status: "ACKNOWLEDGED", ownerId: BO });
    expect(told().map((sent) => sent.userIds)).toEqual([[SAM], [BO]]);
  });

  it("refuses a severity the workspace does not use", async () => {
    expect((await TRIAGE(req("PATCH", { severity: "High" }), issueParams)).status).toBe(400);
  });
});

describe("POST /api/issues/[issueId]/reopen", () => {
  const closed = (overrides: Record<string, unknown> = {}) =>
    anIssue({
      status: "RESOLVED",
      resolution: "Weld spec changed.",
      ownerId: ERIN,
      closedAt: "2026-12-05T00:00:00Z",
      ...overrides,
    });

  it("lets the reporter bring it back to its owner, with the reason in the thread", async () => {
    seed({ issues: [closed()] });
    state.user = sam;
    const res = await REOPEN(req("POST", { reason: "Two more cracked this week." }), issueParams);

    expect(res.status).toBe(200);
    expect(issues()[0]).toMatchObject({
      status: "ACKNOWLEDGED",
      ownerId: ERIN,
      resolution: null,
      closedAt: null,
    });
    expect(state.fake.rows("issue_comments")[0]).toMatchObject({
      issueId: ISSUE_ID,
      authorId: SAM,
      body: "Two more cracked this week.",
    });
    expect(told()[0]).toMatchObject({ userIds: [ERIN], title: "ISS-0042 was reopened" });
    // The answer that was found wanting stays on the record.
    expect(vi.mocked(logAudit).mock.calls[0][0].details).toMatchObject({
      resolution: "Weld spec changed.",
      reason: "Two more cracked this week.",
    });
  });

  it("goes back to the queue, and to everyone, when its owner has left", async () => {
    seed({ issues: [closed({ ownerId: GONE })] });
    state.user = sam;
    await REOPEN(req("POST", { reason: "Still broken." }), issueParams);

    expect(issues()[0]).toMatchObject({ status: "OPEN", ownerId: null });
    expect([...told()[0].userIds].sort()).toEqual([ERIN, BO].sort());
  });

  it("needs a reason, a closed issue, and the reporter or a manager", async () => {
    seed({ issues: [closed()] });
    state.user = sam;
    expect((await REOPEN(req("POST", { reason: " " }), issueParams)).status).toBe(400);

    // Another salesperson did not report it and cannot manage issues.
    state.user = sal;
    expect((await REOPEN(req("POST", { reason: "Mine too" }), issueParams)).status).toBe(403);

    state.user = erin;
    expect((await REOPEN(req("POST", { reason: "Closed by mistake" }), issueParams)).status).toBe(
      200
    );
    expect((await REOPEN(req("POST", { reason: "Again" }), issueParams)).status).toBe(409);
  });
});

describe("linking work to an issue", () => {
  beforeEach(() => seed({ issues: [anIssue()] }));

  it("needs the right to manage issues", async () => {
    state.user = sam;
    expect((await LINK(req("POST", { ecoId: ECO_ID }), issueParams)).status).toBe(403);
    expect(links()).toHaveLength(0);
  });

  it("links an ECO, and whoever links an unowned issue takes it on", async () => {
    const res = await LINK(req("POST", { ecoId: ECO_ID }), issueParams);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(links()[0]).toMatchObject({ issueId: ISSUE_ID, ecoId: ECO_ID, linkedById: ERIN });
    expect(issues()[0]).toMatchObject({ status: "ACKNOWLEDGED", ownerId: ERIN });
    expect(body.display).toBe("IN_PROGRESS");
    // The reporter hears that someone has it.
    expect(told()[0]).toMatchObject({ userIds: [SAM] });
  });

  it("leaves the owner alone when there already is one", async () => {
    issues()[0].status = "ACKNOWLEDGED";
    issues()[0].ownerId = BO;
    await LINK(req("POST", { ecoId: ECO_ID }), issueParams);
    expect(issues()[0].ownerId).toBe(BO);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses another workspace's ECO, two targets at once, and none", async () => {
    expect((await LINK(req("POST", { ecoId: THEIR_ECO_ID }), issueParams)).status).toBe(400);
    expect(
      (await LINK(req("POST", { ecoId: ECO_ID, projectId: PROJECT_ID }), issueParams)).status
    ).toBe(400);
    expect((await LINK(req("POST", {}), issueParams)).status).toBe(400);
    expect(links()).toHaveLength(0);
  });

  it("says so when the work is already linked", async () => {
    state.fake.failNext.insert.issue_links = {
      code: "23505",
      message: 'duplicate key value violates unique constraint "issue_links_issue_eco_key"',
    };
    expect((await LINK(req("POST", { ecoId: ECO_ID }), issueParams)).status).toBe(409);
  });

  it("links a project only for someone who can see the board", async () => {
    expect((await LINK(req("POST", { projectId: PROJECT_ID }), issueParams)).status).toBe(403);

    state.user = erinOnTheBoard;
    const res = await LINK(req("POST", { projectId: PROJECT_ID }), issueParams);
    expect(res.status).toBe(200);
    expect(links()[0]).toMatchObject({ projectId: PROJECT_ID });
    // The audit row carries the id and never the name: history is open to all.
    const audited = vi.mocked(logAudit).mock.calls.find(([row]) => row.action === "issue.link");
    expect(audited?.[0].details).toMatchObject({ projectId: PROJECT_ID });
    expect(JSON.stringify(audited?.[0].details)).not.toContain("Bracket redesign");
  });

  it("will not link a project in a workspace that has switched Projects off", async () => {
    state.user = { ...erinOnTheBoard, tenant: { settings: { sectionProjects: false } } };
    expect((await LINK(req("POST", { projectId: PROJECT_ID }), issueParams)).status).toBe(400);
  });

  it("will not link work to a closed issue", async () => {
    issues()[0].status = "RESOLVED";
    expect((await LINK(req("POST", { ecoId: ECO_ID }), issueParams)).status).toBe(409);
  });

  it("unlinks, and the issue stops reading In progress", async () => {
    seed({
      issues: [anIssue({ status: "ACKNOWLEDGED", ownerId: ERIN })],
      issue_links: [{ id: LINK_ID, tenantId: TENANT, issueId: ISSUE_ID, ecoId: ECO_ID }],
    });
    const res = await UNLINK(req("DELETE", { linkId: LINK_ID }), issueParams);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(links()).toHaveLength(0);
    expect(body).toMatchObject({ display: "ACKNOWLEDGED", links: [] });
  });
});

describe("GET /api/issues/[issueId]/history", () => {
  it("tells sales what happened to the issue, newest first", async () => {
    const audit = (id: string, action: string, details: Record<string, unknown>, at: string) => ({
      id,
      tenantId: TENANT,
      action,
      entityType: "issue",
      entityId: ISSUE_ID,
      userId: ERIN,
      details,
      createdAt: at,
    });
    seed({
      issues: [anIssue({ status: "RESOLVED" })],
      audit_logs: [
        audit("a-1", "issue.acknowledge", { ownerId: ERIN }, "2026-12-02T10:00:00.000Z"),
        audit(
          "a-2",
          "issue.resolve",
          { resolution: "Weld spec changed." },
          "2026-12-03T10:00:00.000Z"
        ),
        {
          ...audit("a-3", "issue.resolve", {}, "2026-12-04T10:00:00.000Z"),
          entityId: "another-issue",
        },
      ],
    });
    state.user = sam;

    const body = await (await HISTORY(req("GET"), issueParams)).json();
    const texts = body.events.map((event: { text: string }) => event.text).sort();
    expect(texts).toEqual(["Picked up.", "Resolved."]);
    expect(body.events.find((event: { text: string }) => event.text === "Resolved.")).toMatchObject(
      {
        actor: "Erin",
        detail: "Weld spec changed.",
      }
    );
  });

  it("is a 404 for an issue in another workspace", async () => {
    seed({ issues: [anIssue({ tenantId: "tenant-OTHER" })] });
    expect((await HISTORY(req("GET"), issueParams)).status).toBe(404);
  });
});

describe("GET /api/issues/owners", () => {
  it("lists the active people who can manage issues, for someone who can", async () => {
    const body = await (await OWNERS(req("GET"), noParams)).json();
    expect(body.people.map((person: { fullName: string }) => person.fullName)).toEqual([
      "Bo",
      "Erin",
    ]);

    state.user = sam;
    expect((await OWNERS(req("GET"), noParams)).status).toBe(403);
  });
});

describe("what an issue is about", () => {
  const PART_ID = "f1111111-1111-4111-8111-111111111111";
  const THEIR_PART_ID = "f2222222-2222-4222-8222-222222222222";
  const FILE_ID = "f3333333-3333-4333-8333-333333333333";
  const LOCKED_FILE_ID = "f4444444-4444-4444-8444-444444444444";
  const RELEASE_ID = "f5555555-5555-4555-8555-555555555555";

  /** Folder ACLs are in use, and this caller may open one folder of the two. */
  const lockAFolder = () => {
    state.fake.rpcResults.get_folder_access_scope = {
      data: { restrictedAny: true, allowed: ["folder-open"] },
      error: null,
    };
  };

  beforeEach(() => {
    seed({
      issues: [anIssue()],
      parts: [
        { id: PART_ID, tenantId: TENANT, partNumber: "P-100", name: "Bracket", deletedAt: null },
        {
          id: THEIR_PART_ID,
          tenantId: "tenant-OTHER",
          partNumber: "X-1",
          name: "Theirs",
          deletedAt: null,
        },
      ],
      files: [
        {
          id: FILE_ID,
          tenantId: TENANT,
          name: "bracket.pdf",
          folderId: "folder-open",
          deletedAt: null,
        },
        {
          id: LOCKED_FILE_ID,
          tenantId: TENANT,
          name: "costing.xlsx",
          folderId: "folder-locked",
          deletedAt: null,
        },
      ],
      releases: [{ id: RELEASE_ID, tenantId: TENANT, name: "Bracket Rev B" }],
    });
  });

  it("names the part, file and release a report is about", async () => {
    state.user = sam;
    const res = await REPORT(
      req("POST", {
        title: "Bracket cracks",
        body: "At the weld.",
        partId: PART_ID,
        fileId: FILE_ID,
        releaseId: RELEASE_ID,
      }),
      noParams
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(issues().at(-1)).toMatchObject({
      partId: PART_ID,
      fileId: FILE_ID,
      releaseId: RELEASE_ID,
    });
    expect(body.about).toEqual([
      { kind: "part", id: PART_ID, label: "P-100 Bracket", href: `/parts?partId=${PART_ID}` },
      { kind: "file", id: FILE_ID, label: "bracket.pdf", href: `/vault?fileId=${FILE_ID}` },
      { kind: "release", id: RELEASE_ID, label: "Bracket Rev B", href: `/releases/${RELEASE_ID}` },
    ]);
  });

  it("refuses another workspace's part, and a file the reporter cannot open", async () => {
    state.user = sam;
    const report = (about: Record<string, string>) =>
      REPORT(req("POST", { title: "x", body: "y", ...about }), noParams);

    expect((await report({ partId: THEIR_PART_ID })).status).toBe(400);

    lockAFolder();
    expect((await report({ fileId: LOCKED_FILE_ID })).status).toBe(400);
    expect((await report({ fileId: FILE_ID })).status).toBe(200);
    // Only the last one was written.
    expect(issues()).toHaveLength(2);
  });

  it("keeps a file's name from a reader who cannot open its folder", async () => {
    issues()[0].fileId = LOCKED_FILE_ID;
    const about = async () => (await (await READ(req("GET"), issueParams)).json()).about;

    expect(await about()).toEqual([
      {
        kind: "file",
        id: LOCKED_FILE_ID,
        label: "costing.xlsx",
        href: `/vault?fileId=${LOCKED_FILE_ID}`,
      },
    ]);

    lockAFolder();
    // Still told a file is named, and not which.
    expect(await about()).toEqual([{ kind: "file", id: LOCKED_FILE_ID, label: null, href: null }]);
  });

  it("lets whoever picks the issue up say which part it is, and take it back", async () => {
    const res = await TRIAGE(req("PATCH", { partId: PART_ID }), issueParams);
    expect(res.status).toBe(200);
    expect((await res.json()).about).toMatchObject([{ kind: "part", label: "P-100 Bracket" }]);
    expect(issues()[0].partId).toBe(PART_ID);
    expect(vi.mocked(logAudit).mock.calls[0][0].details).toMatchObject({ changed: ["part"] });

    expect((await TRIAGE(req("PATCH", { partId: THEIR_PART_ID }), issueParams)).status).toBe(400);

    await TRIAGE(req("PATCH", { partId: null }), issueParams);
    expect(issues()[0].partId).toBeNull();
  });

  it("lets the reporter set it on their own open report, in the list too", async () => {
    state.user = sam;
    expect((await EDIT(req("PATCH", { partId: PART_ID }), issueParams)).status).toBe(200);

    const list = await (await LIST(req("GET", undefined, "?tab=new"), noParams)).json();
    expect(list.issues[0].about).toMatchObject([{ kind: "part", label: "P-100 Bracket" }]);
  });

  it("stops naming a part that has since been deleted", async () => {
    issues()[0].partId = PART_ID;
    state.fake.rows("parts")[0].deletedAt = "2026-12-10T00:00:00Z";
    expect((await (await READ(req("GET"), issueParams)).json()).about).toEqual([]);
  });
});
