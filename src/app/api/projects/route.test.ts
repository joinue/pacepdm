import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { createFakeSupabase, type FakeSupabase } from "@/lib/__mocks__/fake-supabase";

/**
 * Project cards, and the weekly update that replaces a status email.
 *
 * The rules worth a test are the ones that are easy to get quietly wrong:
 * who may be named on a card (naming someone emails them about it), what a
 * target-date change costs before and after a card starts reporting, which
 * deadline an update counts toward, and that nothing on the board is ever
 * deleted.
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

import { GET, POST } from "./route";
import * as cardRoute from "./[projectId]/route";
import { POST as MOVE } from "./[projectId]/stage/route";
import { PUT as SET_MEMBERS } from "./[projectId]/members/route";
import * as updatesRoute from "./[projectId]/updates/route";
import * as updateRoute from "./[projectId]/updates/[updateId]/route";
import { GET as PEOPLE } from "./people/route";
import { logAudit } from "@/lib/audit";
import { notify } from "@/lib/notifications";

const TENANT = "tenant-1";
const CARD = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_TENANT_CARD = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UNKNOWN = "99999999-9999-4999-8999-999999999999";
const CUTTING = "11111111-1111-4111-8111-111111111111";
const MOUNTING = "22222222-2222-4222-8222-222222222222";
const RETIRED_LINE = "33333333-3333-4333-8333-333333333333";
const DESIGN = "55555555-5555-4555-8555-555555555555";
const TESTING = "66666666-6666-4666-8666-666666666666";
const LAUNCHED = "77777777-7777-4777-8777-777777777777";
const RETIRED_STAGE = "88888888-8888-4888-8888-888888888888";
const UPDATE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
// Project types. The stages above belong to PRODUCT, which asks for an
// approver on every stage move; DOCS does not.
const PRODUCT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const DOCS = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const DRAFT = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const REVIEW = "abababab-abab-4bab-8bab-abababababab";

/** Wednesday 6 January 2027, 10:00 in Phoenix. That week's deadline is Friday the 8th. */
const WEDNESDAY = new Date("2027-01-06T17:00:00Z");

const ana = {
  id: "u-ana",
  tenantId: TENANT,
  fullName: "Ana",
  roleId: "role-eng",
  role: { permissions: ["project.view", "project.edit"] },
};
const reader = {
  ...ana,
  id: "u-reader",
  fullName: "Rio",
  roleId: "role-reader",
  role: { permissions: ["project.view"] },
};
const salesperson = {
  ...ana,
  id: "u-sam",
  fullName: "Sam",
  roleId: "role-sales",
  role: { permissions: ["file.view"] },
};

function req(
  method: string,
  body?: unknown,
  options: { query?: string; headers?: Record<string, string> } = {}
) {
  return new NextRequest(`http://localhost/api/projects${options.query ?? ""}`, {
    method,
    headers: { "content-type": "application/json", ...options.headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const none = { params: Promise.resolve({}) };
const card = (projectId = CARD) => ({ params: Promise.resolve({ projectId }) });
const update = (updateId = UPDATE, projectId = CARD) => ({
  params: Promise.resolve({ projectId, updateId }),
});

const projects = () => state.fake.rows("projects");
const theCard = () => projects().find((p) => p.id === CARD)!;
const members = () => state.fake.rows("project_members");
const updates = () => state.fake.rows("project_updates");
const history = () => state.fake.rows("project_changes");

const newCard = {
  name: "T400 arm",
  productLineId: CUTTING,
  stageId: DESIGN,
  leadId: "u-ana",
  targetDate: "2027-04-01",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(WEDNESDAY);
  state.user = ana;
  state.fake = createFakeSupabase({
    tenant_users: [
      { id: "u-ana", tenantId: TENANT, fullName: "Ana", roleId: "role-eng", isActive: true },
      { id: "u-ben", tenantId: TENANT, fullName: "Ben", roleId: "role-eng", isActive: true },
      { id: "u-raul", tenantId: TENANT, fullName: "Raul", roleId: "role-mgr", isActive: true },
      { id: "u-owner", tenantId: TENANT, fullName: "Mo", roleId: "role-admin", isActive: true },
      { id: "u-sam", tenantId: TENANT, fullName: "Sam", roleId: "role-sales", isActive: true },
      { id: "u-gone", tenantId: TENANT, fullName: "Gil", roleId: "role-eng", isActive: false },
      { id: "u-else", tenantId: "tenant-OTHER", fullName: "Eve", roleId: "role-x", isActive: true },
    ],
    roles: [
      { id: "role-eng", tenantId: TENANT, permissions: ["project.view", "project.edit"] },
      {
        id: "role-mgr",
        tenantId: TENANT,
        permissions: ["project.view", "project.edit", "project.configure"],
      },
      { id: "role-admin", tenantId: TENANT, permissions: ["*"] },
      { id: "role-sales", tenantId: TENANT, permissions: ["file.view"] },
      { id: "role-x", tenantId: "tenant-OTHER", permissions: ["*"] },
    ],
    product_lines: [
      { id: CUTTING, tenantId: TENANT, name: "Cutting", archivedAt: null },
      { id: MOUNTING, tenantId: TENANT, name: "Mounting", archivedAt: null },
      { id: RETIRED_LINE, tenantId: TENANT, name: "Hardness", archivedAt: "2026-11-01T00:00:00Z" },
    ],
    project_types: [
      { id: PRODUCT, tenantId: TENANT, name: "Product", stageApproval: true, archivedAt: null },
      { id: DOCS, tenantId: TENANT, name: "Documentation", stageApproval: false, archivedAt: null },
    ],
    project_stages: [
      {
        id: DESIGN,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Design",
        isDone: false,
        archivedAt: null,
      },
      {
        id: TESTING,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Testing",
        isDone: false,
        archivedAt: null,
      },
      {
        id: LAUNCHED,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Launched",
        isDone: true,
        archivedAt: null,
      },
      {
        id: RETIRED_STAGE,
        tenantId: TENANT,
        projectTypeId: PRODUCT,
        name: "Pilot",
        isDone: false,
        archivedAt: "2026-11-01T00:00:00Z",
      },
      {
        id: DRAFT,
        tenantId: TENANT,
        projectTypeId: DOCS,
        name: "Draft",
        isDone: false,
        archivedAt: null,
      },
      {
        id: REVIEW,
        tenantId: TENANT,
        projectTypeId: DOCS,
        name: "Review",
        isDone: false,
        archivedAt: null,
      },
    ],
    project_settings: [
      {
        tenantId: TENANT,
        reportingEnabled: true,
        timezone: "America/Phoenix",
        updateDueDow: 5,
        updateDueTime: "12:00:00",
        newCardGraceDays: 2,
        alertUserIds: ["u-raul", "u-owner"],
      },
    ],
    // Reporting runs on the workspace's clock.
    tenants: [{ id: TENANT, settings: { timezone: "America/Phoenix" } }],
    projects: [
      {
        id: CARD,
        tenantId: TENANT,
        name: "MEGA cutting arm",
        description: null,
        productLineId: CUTTING,
        stageId: DESIGN,
        leadId: "u-ana",
        health: "ON_TRACK",
        sourcing: null,
        isAccessory: false,
        customerName: null,
        targetDate: "2027-03-15",
        baselineTargetDate: "2027-03-15",
        firstDueFor: "2027-01-08",
        lastUpdateAt: null,
        createdById: "u-ana",
        clientRequestKey: null,
        createdAt: "2027-01-04T16:00:00.000Z",
        updatedAt: "2027-01-04T16:00:00.000Z",
        archivedAt: null,
      },
      {
        id: OTHER_TENANT_CARD,
        tenantId: "tenant-OTHER",
        name: "Someone else's project",
        productLineId: CUTTING,
        stageId: DESIGN,
        leadId: "u-else",
        health: "ON_TRACK",
        targetDate: "2027-03-15",
        baselineTargetDate: "2027-03-15",
        lastUpdateAt: null,
        archivedAt: null,
      },
    ],
    project_members: [
      {
        projectId: CARD,
        tenantUserId: "u-ben",
        tenantId: TENANT,
        createdAt: "2027-01-04T16:00:00Z",
      },
    ],
    project_updates: [],
    project_changes: [],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

/** Put the card past its first weekly update, when its baseline is fixed. */
function reporting() {
  theCard().lastUpdateAt = "2027-01-05T18:00:00.000Z";
}

describe("GET /api/projects", () => {
  it("returns the live cards with who is on them", async () => {
    const res = await GET(req("GET"), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.projects).toHaveLength(1);
    expect(body.projects[0]).toMatchObject({
      id: CARD,
      name: "MEGA cutting arm",
      leadId: "u-ana",
      memberIds: ["u-ben"],
    });
    expect(body.people).toEqual(
      expect.arrayContaining([
        { id: "u-ana", fullName: "Ana", isActive: true },
        { id: "u-ben", fullName: "Ben", isActive: true },
      ])
    );
  });

  describe("lead's reminders paused", () => {
    const paused = async () =>
      (await (await GET(req("GET"), none)).json()) as {
        projects: Array<{ leadRemindersPaused: unknown }>;
        people: Array<{ id: string }>;
      };

    it("says so while the lead's pause runs, with the cover's name in the people", async () => {
      Object.assign(
        state.fake.rows("tenant_users").find((u) => u.id === "u-ana")!,
        {
          remindersPausedUntil: "2027-01-15",
          remindersCoverId: "u-raul",
        }
      );

      const body = await paused();

      expect(body.projects[0].leadRemindersPaused).toEqual({
        leadId: "u-ana",
        until: "2027-01-15",
        coverId: "u-raul",
      });
      expect(body.people.map((p) => p.id)).toContain("u-raul");
    });

    it("counts the pause's last day, on the workspace's clock", async () => {
      // Wednesday 6 January in Phoenix: a pause until the 6th still runs.
      Object.assign(
        state.fake.rows("tenant_users").find((u) => u.id === "u-ana")!,
        {
          remindersPausedUntil: "2027-01-06",
        }
      );
      expect((await paused()).projects[0].leadRemindersPaused).toMatchObject({
        until: "2027-01-06",
      });
    });

    it("says nothing once the pause has ended, or when there is none", async () => {
      expect((await paused()).projects[0].leadRemindersPaused).toBeNull();
      Object.assign(
        state.fake.rows("tenant_users").find((u) => u.id === "u-ana")!,
        {
          remindersPausedUntil: "2027-01-05",
        }
      );
      expect((await paused()).projects[0].leadRemindersPaused).toBeNull();
    });
  });

  describe("update overdue", () => {
    /** Monday 11 January 2027, 09:00 in Phoenix: Friday the 8th has passed. */
    const MONDAY = new Date("2027-01-11T16:00:00Z");
    const overdue = async () =>
      (await (await GET(req("GET"), none)).json()).projects[0].updateOverdue;

    it("is false while the card's first deadline is still open", async () => {
      expect(await overdue()).toBe(false);
    });

    it("is true once the deadline has passed with no update", async () => {
      vi.setSystemTime(MONDAY);
      expect(await overdue()).toBe(true);
    });

    it("is false again once an update is posted, even a late one", async () => {
      vi.setSystemTime(MONDAY);
      updates().push({
        id: UPDATE,
        tenantId: TENANT,
        projectId: CARD,
        dueFor: "2027-01-15",
        createdAt: MONDAY.toISOString(),
      });
      expect(await overdue()).toBe(false);
    });

    it("is never true for a finished card", async () => {
      vi.setSystemTime(MONDAY);
      theCard().stageId = LAUNCHED;
      expect(await overdue()).toBe(false);
    });

    it("is never true in a workspace that has not switched reporting on", async () => {
      vi.setSystemTime(MONDAY);
      state.fake.rows("project_settings")[0].reportingEnabled = false;
      expect(await overdue()).toBe(false);
    });
  });

  it("leaves archived cards out unless they are asked for", async () => {
    theCard().archivedAt = "2027-01-05T00:00:00Z";

    expect((await (await GET(req("GET"), none)).json()).projects).toHaveLength(0);
    const all = await (await GET(req("GET", undefined, { query: "?archived=1" }), none)).json();
    expect(all.projects).toHaveLength(1);
  });

  it("is closed to sales and viewers: the board holds unreleased work", async () => {
    state.user = salesperson;
    expect((await GET(req("GET"), none)).status).toBe(403);
  });

  it("401s without a session", async () => {
    state.user = null;
    expect((await GET(req("GET"), none)).status).toBe(401);
  });
});

describe("POST /api/projects", () => {
  it("creates a card that starts on track, with its baseline and first deadline set", async () => {
    const res = await POST(req("POST", { ...newCard, memberIds: ["u-ben"] }), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({
      name: "T400 arm",
      health: "ON_TRACK",
      targetDate: "2027-04-01",
      baselineTargetDate: "2027-04-01",
      // Created Wednesday morning, two days' grace: due that Friday.
      firstDueFor: "2027-01-08",
      leadId: "u-ana",
      memberIds: ["u-ben"],
    });
    expect(projects().find((p) => p.id === body.id)).toMatchObject({
      tenantId: TENANT,
      createdById: "u-ana",
    });
    expect(members().filter((m) => m.projectId === body.id)).toEqual([
      expect.objectContaining({ tenantUserId: "u-ben", tenantId: TENANT }),
    ]);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "project.create" }));
  });

  it("tells the lead and the contributors they are on it", async () => {
    state.user = { ...ana, id: "u-raul", fullName: "Raul" };
    await POST(req("POST", { ...newCard, memberIds: ["u-ben"] }), none);

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u-ana"], type: "project", actorId: "u-raul" })
    );
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u-ben"], title: "Added to T400 arm" })
    );
  });

  it("does not store the lead a second time as a contributor", async () => {
    const body = await (
      await POST(req("POST", { ...newCard, memberIds: ["u-ana", "u-ben", "u-ben"] }), none)
    ).json();
    expect(body.memberIds).toEqual(["u-ben"]);
  });

  it.each(["name", "productLineId", "stageId", "leadId", "targetDate"])(
    "refuses a card with no %s",
    async (field) => {
      const body: Record<string, unknown> = { ...newCard };
      delete body[field];
      const res = await POST(req("POST", body), none);

      expect(res.status).toBe(400);
      expect(projects()).toHaveLength(2);
    }
  );

  it("refuses a date that is not a real day", async () => {
    expect((await POST(req("POST", { ...newCard, targetDate: "2027-02-30" }), none)).status).toBe(
      400
    );
    expect((await POST(req("POST", { ...newCard, targetDate: "March 15" }), none)).status).toBe(
      400
    );
  });

  it("refuses an archived product line or stage", async () => {
    const line = await POST(req("POST", { ...newCard, productLineId: RETIRED_LINE }), none);
    expect(line.status).toBe(400);
    expect((await line.json()).details.field).toBe("productLineId");

    const stage = await POST(req("POST", { ...newCard, stageId: RETIRED_STAGE }), none);
    expect(stage.status).toBe(400);
    expect((await stage.json()).details.field).toBe("stageId");
  });

  it.each([
    ["someone who cannot see the board", "u-sam"],
    ["someone deactivated", "u-gone"],
    ["someone in another workspace", "u-else"],
  ])("refuses %s as the lead, because naming them would email them", async (_who, leadId) => {
    const res = await POST(req("POST", { ...newCard, leadId }), none);

    expect(res.status).toBe(400);
    expect((await res.json()).details.notEligible).toEqual([leadId]);
    expect(projects()).toHaveLength(2);
    expect(notify).not.toHaveBeenCalled();
  });

  it("refuses a contributor who cannot see the board", async () => {
    const res = await POST(req("POST", { ...newCard, memberIds: ["u-ben", "u-sam"] }), none);
    expect(res.status).toBe(400);
    expect((await res.json()).details.notEligible).toEqual(["u-sam"]);
  });

  it("returns the first card when a create is retried with the same key", async () => {
    const headers = { "idempotency-key": "key-1" };
    const first = await (await POST(req("POST", newCard, { headers }), none)).json();
    const second = await (await POST(req("POST", newCard, { headers }), none)).json();

    expect(second.id).toBe(first.id);
    expect(projects().filter((p) => p.name === "T400 arm")).toHaveLength(1);
  });

  it("returns the winner when two creates with the same key race", async () => {
    state.fake.beforeNext.insert.projects = () => {
      state.fake.tables.projects.push({
        id: "winner",
        tenantId: TENANT,
        name: "T400 arm",
        clientRequestKey: "key-2",
      });
    };
    state.fake.failNext.insert.projects = { code: "23505", message: "duplicate key" };

    const res = await POST(req("POST", newCard, { headers: { "idempotency-key": "key-2" } }), none);
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("winner");
  });

  it("needs the permission to edit the board, not just to see it", async () => {
    state.user = reader;
    expect((await POST(req("POST", newCard), none)).status).toBe(403);
  });
});

describe("GET /api/projects/[projectId]", () => {
  it("returns the card with its updates, its history and the people they name", async () => {
    updates().push({
      id: UPDATE,
      tenantId: TENANT,
      projectId: CARD,
      authorId: "u-gone",
      dueFor: "2027-01-08",
      changed: "Arm redesigned",
    });
    history().push({
      id: "h1",
      tenantId: TENANT,
      projectId: CARD,
      kind: "STAGE",
      changedById: "u-ana",
      approvedById: "u-raul",
    });

    const body = await (await cardRoute.GET(req("GET"), card())).json();

    expect(body.project).toMatchObject({ id: CARD, memberIds: ["u-ben"] });
    expect(body.updates).toHaveLength(1);
    expect(body.changes).toHaveLength(1);
    // A deactivated author still has a name: what they wrote is on the record.
    expect(body.people).toEqual(
      expect.arrayContaining([
        { id: "u-gone", fullName: "Gil", isActive: false },
        { id: "u-raul", fullName: "Raul", isActive: true },
      ])
    );
  });

  it("marks the updates the caller may still correct: their own, before the deadline", async () => {
    updates().push(
      { id: "up-mine", tenantId: TENANT, projectId: CARD, authorId: "u-ana", dueFor: "2027-01-08" },
      { id: "up-ben", tenantId: TENANT, projectId: CARD, authorId: "u-ben", dueFor: "2027-01-08" },
      { id: "up-old", tenantId: TENANT, projectId: CARD, authorId: "u-ana", dueFor: "2027-01-01" }
    );

    const body = await (await cardRoute.GET(req("GET"), card())).json();
    const correctable = Object.fromEntries(
      (body.updates as Array<{ id: string; correctable: boolean }>).map((u) => [
        u.id,
        u.correctable,
      ])
    );

    expect(correctable).toEqual({ "up-mine": true, "up-ben": false, "up-old": false });
  });

  it("404s for a card that does not exist or is another workspace's", async () => {
    expect((await cardRoute.GET(req("GET"), card(UNKNOWN))).status).toBe(404);
    expect((await cardRoute.GET(req("GET"), card(OTHER_TENANT_CARD))).status).toBe(404);
  });
});

describe("PATCH /api/projects/[projectId]", () => {
  it("edits the card's plain fields and audits which ones", async () => {
    const res = await cardRoute.PATCH(
      req("PATCH", {
        name: "MEGA arm redesign",
        customerName: "BlueOval",
        sourcing: "BUILT",
        isAccessory: true,
        productLineId: MOUNTING,
      }),
      card()
    );

    expect(res.status).toBe(200);
    expect(theCard()).toMatchObject({
      name: "MEGA arm redesign",
      customerName: "BlueOval",
      sourcing: "BUILT",
      isAccessory: true,
      productLineId: MOUNTING,
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "project.edit",
        details: expect.objectContaining({
          changed: expect.arrayContaining(["name", "productLineId"]),
        }),
      })
    );
  });

  it("refuses to move a card into an archived line", async () => {
    const res = await cardRoute.PATCH(req("PATCH", { productLineId: RETIRED_LINE }), card());
    expect(res.status).toBe(400);
    expect(theCard().productLineId).toBe(CUTTING);
  });

  it("hands the card to a new lead, tells them, and stops listing them as a contributor", async () => {
    await cardRoute.PATCH(req("PATCH", { leadId: "u-ben" }), card());

    expect(theCard().leadId).toBe("u-ben");
    expect(members().filter((m) => m.projectId === CARD)).toHaveLength(0);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u-ben"], title: "You now lead MEGA cutting arm" })
    );
  });

  it("refuses a new lead who cannot see the board", async () => {
    expect((await cardRoute.PATCH(req("PATCH", { leadId: "u-sam" }), card())).status).toBe(400);
    expect(theCard().leadId).toBe("u-ana");
  });

  describe("health", () => {
    it("records the change and tells the alert list the same day when a card is blocked", async () => {
      await cardRoute.PATCH(req("PATCH", { health: "BLOCKED" }), card());

      expect(theCard().health).toBe("BLOCKED");
      expect(history()).toEqual([
        expect.objectContaining({
          kind: "HEALTH",
          fromValue: "ON_TRACK",
          toValue: "BLOCKED",
          changedById: "u-ana",
          tenantId: TENANT,
        }),
      ]);
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userIds: ["u-raul", "u-owner"],
          title: "MEGA cutting arm is blocked",
          actorId: "u-ana",
        })
      );
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: "project.health_change" })
      );
    });

    it("records At risk without an alert", async () => {
      await cardRoute.PATCH(req("PATCH", { health: "AT_RISK" }), card());
      expect(history()).toHaveLength(1);
      expect(notify).not.toHaveBeenCalled();
    });

    it("writes nothing when the health is already that", async () => {
      await cardRoute.PATCH(req("PATCH", { health: "ON_TRACK" }), card());
      expect(history()).toHaveLength(0);
      expect(logAudit).not.toHaveBeenCalled();
    });

    it("refuses a health the board does not know", async () => {
      expect((await cardRoute.PATCH(req("PATCH", { health: "ON_HOLD" }), card())).status).toBe(400);
    });
  });

  describe("target date", () => {
    it("is a free correction until the card's first weekly update", async () => {
      const res = await cardRoute.PATCH(req("PATCH", { targetDate: "2027-05-01" }), card());

      expect(res.status).toBe(200);
      // The baseline moves with it: a typo at creation must not show "was …" for good.
      expect(theCard()).toMatchObject({
        targetDate: "2027-05-01",
        baselineTargetDate: "2027-05-01",
      });
      expect(history()).toHaveLength(0);
      expect(notify).not.toHaveBeenCalled();
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ action: "project.date_correct" })
      );
    });

    it("needs a one-line reason once the card is reporting", async () => {
      reporting();
      const res = await cardRoute.PATCH(req("PATCH", { targetDate: "2027-05-01" }), card());

      expect(res.status).toBe(400);
      expect((await res.json()).details.field).toBe("reason");
      expect(theCard().targetDate).toBe("2027-03-15");
    });

    it("does not accept a reason of spaces, or one that is a paragraph", async () => {
      reporting();
      const blank = await cardRoute.PATCH(
        req("PATCH", { targetDate: "2027-05-01", reason: "   " }),
        card()
      );
      const essay = await cardRoute.PATCH(
        req("PATCH", { targetDate: "2027-05-01", reason: "x".repeat(201) }),
        card()
      );
      expect(blank.status).toBe(400);
      expect(essay.status).toBe(400);
    });

    it("keeps the original date, records the reason, and alerts on a slip", async () => {
      reporting();
      await cardRoute.PATCH(
        req("PATCH", { targetDate: "2027-05-01", reason: " Casting supplier slipped " }),
        card()
      );

      expect(theCard()).toMatchObject({
        targetDate: "2027-05-01",
        baselineTargetDate: "2027-03-15",
      });
      expect(history()).toEqual([
        expect.objectContaining({
          kind: "TARGET_DATE",
          fromValue: "2027-03-15",
          toValue: "2027-05-01",
          reason: "Casting supplier slipped",
        }),
      ]);
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({
          userIds: ["u-raul", "u-owner"],
          title: "MEGA cutting arm: target date moved to 2027-05-01",
          message: expect.stringContaining("Casting supplier slipped"),
        })
      );
    });

    it("records a date pulled in, without alerting anyone", async () => {
      reporting();
      await cardRoute.PATCH(
        req("PATCH", { targetDate: "2027-03-01", reason: "Parts arrived early" }),
        card()
      );
      expect(history()).toHaveLength(1);
      expect(notify).not.toHaveBeenCalled();
    });

    it("alerts nobody when the workspace has set no alert list", async () => {
      reporting();
      state.fake.tables.project_settings = [];
      const res = await cardRoute.PATCH(
        req("PATCH", { targetDate: "2027-05-01", reason: "Slipped" }),
        card()
      );
      expect(res.status).toBe(200);
      expect(notify).not.toHaveBeenCalled();
    });
  });

  it("refuses changes to an archived card, and restores one with a fresh first deadline", async () => {
    theCard().archivedAt = "2027-01-05T00:00:00Z";

    expect((await cardRoute.PATCH(req("PATCH", { name: "X" }), card())).status).toBe(400);

    const res = await cardRoute.PATCH(req("PATCH", { archived: false }), card());
    expect(res.status).toBe(200);
    expect(theCard()).toMatchObject({ archivedAt: null, firstDueFor: "2027-01-08" });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "project.restore" }));
  });

  it("refuses an empty change, and someone who can only look", async () => {
    expect((await cardRoute.PATCH(req("PATCH", {}), card())).status).toBe(400);
    state.user = reader;
    expect((await cardRoute.PATCH(req("PATCH", { name: "X" }), card())).status).toBe(403);
  });
});

describe("DELETE /api/projects/[projectId]", () => {
  it("archives the card and keeps the row", async () => {
    const res = await cardRoute.DELETE(req("DELETE"), card());

    expect(res.status).toBe(204);
    expect(projects()).toHaveLength(2);
    expect(theCard().archivedAt).toEqual(expect.any(String));
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "project.archive" }));
  });

  it("does nothing the second time", async () => {
    await cardRoute.DELETE(req("DELETE"), card());
    vi.mocked(logAudit).mockClear();
    expect((await cardRoute.DELETE(req("DELETE"), card())).status).toBe(204);
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("POST /api/projects/[projectId]/stage", () => {
  it("moves the card, records who is said to have approved it, and tells them", async () => {
    const res = await MOVE(req("POST", { stageId: TESTING, approvedById: "u-raul" }), card());

    expect(res.status).toBe(200);
    expect(theCard().stageId).toBe(TESTING);
    expect(history()).toEqual([
      expect.objectContaining({
        kind: "STAGE",
        fromValue: DESIGN,
        toValue: TESTING,
        approvedById: "u-raul",
        changedById: "u-ana",
      }),
    ]);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["u-raul"],
        title: "MEGA cutting arm moved to Testing",
        message: expect.stringContaining("recorded you as approving"),
        // notify() leaves the actor out, so an approver who made the move
        // themselves is not told about their own action.
        actorId: "u-ana",
      })
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "project.stage_change",
        details: expect.objectContaining({ from: "Design", to: "Testing" }),
      })
    );
  });

  it("refuses an approver who cannot see the board", async () => {
    const res = await MOVE(req("POST", { stageId: TESTING, approvedById: "u-sam" }), card());
    expect(res.status).toBe(400);
    expect(theCard().stageId).toBe(DESIGN);
    expect(history()).toHaveLength(0);
  });

  it("needs an approver where the stage's type asks for one, and says which field", async () => {
    const res = await MOVE(req("POST", { stageId: TESTING }), card());

    expect(res.status).toBe(400);
    expect((await res.json()).details.field).toBe("approvedById");
    expect(theCard().stageId).toBe(DESIGN);
    expect(history()).toHaveLength(0);
  });

  it("needs none where the type asks for none: the move is recorded and nobody is told", async () => {
    theCard().stageId = DRAFT;
    const res = await MOVE(req("POST", { stageId: REVIEW }), card());

    expect(res.status).toBe(200);
    expect(theCard().stageId).toBe(REVIEW);
    expect(history()).toEqual([
      expect.objectContaining({
        kind: "STAGE",
        fromValue: DRAFT,
        toValue: REVIEW,
        approvedById: null,
        changedById: "u-ana",
      }),
    ]);
    expect(notify).not.toHaveBeenCalled();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "project.stage_change",
        details: expect.objectContaining({ from: "Draft", to: "Review" }),
      })
    );
  });

  it("still records and tells an approver who is named where none was asked for", async () => {
    theCard().stageId = DRAFT;
    await MOVE(req("POST", { stageId: REVIEW, approvedById: "u-raul" }), card());

    expect(history()[0]).toMatchObject({ approvedById: "u-raul" });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["u-raul"] }));
  });

  it("changes a project's type by moving it to that type's stage, under that type's rule", async () => {
    // Product to Documentation: the type being entered asks for no approver.
    const toDocs = await MOVE(req("POST", { stageId: DRAFT }), card());
    expect(toDocs.status).toBe(200);
    expect(theCard().stageId).toBe(DRAFT);

    // And back: Product asks for one.
    expect((await MOVE(req("POST", { stageId: DESIGN }), card())).status).toBe(400);
    expect(
      (await MOVE(req("POST", { stageId: DESIGN, approvedById: "u-raul" }), card())).status
    ).toBe(200);
    expect(history().map((row) => [row.fromValue, row.toValue])).toEqual([
      [DESIGN, DRAFT],
      [DRAFT, DESIGN],
    ]);
  });

  it("asks for an approver on a stage that has no type yet, as every move once did", async () => {
    // A stage the app before migration 068 added.
    state.fake.rows("project_stages").find((stage) => stage.id === TESTING)!.projectTypeId = null;

    expect((await MOVE(req("POST", { stageId: TESTING }), card())).status).toBe(400);
    expect(
      (await MOVE(req("POST", { stageId: TESTING, approvedById: "u-raul" }), card())).status
    ).toBe(200);
  });

  it("refuses the stage the card is already in, an archived stage, and an archived card", async () => {
    const approver = { approvedById: "u-raul" };
    expect((await MOVE(req("POST", { stageId: DESIGN, ...approver }), card())).status).toBe(400);
    expect((await MOVE(req("POST", { stageId: RETIRED_STAGE, ...approver }), card())).status).toBe(
      400
    );

    theCard().archivedAt = "2027-01-05T00:00:00Z";
    expect((await MOVE(req("POST", { stageId: TESTING, ...approver }), card())).status).toBe(400);
  });

  it("starts a card reporting again when it comes back out of a done stage", async () => {
    Object.assign(theCard(), { stageId: LAUNCHED, firstDueFor: "2026-06-05" });
    await MOVE(req("POST", { stageId: TESTING, approvedById: "u-raul" }), card());
    expect(theCard().firstDueFor).toBe("2027-01-08");
  });

  it("leaves the first deadline alone on an ordinary move", async () => {
    await MOVE(req("POST", { stageId: TESTING, approvedById: "u-raul" }), card());
    expect(theCard().firstDueFor).toBe("2027-01-08");
    await MOVE(req("POST", { stageId: LAUNCHED, approvedById: "u-owner" }), card());
    expect(theCard()).toMatchObject({ stageId: LAUNCHED, firstDueFor: "2027-01-08" });
  });
});

describe("PUT /api/projects/[projectId]/members", () => {
  it("sets the contributors, telling only the ones who are new", async () => {
    const res = await SET_MEMBERS(req("PUT", { memberIds: ["u-raul", "u-owner"] }), card());

    expect(res.status).toBe(200);
    expect(
      members()
        .filter((m) => m.projectId === CARD)
        .map((m) => m.tenantUserId)
        .sort()
    ).toEqual(["u-owner", "u-raul"]);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u-raul", "u-owner"] })
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "project.members",
        details: expect.objectContaining({ added: ["u-raul", "u-owner"], removed: ["u-ben"] }),
      })
    );
  });

  it("drops the lead from the list rather than store them twice", async () => {
    const body = await (
      await SET_MEMBERS(req("PUT", { memberIds: ["u-ana", "u-ben"] }), card())
    ).json();
    expect(body.memberIds).toEqual(["u-ben"]);
  });

  it("refuses to add someone who cannot see the board, and changes nothing", async () => {
    const res = await SET_MEMBERS(req("PUT", { memberIds: ["u-ben", "u-sam"] }), card());

    expect(res.status).toBe(400);
    expect(members().map((m) => m.tenantUserId)).toEqual(["u-ben"]);
    expect(notify).not.toHaveBeenCalled();
  });

  it("writes and sends nothing when the list has not changed", async () => {
    await SET_MEMBERS(req("PUT", { memberIds: ["u-ben"] }), card());
    expect(notify).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});

describe("POST /api/projects/[projectId]/updates — the weekly update", () => {
  const weekly = {
    changed: "Arm casting redesigned",
    next: "Send to the foundry",
    blockedOrDecision: "Need a decision on the second mould",
  };

  it("saves the three fields against this week's deadline and stamps the card", async () => {
    const res = await updatesRoute.POST(req("POST", weekly), card());
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.update).toMatchObject({
      ...weekly,
      projectId: CARD,
      authorId: "u-ana",
      dueFor: "2027-01-08",
      health: "ON_TRACK",
      noChange: false,
    });
    expect(theCard().lastUpdateAt).toBe(WEDNESDAY.toISOString());
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: "project.update" }));
  });

  it('accepts "No change" as a real update', async () => {
    const body = await (await updatesRoute.POST(req("POST", { noChange: true }), card())).json();
    expect(body.update).toMatchObject({
      changed: "No change",
      noChange: true,
      dueFor: "2027-01-08",
    });
  });

  it('keeps the few words added to a "No change"', async () => {
    const body = await (
      await updatesRoute.POST(
        req("POST", { noChange: true, changed: "No change, waiting on parts" }),
        card()
      )
    ).json();
    expect(body.update.changed).toBe("No change, waiting on parts");
  });

  it("refuses an update that says nothing", async () => {
    const res = await updatesRoute.POST(req("POST", { next: "Carry on" }), card());
    expect(res.status).toBe(400);
    expect(updates()).toHaveLength(0);
    expect(theCard().lastUpdateAt).toBeNull();
  });

  it("counts an update posted on time, at exactly noon on Friday, toward that Friday", async () => {
    vi.setSystemTime(new Date("2027-01-08T19:00:00Z"));
    const body = await (await updatesRoute.POST(req("POST", weekly), card())).json();
    expect(body.update.dueFor).toBe("2027-01-08");
  });

  it("counts a late Monday update toward the coming Friday, not the one it missed", async () => {
    vi.setSystemTime(new Date("2027-01-11T16:00:00Z"));
    const body = await (await updatesRoute.POST(req("POST", weekly), card())).json();
    expect(body.update.dueFor).toBe("2027-01-15");
  });

  it("carries health on the same form, and snapshots it on the update", async () => {
    const body = await (
      await updatesRoute.POST(req("POST", { ...weekly, health: "BLOCKED" }), card())
    ).json();

    expect(body.update.health).toBe("BLOCKED");
    expect(body.project.health).toBe("BLOCKED");
    expect(history()).toEqual([expect.objectContaining({ kind: "HEALTH", toValue: "BLOCKED" })]);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ userIds: ["u-raul", "u-owner"] })
    );
  });

  it("treats a date changed on the card's very first update as a correction", async () => {
    await updatesRoute.POST(req("POST", { ...weekly, targetDate: "2027-05-01" }), card());

    expect(theCard()).toMatchObject({
      targetDate: "2027-05-01",
      baselineTargetDate: "2027-05-01",
    });
    expect(history()).toHaveLength(0);
  });

  it("asks for the reason on a later update, and writes no update when it is missing", async () => {
    reporting();
    const res = await updatesRoute.POST(
      req("POST", { ...weekly, targetDate: "2027-05-01" }),
      card()
    );

    expect(res.status).toBe(400);
    expect((await res.json()).details.field).toBe("reason");
    expect(updates()).toHaveLength(0);
    expect(theCard().targetDate).toBe("2027-03-15");
  });

  it("lets someone other than the lead post it: a cover, or a lead writing up a contributor", async () => {
    state.user = { ...ana, id: "u-ben", fullName: "Ben" };
    const body = await (await updatesRoute.POST(req("POST", weekly), card())).json();
    expect(body.update.authorId).toBe("u-ben");
  });

  it("refuses an update on an archived card, and from someone who can only look", async () => {
    state.user = reader;
    expect((await updatesRoute.POST(req("POST", weekly), card())).status).toBe(403);

    state.user = ana;
    theCard().archivedAt = "2027-01-05T00:00:00Z";
    expect((await updatesRoute.POST(req("POST", weekly), card())).status).toBe(400);
  });

  it("lists a card's updates to anyone who can see the board", async () => {
    await updatesRoute.POST(req("POST", weekly), card());
    state.user = reader;
    const body = await (await updatesRoute.GET(req("GET"), card())).json();
    expect(body.updates).toHaveLength(1);
  });

  it("has no way to delete an update: it is the record of what was reported", () => {
    expect((updatesRoute as Record<string, unknown>).DELETE).toBeUndefined();
    expect((updateRoute as Record<string, unknown>).DELETE).toBeUndefined();
  });
});

describe("PATCH /api/projects/[projectId]/updates/[updateId]", () => {
  beforeEach(() => {
    updates().push({
      id: UPDATE,
      tenantId: TENANT,
      projectId: CARD,
      authorId: "u-ana",
      dueFor: "2027-01-08",
      health: "ON_TRACK",
      changed: "Arm casting redesinged",
      next: null,
      blockedOrDecision: null,
      noChange: false,
      createdAt: "2027-01-06T16:00:00.000Z",
      editedAt: null,
    });
  });

  it("lets the author correct it before its deadline, and marks the edit", async () => {
    const res = await updateRoute.PATCH(
      req("PATCH", { changed: "Arm casting redesigned", next: "  " }),
      update()
    );

    expect(res.status).toBe(200);
    expect(updates()[0]).toMatchObject({
      changed: "Arm casting redesigned",
      next: null,
      editedAt: WEDNESDAY.toISOString(),
    });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "project.update_edit" })
    );
  });

  it("refuses anyone but the author", async () => {
    state.user = { ...ana, id: "u-ben", fullName: "Ben" };
    expect((await updateRoute.PATCH(req("PATCH", { changed: "Mine now" }), update())).status).toBe(
      403
    );
    expect(updates()[0].changed).toBe("Arm casting redesinged");
  });

  it("refuses once that week's deadline has passed: it is then what was reported", async () => {
    vi.setSystemTime(new Date("2027-01-08T19:01:00Z"));
    const res = await updateRoute.PATCH(req("PATCH", { changed: "Too late" }), update());

    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/deadline has passed/);
  });

  it("404s for an update that is not this card's", async () => {
    updates()[0].projectId = UNKNOWN;
    expect((await updateRoute.PATCH(req("PATCH", { changed: "X" }), update())).status).toBe(404);
  });
});

describe("GET /api/projects/people", () => {
  it("lists everyone who can be named on a card, the caller included", async () => {
    const body = await (await PEOPLE(req("GET"), none)).json();

    // Active, in this workspace, and able to see the board — Mo through "*".
    expect(body.people).toEqual([
      { id: "u-ana", fullName: "Ana" },
      { id: "u-ben", fullName: "Ben" },
      { id: "u-owner", fullName: "Mo" },
      { id: "u-raul", fullName: "Raul" },
    ]);
  });

  it("is closed to someone who cannot see the board", async () => {
    state.user = salesperson;
    expect((await PEOPLE(req("GET"), none)).status).toBe(403);
  });
});

describe("POST /api/projects with an issueId", () => {
  const ISSUE = "abcdabcd-abcd-4bcd-8bcd-abcdabcdabcd";

  beforeEach(() => {
    state.fake.tables.issues = [
      {
        id: ISSUE,
        tenantId: TENANT,
        number: 7,
        title: "Arm sags under load",
        body: "Reported by two customers.",
        status: "OPEN",
        reporterId: "u-sam",
        ownerId: null,
        deletedAt: null,
      },
    ];
    state.fake.tables.issue_links = [];
    state.user = {
      ...ana,
      role: { permissions: ["project.view", "project.edit", "issue.manage"] },
    };
  });

  it("creates the card and links it as the work that answers the issue", async () => {
    const res = await POST(req("POST", { ...newCard, issueId: ISSUE }), none);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(state.fake.rows("issue_links")).toEqual([
      expect.objectContaining({ issueId: ISSUE, projectId: body.id, linkedById: "u-ana" }),
    ]);
    // It stays open, and whoever started the work has it.
    expect(state.fake.rows("issues")[0]).toMatchObject({
      status: "ACKNOWLEDGED",
      ownerId: "u-ana",
    });
  });

  it("creates no card when the issue may not be linked", async () => {
    const before = projects().length;

    state.fake.rows("issues")[0].status = "RESOLVED";
    expect((await POST(req("POST", { ...newCard, issueId: ISSUE }), none)).status).toBe(409);

    state.fake.rows("issues")[0].status = "OPEN";
    state.user = ana;
    expect((await POST(req("POST", { ...newCard, issueId: ISSUE }), none)).status).toBe(403);

    expect(projects()).toHaveLength(before);
    expect(state.fake.rows("issue_links")).toHaveLength(0);
  });
});

describe("a project that answers an issue", () => {
  const ISSUE = "abcdabcd-abcd-4bcd-8bcd-abcdabcdabcd";

  beforeEach(() => {
    state.fake.tables.issues = [
      {
        id: ISSUE,
        tenantId: TENANT,
        number: 7,
        title: "Arm sags under load",
        status: "ACKNOWLEDGED",
        reporterId: "u-sam",
        ownerId: "u-ben",
        deletedAt: null,
      },
    ];
    state.fake.tables.issue_links = [
      { id: "l-1", tenantId: TENANT, issueId: ISSUE, ecoId: null, projectId: CARD },
    ];
    state.fake.rows("roles")[0].permissions = ["project.view", "project.edit", "issue.manage"];
  });

  const issueNotices = () =>
    vi
      .mocked(notify)
      .mock.calls.map(([sent]) => sent)
      .filter((sent) => sent.type === "issue");

  it("asks the issue's owner whether it is solved when the card reaches a finished stage", async () => {
    const res = await MOVE(req("POST", { stageId: LAUNCHED, approvedById: "u-raul" }), card());
    expect(res.status).toBe(200);

    expect(issueNotices()).toEqual([
      expect.objectContaining({
        userIds: ["u-ben"],
        title: "The linked project is finished. Resolve ISS-0007?",
        link: `/issues/${ISSUE}`,
      }),
    ]);
    // Asked, not closed.
    expect(state.fake.rows("issues")[0].status).toBe("ACKNOWLEDGED");
  });

  it("says nothing for a move that does not finish the project", async () => {
    await MOVE(req("POST", { stageId: TESTING, approvedById: "u-raul" }), card());
    expect(issueNotices()).toEqual([]);
  });

  it("tells the owner the issue has no work behind it when the card is archived, without naming it", async () => {
    const res = await cardRoute.DELETE(req("DELETE"), card());
    expect(res.status).toBeLessThan(300);

    const [sent] = issueNotices();
    expect(sent).toMatchObject({
      userIds: ["u-ben"],
      title: "The linked project was archived. ISS-0007 has no work behind it",
    });
    expect(JSON.stringify(sent)).not.toContain(String(theCard().name));
  });
});
